import type { Preset } from "./types";

/**
 * Non-fiction and research: sources you will want to find again, questions that
 * are still open, and a draft that is allowed to be wrong in public.
 *
 * The point is that the index answers questions the file tree cannot: "what is
 * still open in chapter three", "what did I read this month", "which paragraph
 * cites something I never wrote down".
 */
export const research: Preset = {
  id: "research",
  title: "Research and long-form writing",
  summary:
    "Sources, open questions and a draft that stays queryable. Lenses keep what is unfinished in view while you write, and time travel keeps the version you cut.",
  firstMove: "Ask `#question state:open` in the intent bar instead of hunting through folders.",
  glyph: "notes",
  assumes: [],
  files: [
    {
      path: "/research/README.md",
      content: [
        "# Research workspace",
        "",
        "Three folders, and one rule: anything you will want to find again gets a",
        "tag the moment you write it.",
        "",
        "- `/research/sources` — what you read, one file per source, always with a link",
        "- `/research/questions` — what you do not know yet, with a checkbox each",
        "- `/research/draft` — the text itself, allowed to be provisional",
        "",
        "## Queries worth memorising",
        "",
        "```",
        "#question state:open          what is still unanswered",
        "path:/research/sources has:link since:30d    what you read this month",
        "#todo state:open              everything you still owe the draft",
        "```",
        "",
        "## Two habits that pay for themselves",
        "",
        "1. **Time travel before you delete.** Drag the timeline back instead of",
        "   cutting a paragraph out of spite; fork it if it was right after all.",
        "2. **A lens on the stage.** `#question state:open` pinned means the open",
        "   questions sit next to the draft while you write it — not in another tab.",
      ].join("\n"),
    },
    {
      path: "/research/questions/Open questions.md",
      content: [
        "# Open questions",
        "",
        "Keep them small enough to answer in one sitting, and let the tag do the",
        "finding.",
        "",
        "- [ ] Which of the two accounts of the 1974 decision is the primary one? #question",
        "- [ ] Does the report actually say \"voluntary\", or is that the summary? #question",
        "- [ ] Who else was in the room, and is there a minute of it? #question",
        "",
        "When one is answered, tick it and write the paragraph in the same move. The",
        "answer belongs to the draft; the question stays as the receipt.",
      ].join("\n"),
    },
    {
      path: "/research/sources/README.md",
      content: [
        "# Sources",
        "",
        "One file per source. A source with no link is a rumour; a link with no note",
        "is a bookmark you will never open again.",
        "",
        "- [Annual report, 1974](https://example.org/report-1974) — p. 14, table 2. #source",
        "- [Interview transcript](https://example.org/interview) — the \"voluntary\" line is at 00:41:12. #source",
        "",
        "`has:link since:30d` is the query that keeps this folder honest.",
      ].join("\n"),
    },
    {
      path: "/research/draft/Chapter 1.md",
      content: [
        "# 1 — The room",
        "",
        "Write the paragraph you can defend, and leave the honest hole where the",
        "evidence is missing. A draft that lies about its gaps is a draft you will",
        "rewrite from the beginning.",
        "",
        "> Provisional. If this paragraph turns out to be wrong, the timeline keeps",
        "> the version that was right.",
        "",
        "- [ ] Decide whether the scene opens in the corridor or the room #todo",
        "- [ ] Find the minute of the meeting that settles the second paragraph #todo",
        "",
        "The first sentence is doing the work of the first page. It should cost an",
        "afternoon.",
      ].join("\n"),
    },
    {
      path: "/research/To read.md",
      content: [
        "# To read",
        "",
        "- [ ] The other account of 1974 (borrowed, back on the 12th)",
        "- [ ] The minute book, if the archive answers",
        "",
        "Everything under `/research/sources` with `has:link` is already cited; this",
        "list is what is not yet.",
      ].join("\n"),
    },
  ],
  lenses: [
    { name: "Open questions", query: "#question state:open", limit: 8 },
    { name: "Read this month", query: "path:/research/sources since:30d", limit: 6 },
  ],
};
