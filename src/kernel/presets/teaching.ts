import type { Preset } from "./types";

/**
 * A course workspace.
 *
 * Teaching is where this system is unusually strong, because the two features
 * that look like magic in a demo — a rule you can judge before trusting, and a
 * timeline you can scrub — are exactly the two things a student needs to see
 * happen once. The lesson notes carry the exercises; the lenses do the grading
 * triage.
 */
export const teaching: Preset = {
  id: "teaching",
  title: "Course and teaching",
  summary:
    "A syllabus, lesson notes and exercises with open tasks. One lens shows what is still to grade, the other what is still to hand out.",
  firstMove: "Pin the grading lens and tick exercises off as you read them.",
  glyph: "spark",
  assumes: [],
  files: [
    {
      path: "/course/README.md",
      content: [
        "# Course workspace",
        "",
        "The syllabus is a checklist, not a table: a table goes stale the moment a",
        "week slips.",
        "",
        "## Twelve weeks",
        "",
        "- [ ] 01 — The kernel: state, events, one place to write",
        "- [ ] 02 — The shell: nothing on screen that does not earn the space",
        "- [ ] 03 — Capabilities: the module gets what it declared, nothing more",
        "- [ ] 04 — History: a workspace you can walk backwards",
        "- [ ] 05 — Queries and indexes: asking instead of browsing",
        "",
        "## Two demos that land",
        "",
        "1. **`whatif` before the rule exists.** Write a rule that appends a line to",
        "   an inbox, then replay it over the past. The number it prints — including",
        "   the duplicates it would have produced — is the lesson.",
        "2. **The timeline scrubber.** Break something on purpose, then drag the rail",
        "   back. Students believe rollback after they have used it, not after they",
        "   have been told about it.",
        "",
        "Exercises live under `/course/exercises` with an `#exercise` tag so the",
        "grading lens finds them without a spreadsheet.",
      ].join("\n"),
    },
    {
      path: "/course/lessons/01 - The kernel.md",
      content: [
        "# 01 — The kernel",
        "",
        "Three claims to defend in class:",
        "",
        "1. Everything the system knows lives in one place, so it can be audited and",
        "   replayed. `kernel.fs` is the single sink; there is no second way in.",
        "2. The kernel never touches the document. If a feature needs a DOM node, it",
        "   is shell, not kernel — and that rule is what keeps it testable.",
        "3. Capabilities are checked at the boundary. A module receives a filtered",
        "   filesystem, not the kernel and not a promise.",
        "",
        "## Exercise",
        "",
        "- [ ] Add an event to the bus and a subscriber that logs it. Change no other",
        "      file. If you had to edit the kernel to observe it, the event is wrong.",
        "",
        "`#lesson`",
      ].join("\n"),
    },
    {
      path: "/course/exercises/Ex1 - one write path.md",
      content: [
        "# Exercise 1 — one write path",
        "",
        "- [ ] Break the invariant on purpose: write directly in a module",
        "- [ ] Find what stops being true (audit? history? the index?)",
        "- [ ] Restore it and write down the symptom you saw",
        "",
        "The goal is not the fix. It is the symptom: the thing nobody would notice",
        "until a workspace has been wrong for a month.",
        "",
        "`#exercise`",
      ].join("\n"),
    },
    {
      path: "/course/exercises/Ex2 - a capability you cannot have.md",
      content: [
        "# Exercise 2 — a capability you cannot have",
        "",
        "- [ ] Write a module that declares `fs:read /notes/**`",
        "- [ ] Try to read `/system/rules.json`",
        "- [ ] Explain why the refusal is at the boundary and not inside your module",
        "",
        "`#exercise`",
      ].join("\n"),
    },
    {
      path: "/course/syllabus.md",
      content: [
        "# Syllabus",
        "",
        "| Week | Topic | Reading |",
        "| --- | --- | --- |",
        "| 01 | The kernel | `/course/lessons/01 - The kernel.md` |",
        "",
        "Fill this in as the course runs. A syllabus written in advance is a wish;",
        "one kept as you go is a record.",
      ].join("\n"),
    },
  ],
  lenses: [
    { name: "To grade", query: "path:/course/exercises state:open", limit: 8 },
    { name: "Still to hand out", query: "path:/course/lessons state:open", limit: 6 },
  ],
};
