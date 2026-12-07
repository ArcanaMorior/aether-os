import type { Preset } from "./types";

/**
 * Operations: the checklist you run under pressure, the incident note you keep
 * while it is happening, and a rule that says out loud when a sev-one note
 * appears — because the one thing that fails in an incident is somebody
 * remembering to tell somebody.
 */
export const runbook: Preset = {
  id: "runbook",
  title: "Runbook and incidents",
  summary:
    "Deploy and incident runbooks with a rule that speaks when a sev-one note is opened, a timeline you can write in real time, and the bridge for real commands.",
  firstMove: "Create a note under /runbooks/incidents with #sev1 and the workspace notifies you.",
  glyph: "bolt",
  assumes: ["terminal", "bridge"],
  files: [
    {
      path: "/runbooks/README.md",
      content: [
        "# Runbooks",
        "",
        "A runbook is read while something is on fire, so it is written as commands",
        "and checks, never as prose.",
        "",
        "- `/runbooks/deploy.md` — the path from a merge to production",
        "- `/runbooks/incidents` — one file per incident, written live",
        "- `/runbooks/Templates` — the shapes to copy",
        "",
        "## The bridge",
        "",
        "`!<command>` runs on your machine through a bridge you started and allowed:",
        "",
        "```",
        "export AETHER_BRIDGE_ALLOW='kubectl get,kubectl logs,git status'",
        "node bridge/aether-bridge.mjs",
        "```",
        "",
        "then `bridge <token>` in the intent bar. The allowlist is literal prefixes:",
        "`kubectl get` does not let `kubectl get --anything` become `kubectl apply`.",
        "",
        "## During an incident",
        "",
        "Write the note as you go, not after. `why` then answers the only question",
        "that matters in the postmortem — what did we change, and what did that",
        "change cause — without anyone reconstructing it from memory.",
      ].join("\n"),
    },
    {
      path: "/runbooks/deploy.md",
      content: [
        "# Deploy",
        "",
        "- [ ] Pipeline green on the commit you are actually shipping",
        "- [ ] Migrations are backwards compatible with the version still running",
        "- [ ] Feature flag off, deploy, flag on",
        "- [ ] Watch the error rate for ten minutes",
        "- [ ] Rollback written down *before* pressing the button",
        "",
        "```",
        "!git status",
        "!kubectl get pods",
        "```",
        "",
        "Rollback is a runbook too. If it is not written down, it is improvisation",
        "with a deadline.",
      ].join("\n"),
    },
    {
      path: "/runbooks/incidents/2026-01-01 - example.md",
      content: [
        "# INC — elevated write latency",
        "",
        "**Sev** 2  **Start** 09:12  **Owner** ",
        "",
        "## Timeline",
        "",
        "- 09:12 alerts fire: p99 write latency, five minutes over threshold",
        "- 09:15 rollback of yesterday's deploy started",
        "- 09:22 latency back to baseline, two writes lost, both reconstructed",
        "",
        "## What we believed, and when",
        "",
        "Say the wrong things too. The wrong hypothesis at 09:14 is evidence about",
        "the alerting, not a confession.",
        "",
        "- [ ] Postmortem written within the week",
        "- [ ] The check that would have caught this, added",
        "",
        "`#sev2 #postmortem`",
      ].join("\n"),
    },
    {
      path: "/data/oncall.md",
      content: [
        "# On call",
        "",
        "| Week | Who |",
        "| --- | --- |",
        "",
        "Escalation is a name and a number, not a channel: a channel is a room",
        "everyone has muted.",
      ].join("\n"),
    },
  ],
  lenses: [
    { name: "Open runbook steps", query: "path:/runbooks state:open", limit: 8 },
    { name: "Recent incidents", query: "path:/runbooks/incidents since:90d", limit: 6 },
  ],
  rules: [
    {
      name: "Severity one opened",
      when: { on: "fs:change", path: "/runbooks/incidents/**", contains: "#sev1" },
      actions: [{ kind: "notify", template: "Sev 1 note touched: {path}" }],
      cooldownMs: 5_000,
    },
  ],
};
