/**
 * The five query chips, as data.
 *
 * They live in their own module because two things read them: the intent bar
 * (which renders them) and the i18n integrity test (which must prove their
 * labels are translated in every language). Importing the bar from a test to get
 * at the labels would drag a DOM component into a node process for no reason.
 */
export interface QueryChip {
  /** English source string, translated at render time. */
  label: string;
  /** The syntax the chip writes into the bar, verbatim. */
  query: string;
}

export const QUERY_CHIPS: ReadonlyArray<QueryChip> = [
  { label: "Open tasks", query: "state:open" },
  { label: "With links", query: "has:link" },
  { label: "Last 7 days", query: "since:7d" },
  { label: "Under /notes", query: "path:/notes" },
  { label: "Tagged oggi", query: "tag:oggi" },
];
