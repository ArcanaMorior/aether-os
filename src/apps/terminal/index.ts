import type { AppContext, AppModule } from "@/kernel/apps";
import type { VfsNode } from "@/kernel/vfs";
import { normalizePath } from "@/kernel/vfs";
import { clear, el, setText } from "@/design/dom";
import { AETHER_VERSION } from "@/kernel/kernel";
import { debounce, formatBytes, formatDuration } from "@/shared/util";
import { parseRedirect, resolvePathArg, tokenize } from "./parser";
import "./terminal.css";
import { localeDateLocale, t } from "@/shared/i18n";

type Tone = "command" | "output" | "muted" | "error" | "success";

const COMMANDS = [
  "help",
  "ls",
  "cd",
  "pwd",
  "cat",
  "mkdir",
  "touch",
  "write",
  "rm",
  "mv",
  "cp",
  "find",
  "open",
  "ps",
  "focus",
  "kill",
  "theme",
  "clear",
  "history",
  "date",
  "whoami",
  "aether",
];

function mount(ctx: AppContext): () => void {
  const { kernel } = ctx;
  const fs = kernel.fs;
  let cwd = "/";
  let commandCount = 0;
  let history: string[] = [];
  let historyCursor = -1;
  let lastResult = "";
  let capturing = false;
  let lastPipedCommand = "";
  let streamed = "";

  const output = el("div", {
    className: "terminal-output",
    attrs: { role: "log", "aria-live": "polite", "aria-label": t("Terminal output") },
  });
  const scroll = el("div", { className: "terminal-scroll" }, [output]);
  const promptPath = el("span", { className: "terminal-path" });
  const input = el("input", {
    className: "terminal-input",
    attrs: {
      "aria-label": t("Shell command"),
      autocomplete: "off",
      autocapitalize: "off",
      spellcheck: "false",
      placeholder: "",
    },
  });
  const form = el("form", { className: "terminal-prompt" }, [
    el("span", { className: "terminal-user", text: t("aether") }),
    promptPath,
    el("span", { className: "terminal-caret", text: "›" }),
    input,
  ]);
  const status = el("div", { className: "terminal-statusbar" });
  const clock = el("span", { className: "mono terminal-clock" });

  const root = el("div", { className: "app terminal-app" }, [
    el("header", { className: "terminal-head" }, [
      el("span", { className: "micro", text: t("Shell") }),
      el("span", { className: "terminal-chip mono", text: t("vfs://local") }),
      el("span", { className: "spacer" }),
      clock,
    ]),
    scroll,
    form,
    status,
  ]);
  ctx.root.append(root);

  const print = (text: string, tone: Tone = "output"): void => {
    const line = el("div", { className: "terminal-line", dataset: { tone } });
    line.textContent = text;
    output.append(line);
    while (output.childElementCount > 360) output.firstElementChild?.remove();
    if (capturing) {
      lastResult += `${text}\n`;
      if (lastResult.length > 9000) lastResult = lastResult.slice(-9000);
    }
  };

  const emitResult = ctx.pipes.output({
    id: "result",
    name: "Last result",
    kind: "text",
    description: "Output of the most recent command",
  });
  const publishResult = debounce(() => emitResult(lastResult.trim()), 90);
  const finishCommand = (): void => {
    capturing = false;
    publishResult();
  };

  const scrollToEnd = (): void => {
    scroll.scrollTop = scroll.scrollHeight;
  };

  const updatePrompt = (): void => {
    setText(promptPath, cwd);
    setText(status, `exit 0 · ${commandCount} command${commandCount === 1 ? "" : "s"} · ${cwd}`);
  };

  const updateWidgets = (): void => {
    const ownLinks = kernel.pipes
      .getState()
      .links.filter((link) => link.from.startsWith("terminal::") || link.to.startsWith("terminal::")).length;
    ctx.setWidgets([
      { id: "cwd", label: t("Working dir"), value: cwd, tone: "accent" },
      { id: "commands", label: t("Commands"), value: String(commandCount) },
      { id: "history", label: t("History"), value: String(history.length) },
      { id: "shell", label: t("Shell"), value: "aether-sh 0.1", hint: t("vfs://local") },
      { id: "pipes", label: t("Pipes"), value: String(ownLinks), hint: ownLinks ? "live routing" : "Alt+P to connect" },
    ]);
  };

  const fail = (message: string): void => {
    print(message, "error");
  };

  const requireDir = (path: string): boolean => {
    const node = fs.stat(path);
    if (!node) {
      fail(`cd: no such directory: ${path}`);
      return false;
    }
    if (node.kind !== "dir") {
      fail(`cd: not a directory: ${path}`);
      return false;
    }
    return true;
  };

  const listLine = (node: VfsNode): string => {
    if (node.kind === "dir") {
      return `drwx   ${"—".padStart(8)}   ${node.name}/`;
    }
    return `-rw-   ${formatBytes(new TextEncoder().encode(node.content).length).padStart(8)}   ${node.name}`;
  };

  const toggleTheme = (mode: string): void => {
    const value = mode.toLowerCase();
    if (!value) {
      const next = kernel.settings.theme === "dark" ? "light" : "dark";
      kernel.setSettings({ theme: next });
      print(`theme → ${next}`, "success");
      return;
    }
    if (value !== "dark" && value !== "light" && value !== "system") {
      fail('theme: expected "dark", "light" or "system"');
      return;
    }
    kernel.setSettings({ theme: value });
    print(`theme → ${value}`, "success");
  };

  const execute = (raw: string): void => {
    const line = raw.trim();
    if (!line) return;
    if (fs.stat(cwd)?.kind !== "dir") cwd = "/";

    lastResult = "";
    capturing = true;
    print(`${cwd} › ${line}`, "command");
    history = [...history.filter((entry) => entry !== line), line].slice(-80);
    historyCursor = -1;
    commandCount += 1;

    // `!command` runs on the real machine through the bridge, if it is paired.
    if (line.startsWith("!")) {
      const command = line.slice(1).trim();
      if (!command) {
        fail(t("Usage: !<command> — runs through the local bridge."));
        finishCommand();
        return;
      }
      void (async () => {
        const { bridgeExec, bridgeState } = await import("@/design/bridge");
        const state = await bridgeState();
        if (!state.available) {
          fail(t("The bridge is not running. See bridge/README.md."));
          finishCommand();
          return;
        }
        if (!state.paired) {
          fail(t("The bridge is running but not paired: run `bridge <token>`."));
          finishCommand();
          return;
        }
        // A binary and its arguments, tokenized here: the bridge has no shell,
        // so nothing in this line can become a second command.
        const parts = tokenize(command);
        const bin = parts[0] ?? "";
        if (!bin) {
          fail(t("Usage: !<binary> [args…] — the bridge runs binaries, not shell lines."));
          finishCommand();
          return;
        }
        // The bridge runs in its own working directory: a browser tab has no
        // host path to offer, and pretending otherwise would be a lie.
        const outcome = await bridgeExec(bin, parts.slice(1));
        if (!outcome.ok) {
          fail(outcome.error);
          finishCommand();
          return;
        }
        const { result } = outcome;
        for (const chunk of result.stdout.split("\n")) if (chunk) print(chunk);
        for (const chunk of result.stderr.split("\n")) if (chunk) print(chunk, "error");
        print(
          `$ ${command} → ${result.code} · ${result.ms}ms`,
          result.code === 0 ? "success" : "error",
        );
        updateWidgets();
        finishCommand();
      })();
      return;
    }

    const redirect = parseRedirect(line);
    if (redirect) {
      const target = resolvePathArg(cwd, redirect.target);
      try {
        fs.write(target, redirect.content, { createParents: false });
        print(`wrote ${formatBytes(new TextEncoder().encode(redirect.content).length)} → ${target}`, "success");
      } catch (error) {
        fail((error as Error).message);
      }
      updatePrompt();
      updateWidgets();
      finishCommand();
      return;
    }

    const tokens = tokenize(line);
    const command = (tokens[0] ?? "").toLowerCase();
    const args = tokens.slice(1);

    try {
      switch (command) {
        case "help": {
          print(
            [
              "Navigation   ls [path] · cd <path> · pwd · find <query>",
              "Files        cat <path> · write <path> <text…> · touch <path>",
              "             mkdir [-p] <path> · rm [-r] <path> · mv <from> <to> · cp <from> <to>",
              "             echo <text> > <path>",
              "System       open <module> [path] · ps · focus <module> · kill <module>",
              "             theme [dark|light|system] · aether · whoami · date",
              "Session      history · clear · help",
              "",
              "Paths may be relative to the current directory. Tab completes.",
            ].join("\n"),
            "muted",
          );
          break;
        }
        case "ls": {
          const target = resolvePathArg(cwd, args[0] ?? ".");
          const node = fs.stat(target);
          if (!node) {
            fail(`ls: no such path: ${target}`);
            break;
          }
          if (node.kind === "file") {
            print(listLine(node));
            break;
          }
          const children = fs.list(target);
          if (children.length === 0) {
            print(`(empty) ${target}`, "muted");
            break;
          }
          for (const child of children) {
            print(listLine(child));
          }
          break;
        }
        case "cd": {
          const target = resolvePathArg(cwd, args[0] ?? "/");
          if (requireDir(target)) {
            cwd = target === "/" ? "/" : normalizePath(target);
            updatePrompt();
            updateWidgets();
          }
          break;
        }
        case "pwd":
          print(cwd);
          break;
        case "cat": {
          if (!args[0]) {
            fail("cat: missing path");
            break;
          }
          const target = resolvePathArg(cwd, args[0]);
          const node = fs.stat(target);
          if (!node) fail(`cat: no such file: ${target}`);
          else if (node.kind === "dir") fail(`cat: is a directory: ${target}`);
          else print(node.content || "(empty file)");
          break;
        }
        case "mkdir": {
          const flags = args.filter((arg) => arg.startsWith("-"));
          const rest = args.filter((arg) => !arg.startsWith("-"));
          if (!rest[0]) {
            fail("mkdir: missing path");
            break;
          }
          const target = resolvePathArg(cwd, rest[0]);
          fs.mkdir(target, { recursive: flags.some((flag) => flag.includes("p")) });
          print(`created ${target}`, "success");
          break;
        }
        case "touch": {
          if (!args[0]) {
            fail("touch: missing path");
            break;
          }
          const target = resolvePathArg(cwd, args[0]);
          fs.touch(target);
          print(`touched ${target}`, "success");
          break;
        }
        case "write": {
          const [targetArg, ...rest] = args;
          if (!targetArg) {
            fail("write: missing path");
            break;
          }
          const target = resolvePathArg(cwd, targetArg);
          fs.write(target, rest.join(" "));
          print(`wrote ${target}`, "success");
          break;
        }
        case "rm": {
          const recursive = args.some((arg) => /^-[a-z]*r/i.test(arg));
          const rest = args.filter((arg) => !arg.startsWith("-"));
          if (!rest[0]) {
            fail("rm: missing path");
            break;
          }
          const target = resolvePathArg(cwd, rest[0]);
          const removed = fs.remove(target, { recursive });
          print(`removed ${removed} node${removed === 1 ? "" : "s"} · ${target}`, "success");
          break;
        }
        case "mv": {
          if (args.length < 2 || !args[0] || !args[1]) {
            fail("mv: usage mv <from> <to>");
            break;
          }
          const from = resolvePathArg(cwd, args[0]);
          const to = resolvePathArg(cwd, args[1]);
          fs.move(from, to);
          print(`moved ${from} → ${to}`, "success");
          break;
        }
        case "cp": {
          if (args.length < 2 || !args[0] || !args[1]) {
            fail("cp: usage cp <file> <file>");
            break;
          }
          const from = resolvePathArg(cwd, args[0]);
          const to = resolvePathArg(cwd, args[1]);
          const node = fs.stat(from);
          if (!node) fail(`cp: no such path: ${from}`);
          else if (node.kind === "dir") fail("cp: directory copy is not supported");
          else {
            fs.write(to, node.content);
            print(`copied → ${to}`, "success");
          }
          break;
        }
        case "find":
        case "search": {
          const query = args.join(" ");
          if (!query) {
            fail("find: missing query");
            break;
          }
          const results = fs.search(query, 24);
          if (results.length === 0) print(`no path matches “${query}”`, "muted");
          for (const result of results) {
            print(`${result.node.kind === "dir" ? "dir " : "file"}  ${result.path}`);
          }
          break;
        }
        case "open": {
          const appId = (args[0] ?? "").toLowerCase();
          if (!appId) {
            fail("open: usage open <notes|files|monitor|terminal|settings> [path]");
            break;
          }
          if (!kernel.getApp(appId)) {
            fail(`open: unknown module "${appId}"`);
            break;
          }
          const path = args[1] ? resolvePathArg(cwd, args[1]) : "";
          kernel.launch(appId, path ? { path } : {});
          print(`opening ${appId}${path ? ` at ${path}` : ""}`, "success");
          break;
        }
        case "ps": {
          const processes = kernel.processes.list();
          if (processes.length === 0) {
            print("no modules running", "muted");
            break;
          }
          for (const process of processes) {
            const state = process.state === "active" ? "● active" : "○ bg    ";
            print(
              `${state}  ${process.appId.padEnd(10)}  ${process.startedAt ? formatDuration(Date.now() - process.startedAt) : "—"}`,
            );
          }
          break;
        }
        case "focus": {
          const appId = args[0] ?? "";
          if (!kernel.focus(appId)) fail(`focus: no such module "${appId}"`);
          else print(`focused ${appId}`, "success");
          break;
        }
        case "kill": {
          const appId = args[0] ?? kernel.activeAppId ?? "";
          if (!kernel.closeApp(appId)) fail(`kill: no such module "${appId}"`);
          else print(`terminated ${appId}`, "success");
          break;
        }
        case "theme":
          toggleTheme(args[0] ?? "");
          break;
        case "clear":
          clear(output);
          break;
        case "history":
          if (history.length === 0) print("history is empty", "muted");
          history.forEach((entry, index) => print(`${String(index + 1).padStart(3)}  ${entry}`));
          break;
        case "date":
          print(new Date().toString());
          break;
        case "whoami":
          print("aether · local session · uid 0 in a workspace of one");
          break;
        case "aether":
          print(
            `AETHER OS ${AETHER_VERSION} · ${kernel.fs.nodeCount} fs nodes · ${formatBytes(kernel.fs.byteSize)} · ${kernel.processes.list().length} modules`,
            "muted",
          );
          break;
        default:
          fail(`aether-sh: command not found: ${command}. Type "help".`);
      }
    } catch (error) {
      fail((error as Error).message);
    }

    updatePrompt();
    updateWidgets();
    scrollToEnd();
    finishCommand();
  };

  const offPipeIn = ctx.pipes.input(
    {
      id: "command",
      name: "Run command",
      kind: "text",
      description: "Execute incoming text as a shell line",
    },
    (envelope) => {
      const command = String(envelope.value ?? envelope.preview).trim();
      if (!command || command === lastPipedCommand) return;
      lastPipedCommand = command;
      if (command.length > 500) {
        ctx.notify(t("Piped command is too long."), "warn");
        return;
      }
      execute(command);
    },
  );

  const offStream = ctx.pipes.input(
    {
      id: "stream",
      name: "Print stream",
      kind: "text",
      description: "Mirror a live text stream without executing it",
    },
    (envelope) => {
      const text = String(envelope.value ?? "");
      if (text.startsWith(streamed)) {
        const delta = text.slice(streamed.length).trimEnd();
        if (delta.trim()) {
          const lines = delta.split("\n").slice(0, 12);
          print(lines.join("\n").slice(0, 900), "muted");
        }
      } else {
        print(`⟶ ${envelope.fromApp} · ${envelope.preview}`, "muted");
      }
      streamed = text;
    },
  );

  const submit = (): void => {
    const value = input.value;
    input.value = "";
    execute(value);
  };

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    submit();
  });

  input.addEventListener("keydown", (event) => {
    if (event.key === "ArrowUp") {
      event.preventDefault();
      if (history.length === 0) return;
      historyCursor = historyCursor < 0 ? history.length - 1 : Math.max(0, historyCursor - 1);
      input.value = history[historyCursor] ?? "";
      input.setSelectionRange(input.value.length, input.value.length);
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (historyCursor < 0) return;
      historyCursor += 1;
      if (historyCursor >= history.length) {
        historyCursor = -1;
        input.value = "";
      } else {
        input.value = history[historyCursor] ?? "";
      }
      input.setSelectionRange(input.value.length, input.value.length);
      return;
    }
    if (event.key === "Tab") {
      event.preventDefault();
      complete();
      return;
    }
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "l") {
      event.preventDefault();
      clear(output);
    }
  });

  const complete = (): void => {
    const value = input.value;
    const lastSpace = value.lastIndexOf(" ");
    const token = value.slice(lastSpace + 1);

    if (lastSpace === -1) {
      const candidates = COMMANDS.filter((item) => item.startsWith(token.toLowerCase()));
      applyCompletion(candidates, value, token.length);
      return;
    }

    const slash = token.lastIndexOf("/");
    const dirPart = slash >= 0 ? token.slice(0, slash + 1) : "";
    const base = token.slice(dirPart.length);
    const dir = resolvePathArg(cwd, dirPart || ".");
    try {
      const candidates = fs
        .list(dir)
        .filter((node) => node.name.toLowerCase().startsWith(base.toLowerCase()))
        .map((node) => `${dirPart}${node.name}${node.kind === "dir" ? "/" : ""}`);
      applyCompletion(candidates, value, token.length);
    } catch (error) {
      fail((error as Error).message);
    }
  };

  const applyCompletion = (candidates: string[], value: string, replaceLength: number): void => {
    if (candidates.length === 0) return;
    if (candidates.length === 1) {
      input.value = `${value.slice(0, value.length - replaceLength)}${candidates[0] ?? ""}`;
      input.setSelectionRange(input.value.length, input.value.length);
      return;
    }
    const prefix = commonPrefix(candidates);
    if (prefix.length > 0) {
      input.value = `${value.slice(0, value.length - replaceLength)}${prefix}`;
      input.setSelectionRange(input.value.length, input.value.length);
    }
    print(candidates.join("   "), "muted");
    scrollToEnd();
  };

  let clockTimer: ReturnType<typeof setInterval> | undefined;
  const tickClock = (): void => {
    setText(
      clock,
      new Date().toLocaleTimeString(localeDateLocale(), { hour: "2-digit", minute: "2-digit", second: "2-digit" }),
    );
  };
  const startClock = (): void => {
    if (clockTimer !== undefined) return;
    tickClock();
    clockTimer = setInterval(tickClock, 1000);
  };
  const stopClock = (): void => {
    if (clockTimer === undefined) return;
    clearInterval(clockTimer);
    clockTimer = undefined;
  };

  const offVisibility = ctx.onVisibility((visible) => {
    if (visible) startClock();
    else stopClock();
  });

  updatePrompt();
  updateWidgets();
  print(`AETHER shell ${AETHER_VERSION} · virtual filesystem mounted at /`, "muted");
  print('Type "help" for commands, ↑ for history, Tab to complete.', "muted");
  print("", "muted");

  if (ctx.params.command) {
    execute(ctx.params.command);
  }

  requestAnimationFrame(() => {
    if (ctx.isActive()) input.focus();
  });

  const offPipeChange = kernel.bus.on("pipe:change", () => updateWidgets());

  const offParams = ctx.onParams((params) => {
    if (params.command) execute(params.command);
  });

  return () => {
    stopClock();
    offVisibility();
    publishResult.cancel();
    offPipeIn();
    offStream();
    offPipeChange();
    offParams();
  };
}

function commonPrefix(values: string[]): string {
  const first = values[0] ?? "";
  let prefix = first;
  for (const value of values.slice(1)) {
    let index = 0;
    while (index < prefix.length && index < value.length && prefix[index] === value[index]) index += 1;
    prefix = prefix.slice(0, index);
  }
  return prefix;
}

export const module: AppModule = { mount };
