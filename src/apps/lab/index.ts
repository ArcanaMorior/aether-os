/**
 * Lab — the reference extension module.
 *
 * It demonstrates every public extension point in under 200 lines:
 * - local state and granular DOM updates
 * - lazy module registration (see apps/registry.ts)
 * - typed pipe output + input
 * - commands registered from the module namespace
 * - VFS writes
 * - custom halo actions
 *
 * Copy this file, run `npm run new:app <name>`, or read `templates/app/`.
 * The kernel never needs to be edited.
 */

import type { AppContext, AppModule } from "@/kernel/apps";
import { clear, el, setText } from "@/design/dom";
import { icon } from "@/design/icons";
import { copyText } from "@/design/platform";
import { formatClock } from "@/shared/util";
import { applyTransform, parseTransform } from "@/kernel/pipe-ops";
import "./lab.css";
import { t } from "@/shared/i18n";

const DIR = "/notes";

function mount(ctx: AppContext): () => void {
  const { kernel } = ctx;
  if (!kernel.fs.exists(DIR)) kernel.fs.mkdir(DIR, { recursive: true });

  const log: Array<{ at: number; direction: "in" | "out" | "note"; text: string }> = [];
  let payload = "Signal from the lab";
  let received = 0;

  const logEl = el("div", { className: "lab-log", attrs: { role: "log", "aria-live": "polite" } });
  const payloadInput = el("textarea", {
    className: "lab-input",
    attrs: { rows: 3, "aria-label": t("Payload to publish") },
  });
  payloadInput.value = payload;
  const countEl = el("span", { className: "lab-count mono", text: "0" });
  const statusEl = el("span", { className: "lab-status mono", text: t("IDLE") });

  const renderLog = (): void => {
    clear(logEl);
    if (log.length === 0) {
      logEl.append(
        el("p", { className: "lab-empty faint", text: t("No traffic yet. Publish or connect a pipe.") }),
      );
      return;
    }
    const tailStart = Math.max(0, log.length - 18);
    for (let i = log.length - 1; i >= tailStart; i -= 1) {
      const entry = log[i];
      if (!entry) continue;
      logEl.append(
        el("div", { className: "lab-log-row", dataset: { direction: entry.direction } }, [
          el("span", { className: "lab-log-time mono", text: formatClock(new Date(entry.at)) }),
          el("span", { className: "lab-log-dir mono", text: entry.direction.toUpperCase() }),
          el("span", { className: "lab-log-text", text: entry.text }),
        ]),
      );
    }
  };

  const pushWidgets = (): void => {
    ctx.setWidgets([
      { id: "channel", label: t("Channel"), value: String(payload.length), hint: t("chars queued") },
      { id: "received", label: t("Received"), value: String(received) },
      { id: "traffic", label: t("Traffic"), value: String(log.length) },
      {
        id: "mode",
        label: t("Extension"),
        value: "reference",
        hint: t("kernel untouched"),
        tone: "accent",
      },
    ]);
  };

  const addEntry = (direction: "in" | "out" | "note", text: string): void => {
    log.push({ at: Date.now(), direction, text });
    if (log.length > 60) log.splice(0, log.length - 60);
    setText(countEl, String(log.length));
    renderLog();
    pushWidgets();
  };

  // 1. Output port: any module can consume this as text.
  const publishPayload = ctx.pipes.output({
    id: "channel",
    name: "Lab channel",
    kind: "text",
    description: "The current payload, published every time you send it",
  });

  const publish = (): void => {
    payload = payloadInput.value;
    publishPayload(payload);
    addEntry("out", payload || "(empty payload)");
    setText(statusEl, "PUBLISHED");
    window.setTimeout(() => setText(statusEl, "IDLE"), 900);
  };

  // 2. Input port: pipes can write into the lab from any other module.
  const stopInput = ctx.pipes.input(
    {
      id: "ingest",
      name: "Ingest text",
      kind: "text",
      description: "Append incoming text to the lab log",
    },
    (envelope) => {
      received += 1;
      addEntry("in", `${envelope.fromApp} · ${stringify(envelope.value)}`);
    },
  );

  // 3. Commands: available in the intent bar as "Lab: …" while the module lives.
  const disposers = [
    ctx.commands.register({
      id: "publish",
      title: t("Lab: publish channel"),
      detail: t("Broadcast the current payload to every connected pipe"),
      keywords: ["lab", "emit", "send", "pipe"],
      glyph: "link",
      run: () => publish(),
    }),
    ctx.commands.register({
      id: "append",
      title: t("Lab: append log note"),
      prefix: "lab",
      detail: t("lab <text> adds a note to the lab transcript"),
      keywords: ["lab", "note", "transcript"],
      run: (arg) => addEntry("note", arg.trim() || "empty note"),
    }),
    ctx.commands.register({
      id: "save",
      title: t("Lab: save transcript"),
      detail: t("Write the last entries to /notes/lab-session.md"),
      keywords: ["lab", "save", "vfs", "export"],
      glyph: "save",
      run: () => saveTranscript(),
    }),
  ];

  const saveTranscript = (): void => {
    const body = [
      "# Lab session",
      "",
      `Saved ${new Date().toISOString()}`,
      "",
      ...log.map((entry) => `- ${entry.direction.toUpperCase()} · ${entry.text}`),
    ].join("\n");
    kernel.fs.write(`${DIR}/lab-session.md`, body, { createParents: true });
    ctx.notify(t("Lab transcript saved to /notes/lab-session.md"), "success");
  };

  const sendBtn = el("button", {
    className: "btn btn--primary",
    html: `${icon("play", 13)}<span>${t("Publish")}</span>`,
    attrs: { type: "button" },
  });
  sendBtn.addEventListener("click", publish);

  const copyBtn = el("button", {
    className: "btn",
    html: `${icon("copy", 13)}<span>${t("Copy payload")}</span>`,
    attrs: { type: "button" },
  });
  copyBtn.addEventListener("click", async () => {
    const ok = await copyText(payloadInput.value);
    ctx.notify(
      ok ? t("Payload copied.") : t("Clipboard is unavailable."),
      ok ? "success" : "warn",
    );
  });

  const sampleBtn = el("button", {
    className: "btn",
    html: `${icon("spark", 13)}<span>${t("Sample")}</span>`,
    attrs: { type: "button" },
  });
  sampleBtn.addEventListener("click", () => {
    payloadInput.value = `SELECT count(*) FROM events WHERE at > ${Date.now()};`;
    setText(statusEl, "SAMPLED");
    window.setTimeout(() => setText(statusEl, "IDLE"), 900);
  });

  /* ——— Operator scratchpad ————————————————————————— */

  const padInput = el("textarea", {
    className: "input lab-pad-input mono",
    attrs: {
      rows: "5",
      spellcheck: "false",
      "aria-label": t("Sample text"),
      "data-role": "pad-input",
    },
  });
  padInput.value = "# Notes\nTODO: write the report\nDONE: ship it\ntodo: review";

  const padOps = el("input", {
    className: "input lab-pad-ops mono",
    attrs: {
      type: "text",
      spellcheck: "false",
      autocomplete: "off",
      placeholder: "first:3 | grep:todo | upper",
      "aria-label": t("Operator chain"),
      "data-role": "pad-ops",
    },
  });

  const padOut = el("pre", { className: "lab-pad-out mono", attrs: { "data-role": "pad-out" } });
  const padNote = el("span", { className: "lab-status mono", text: t("READY") });

  const runPad = (): void => {
    const parsed = parseTransform(padOps.value);
    if (!parsed.ok) {
      padNote.textContent = t("REFUSED");
      padNote.dataset.state = "error";
      padOut.replaceChildren(el("span", { className: "lab-pad-error", text: parsed.errors.join("; ") }));
      return;
    }
    const result = applyTransform(parsed.ops, padInput.value);
    padNote.dataset.state = result === null ? "filtered" : "ok";
    padNote.textContent = result === null ? t("DROPPED") : t("APPLIED");
    padOut.textContent = result ?? t("The chain dropped this value: nothing would reach the target.");
  };

  padOps.addEventListener("input", runPad);
  padInput.addEventListener("input", runPad);

  const root = el("div", { className: "lab-app" }, [
    el("div", { className: "lab-scroll" }, [
      el("header", { className: "lab-head" }, [
        el("span", { className: "micro", text: t("Extension · reference module") }),
        el("h1", { className: "lab-title", text: t("Build on AETHER.") }),
        el("p", {
          className: "lab-lede",
          text: t("This module is the contract. It owns its DOM, exposes a pipe, registers commands and writes to the VFS — without a single kernel change."),
        }),
      ]),
      el("div", { className: "lab-grid" }, [
        el("section", { className: "lab-card lab-card--wide" }, [
          el("div", { className: "lab-card-head" }, [
            el("span", { className: "micro", text: t("Channel") }),
            statusEl,
          ]),
          payloadInput,
          el("div", { className: "lab-actions" }, [sendBtn, sampleBtn, copyBtn]),
          el("p", {
            className: "lab-hint",
            text: t("Publish pushes the payload through the “Lab channel” output. Open Pipes (Alt+P) and connect it to another module."),
          }),
        ]),
        el("section", { className: "lab-card" }, [
          el("div", { className: "lab-card-head" }, [
            el("span", { className: "micro", text: t("Traffic") }),
            countEl,
          ]),
          logEl,
        ]),
        el("section", { className: "lab-card lab-card--wide" }, [
          el("div", { className: "lab-card-head" }, [
            el("span", { className: "micro", text: t("Operator bench") }),
            padNote,
          ]),
          padInput,
          padOps,
          padOut,
          el("p", {
            className: "lab-hint",
            text: t("Test a chain here before wiring it to a link. Same parser, same operators the pipeboard runs."),
          }),
        ]),
        el("section", { className: "lab-card lab-card--code" }, [
          el("div", { className: "lab-card-head" }, [
            el("span", { className: "micro", text: t("Contract") }),
            el("span", { className: "lab-chip mono", text: t("ctx") }),
          ]),
          el("pre", { className: "lab-pre" }, [
            el("code", {
              text: [
                "defineApp({",
                "  id: 'lab',",
                "  name: 'Lab',",
                "  glyph: 'spark',",
                "  load: () => import('./lab').then(m => m.module),",
                "});",
                "",
                "// inside mount(ctx)",
                "const emit = ctx.pipes.output(port);",
                "ctx.pipes.input(port, handler);",
                "ctx.commands.register({ id, title, run });",
                "ctx.halo.show({ text, kind, actions });",
                "ctx.notify(message, tone);",
              ].join("\n"),
            }),
          ]),
        ]),
      ]),
      el("footer", { className: "lab-foot" }, [
        el("span", {
          className: "faint",
          text: t("Try: select text anywhere in this module, or run “Lab: save transcript” from the intent bar."),
        }),
        el("button", {
          className: "btn btn--sm",
          text: t("Save transcript"),
          attrs: { type: "button" },
        }),
      ]),
    ]),
  ]);

  const saveBtn = root.querySelector<HTMLButtonElement>(".lab-foot .btn");
  saveBtn?.addEventListener("click", saveTranscript);

  ctx.root.append(root);
  runPad();
  ctx.setTitle(t("Lab"));

  renderLog();
  pushWidgets();
  addEntry("note", "Lab mounted. Registering ports and commands.");

  return () => {
    for (const dispose of disposers) dispose();
    stopInput();
    root.remove();
  };
}

function stringify(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

export const module: AppModule = {
  mount,
};
