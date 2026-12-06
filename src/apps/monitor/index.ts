import type { AppContext, AppModule } from "@/kernel/apps";
import type { TapEvent } from "@/kernel/event-bus";
import type { KernelEventMap } from "@/kernel/events";
import { clear, el, setText } from "@/design/dom";
import { icon } from "@/design/icons";
import { AETHER_VERSION } from "@/kernel/kernel";
import { formatBytes, formatDuration, formatRelative } from "@/shared/util";
import "./monitor.css";
import { localeDateLocale, t } from "@/shared/i18n";

interface Sparkline {
  svg: SVGSVGElement;
  line: SVGPolylineElement;
  area: SVGPolygonElement;
  update: (values: number[], ceiling: number) => void;
}

function createSparkline(): Sparkline {
  // pi-lens-ignore: hardcoded-url -- an XML namespace identifier, never fetched
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 100 34");
  svg.setAttribute("preserveAspectRatio", "none");
  svg.setAttribute("class", "spark");
  svg.setAttribute("aria-hidden", "true");
  const area = document.createElementNS(ns, "polygon");
  area.setAttribute("class", "spark-area");
  const line = document.createElementNS(ns, "polyline");
  line.setAttribute("class", "spark-line");
  svg.append(area, line);

  const update = (values: number[], ceiling: number): void => {
    if (values.length === 0) {
      line.setAttribute("points", "");
      area.setAttribute("points", "");
      return;
    }
    const max = Math.max(ceiling, ...values, 1);
    const points = values.map((value, index) => {
      const x = values.length === 1 ? 100 : (index / (values.length - 1)) * 100;
      const y = 32 - Math.min(1, Math.max(0, value / max)) * 30;
      return `${x.toFixed(2)},${y.toFixed(2)}`;
    });
    line.setAttribute("points", points.join(" "));
    area.setAttribute("points", `0,34 ${points.join(" ")} 100,34`);
  };

  return { svg, line, area, update };
}

function mount(ctx: AppContext): () => void {
  const { kernel } = ctx;
  const fpsHistory: number[] = [];
  const eventHistory: number[] = [];
  let visible = true;
  let frames = 0;
  let lastFrameAt = performance.now();
  let frameMs = 0;
  let eventCount = 0;
  let lastEventCount = 0;
  let eventRate = 0;
  let rafId = 0;

  const fpsValue = el("span", { className: "stat-value mono", text: "—" });
  const eventValue = el("span", { className: "stat-value mono", text: "0" });
  const moduleValue = el("span", { className: "stat-value mono", text: "0" });
  const heapValue = el("span", { className: "stat-value mono", text: t("n/a") });
  const storageValue = el("span", { className: "stat-value mono", text: t("0 B") });
  const frameValue = el("span", { className: "stat-value mono", text: "—" });
  const fpsSpark = createSparkline();
  const eventSpark = createSparkline();
  const processList = el("div", { className: "monitor-processes" });
  const processCount = el("span", { className: "monitor-count mono", text: "0" });
  const eventsList = el("div", { className: "monitor-events" });
  const footer = el("div", { className: "monitor-foot mono" });
  const liveDot = el("span", { className: "monitor-live-dot", dataset: { state: "on" } });

  const card = (
    label: string,
    value: HTMLElement,
    detail: string,
    spark?: Sparkline,
  ): HTMLElement =>
    el("div", { className: "stat-card" }, [
      el("div", { className: "stat-head" }, [
        el("span", { className: "micro", text: label }),
        el("span", { className: "stat-detail mono", text: detail }),
      ]),
      value,
      spark
        ? el("div", { className: "stat-spark" }, [spark.svg])
        : el("div", { className: "stat-spark stat-spark--empty" }),
    ]);

  const root = el("div", { className: "app monitor-app" }, [
    el("header", { className: "monitor-head" }, [
      el("div", { className: "monitor-title" }, [
        el("span", { className: "micro", text: t("Telemetry") }),
        el("h2", { className: "monitor-heading", text: t("Live system") }),
      ]),
      el("span", { className: "monitor-live" }, [liveDot, el("span", { text: t("sampling") })]),
    ]),
    el("div", { className: "monitor-scroll" }, [
      el("section", { className: "stat-grid" }, [
        card("Frame rate", fpsValue, "fps", fpsSpark),
        card("Event rate", eventValue, "/ s", eventSpark),
        card("Modules", moduleValue, "mounted"),
        card("Frame time", frameValue, "ms"),
        card("Heap", heapValue, "JS"),
        card("Workspace", storageValue, "VFS"),
      ]),
      el("section", { className: "monitor-section" }, [
        el("div", { className: "monitor-section-head" }, [
          el("span", { className: "micro", text: t("Modules") }),
          processCount,
          el("span", { className: "spacer" }),
          el("span", { className: "faint monitor-hint", text: t("focus or terminate") }),
        ]),
        processList,
      ]),
      el("section", { className: "monitor-section" }, [
        el("div", { className: "monitor-section-head" }, [
          el("span", { className: "micro", text: t("Event stream") }),
          el("span", { className: "spacer" }),
          el("span", { className: "faint monitor-hint", text: t("last 12") }),
        ]),
        eventsList,
      ]),
      footer,
    ]),
  ]);
  ctx.root.append(root);

  const emitFrameState = ctx.pipes.output({
    id: "frame",
    name: "Frame state",
    kind: "json",
    description: "FPS, frame time, modules and event rate, sampled each second",
  });

  const updateWidgets = (): void => {
    const ownLinks = kernel.pipes
      .getState()
      .links.filter((link) => link.from.startsWith("monitor::") || link.to.startsWith("monitor::")).length;
    ctx.setWidgets([
      { id: "fps", label: t("Frame rate"), value: `${fpsValue.textContent ?? "—"} fps`, tone: "accent" },
      { id: "events", label: t("Events / s"), value: String(eventRate) },
      { id: "modules", label: t("Modules"), value: String(kernel.processes.list().length) },
      { id: "storage", label: t("Workspace"), value: formatBytes(kernel.fs.byteSize) },
      { id: "pipes", label: t("Pipes"), value: String(ownLinks), hint: ownLinks ? "live routing" : "Alt+P to connect" },
    ]);
  };

  const renderProcesses = (): void => {
    const processes = kernel.processes.list();
    setText(processCount, String(processes.length));
    setText(moduleValue, String(processes.length));
    clear(processList);
    if (processes.length === 0) {
      processList.append(el("div", { className: "monitor-empty faint", text: t("No modules running.") }));
      return;
    }
    for (const process of processes) {
      const row = el("div", { className: "process-row" });
      row.append(
        el("span", {
          className: "process-state",
          dataset: { state: process.state },
          html: icon("dot", 8),
          title: process.state,
        }),
        el("span", { className: "process-name", text: process.name }),
        el("span", { className: "process-id mono", text: process.appId }),
        el("span", {
          className: "process-uptime mono",
          text: formatDuration(Date.now() - process.startedAt),
        }),
        el("span", {
          className: "process-badge mono",
          text: process.state === "active" ? "active" : "background",
          dataset: { state: process.state },
        }),
      );
      if (process.state !== "active") {
        const focusBtn = el("button", {
          className: "btn btn--sm",
          text: t("Focus"),
          attrs: { type: "button", "aria-label": t("Focus {name}", { name: process.name }) },
        });
        focusBtn.addEventListener("click", () => kernel.focus(process.appId));
        row.append(focusBtn);
      } else {
        row.append(el("span", { className: "process-gap" }));
      }
      const killBtn = el("button", {
        className: "icon-btn process-kill",
        html: icon("close", 13),
        attrs: {
          type: "button",
          title: t("Terminate {name}", { name: process.name }),
          "aria-label": t("Terminate {name}", { name: process.name }),
        },
      });
      killBtn.addEventListener("click", () => kernel.closeApp(process.appId));
      row.append(killBtn);
      processList.append(row);
    }
  };

  const pushEvent = (event: TapEvent<KernelEventMap>): void => {
    if (!visible) return;
    eventCount += 1;
    const time = new Date(event.at).toLocaleTimeString(localeDateLocale(), {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    const row = el("div", { className: "event-row" }, [
      el("span", { className: "event-time mono", text: time }),
      el("span", { className: "event-name mono", text: event.name }),
      el("span", { className: "event-summary truncate", text: summarize(event) }),
    ]);
    eventsList.prepend(row);
    while (eventsList.childElementCount > 12) eventsList.lastElementChild?.remove();
  };

  const tick = (): void => {
    rafId = requestAnimationFrame((now) => {
      if (!visible) return;
      frames += 1;
      const elapsed = now - lastFrameAt;
      if (elapsed >= 600) {
        const fps = Math.round((frames * 1000) / elapsed);
        frameMs = elapsed / Math.max(1, frames);
        frames = 0;
        lastFrameAt = now;
        fpsHistory.push(fps);
        if (fpsHistory.length > 40) fpsHistory.shift();
        setText(fpsValue, String(fps));
        setText(frameValue, frameMs.toFixed(1));
        fpsSpark.update(fpsHistory, 120);
      }
      tick();
    });
  };

  const interval = setInterval(() => {
    if (!visible) return;
    eventRate = Math.max(0, eventCount - lastEventCount);
    lastEventCount = eventCount;
    eventHistory.push(eventRate);
    if (eventHistory.length > 40) eventHistory.shift();
    setText(eventValue, String(eventRate));
    eventSpark.update(eventHistory, Math.max(12, eventRate));

    const memory = (
      performance as Performance & {
        memory?: { usedJSHeapSize: number; jsHeapSizeLimit: number };
      }
    ).memory;
    if (memory) {
      const used = memory.usedJSHeapSize / 1024 / 1024;
      const limit = memory.jsHeapSizeLimit / 1024 / 1024;
      setText(heapValue, `${used.toFixed(0)} / ${limit.toFixed(0)} MB`);
    } else {
      setText(heapValue, "n/a");
    }
    setText(storageValue, formatBytes(kernel.fs.byteSize));
    emitFrameState({
      fps: Number(fpsValue.textContent) || 0,
      frameMs: Number(frameMs.toFixed(1)),
      modules: kernel.processes.list().length,
      eventsPerSecond: eventRate,
      heap: heapValue.textContent,
    });
    setText(
      footer,
      `aether ${AETHER_VERSION} · ${kernel.bus.emissions} bus events · ${kernel.fs.nodeCount} fs nodes · up ${formatDuration(kernel.uptimeMs)} · ${formatRelative(kernel.startedAt)}`,
    );
    updateWidgets();
  }, 1000);

  const offTap = kernel.bus.tap(pushEvent);
  const offProcesses = [
    kernel.bus.on("process:spawn", renderProcesses),
    kernel.bus.on("process:close", renderProcesses),
    kernel.bus.on("process:state", renderProcesses),
    kernel.bus.on("process:focus", renderProcesses),
    kernel.bus.on("pipe:change", updateWidgets),
  ];
  const offVisibility = ctx.onVisibility((isVisible) => {
    visible = isVisible;
    if (isVisible) {
      lastFrameAt = performance.now();
      frames = 0;
      lastEventCount = eventCount;
      cancelAnimationFrame(rafId);
      tick();
    } else {
      cancelAnimationFrame(rafId);
    }
  });

  renderProcesses();
  updateWidgets();

  return () => {
    cancelAnimationFrame(rafId);
    clearInterval(interval);
    offTap();
    for (const off of offProcesses) off();
    offVisibility();
  };

  function summarize(event: TapEvent<KernelEventMap>): string {
    switch (event.name) {
      case "fs:change": {
        const payload = event.payload as KernelEventMap["fs:change"];
        return `${payload.type} ${payload.path}`;
      }
      case "process:spawn": {
        const payload = event.payload as KernelEventMap["process:spawn"];
        return `spawn ${payload.process.appId}`;
      }
      case "process:focus": {
        const payload = event.payload as KernelEventMap["process:focus"];
        return `focus ${payload.appId ?? "none"}`;
      }
      case "process:state": {
        const payload = event.payload as KernelEventMap["process:state"];
        return `${payload.appId} → ${payload.state}`;
      }
      case "process:close": {
        const payload = event.payload as KernelEventMap["process:close"];
        return `closed ${payload.appId}`;
      }
      case "process:params": {
        const payload = event.payload as KernelEventMap["process:params"];
        return `${payload.appId} params ${Object.keys(payload.params).join(",")}`;
      }
      case "settings:change": {
        const payload = event.payload as KernelEventMap["settings:change"];
        return `${payload.theme} · ${payload.accent} · ${payload.density}`;
      }
      case "toast": {
        const payload = event.payload as KernelEventMap["toast"];
        return `${payload.tone}: ${payload.message.slice(0, 70)}`;
      }
      case "persistence:save": {
        const payload = event.payload as KernelEventMap["persistence:save"];
        return `${payload.bytes} bytes written`;
      }
      case "persistence:error": {
        const payload = event.payload as KernelEventMap["persistence:error"];
        return `save failed: ${payload.reason}`;
      }
      case "kernel:ready": {
        const payload = event.payload as KernelEventMap["kernel:ready"];
        return `${payload.nodes} nodes · ${payload.apps} apps`;
      }
      case "pipe:change": {
        const payload = event.payload as KernelEventMap["pipe:change"];
        return `${payload.links.length} live links`;
      }
      case "pipe:data": {
        const payload = event.payload as KernelEventMap["pipe:data"];
        return `${payload.envelope.fromApp} → ${payload.envelope.preview.slice(0, 42)}`;
      }
      case "history:change": {
        const payload = event.payload as KernelEventMap["history:change"];
        return `${payload.entries.length} states · at ${payload.cursor + 1}`;
      }
      case "history:restore": {
        const payload = event.payload as KernelEventMap["history:restore"];
        return `restored ${payload.label}`;
      }
      default:
        return "";
    }
  }
}

export const module: AppModule = { mount };
