/**
 * Pipe operators: a tiny, line-oriented filter language for a live link.
 *
 *   first:3 | grep:todo | upper
 *
 * The point is not to be awk — it is to let a pipe express an intent instead of
 * dumping a whole document into the next module. Every operator is pure, has a
 * fixed cost, and returns `null` when the envelope should be dropped.
 */

/** A compiled operator: text in, text out, or `null` to drop the envelope. */
export type PipeOp = (value: string) => string | null;

export interface PipeOpHelp {
  id: string;
  usage: string;
  description: string;
}

export const PIPE_OP_HELP: ReadonlyArray<PipeOpHelp> = [
  { id: "trim", usage: "trim", description: "Strip leading and trailing whitespace" },
  { id: "upper", usage: "upper", description: "Uppercase the text" },
  { id: "lower", usage: "lower", description: "Lowercase the text" },
  { id: "first", usage: "first:3", description: "Keep the first N lines" },
  { id: "last", usage: "last:3", description: "Keep the last N lines" },
  { id: "grep", usage: "grep:todo", description: "Keep lines containing the text (any case)" },
  { id: "drop", usage: "drop:todo", description: "Remove lines containing the text (any case)" },
  { id: "head", usage: "head:80", description: "Cap the text at N characters" },
];

export type TransformParse =
  | { ok: true; ops: PipeOp[]; source: string }
  | { ok: false; errors: string[] };

const MAX_SOURCE = 200;
const MAX_OPS = 8;
const MAX_LINES = 10_000;
const MAX_CHARS = 1_000_000;

const WHOLE_TEXT_OPS = new Set(["trim", "upper", "lower"]);

function clampInt(raw: string, max: number): number | null {
  if (!/^\d+$/.test(raw)) return null;
  const value = Number.parseInt(raw, 10);
  if (!Number.isFinite(value) || value < 1) return null;
  return Math.min(value, max);
}

function lines(value: string): string[] {
  return value.split("\n");
}

function compileOne(id: string, arg: string): { op: PipeOp } | { error: string } {
  if (WHOLE_TEXT_OPS.has(id)) {
    if (arg) return { error: `${id} takes no argument` };
    if (id === "trim") return { op: (value) => value.trim() };
    if (id === "upper") return { op: (value) => value.toUpperCase() };
    return { op: (value) => value.toLowerCase() };
  }

  if (id === "first" || id === "last") {
    const count = clampInt(arg, MAX_LINES);
    if (count === null) return { error: `${id} needs a positive line count, e.g. ${id}:3` };
    return {
      op: (value) => {
        const rows = lines(value);
        return (id === "first" ? rows.slice(0, count) : rows.slice(-count)).join("\n");
      },
    };
  }

  if (id === "grep" || id === "drop") {
    const needle = arg.toLowerCase();
    if (!needle) return { error: `${id} needs text to match, e.g. ${id}:todo` };
    return {
      op: (value) => {
        const kept = lines(value).filter((line) =>
          id === "grep" ? line.toLowerCase().includes(needle) : !line.toLowerCase().includes(needle),
        );
        // A filter that matches nothing drops the envelope: the next module
        // should not be told the note "became empty".
        return kept.length === 0 ? null : kept.join("\n");
      },
    };
  }

  if (id === "head") {
    const count = clampInt(arg, MAX_CHARS);
    if (count === null) return { error: "head needs a positive character count, e.g. head:80" };
    return { op: (value) => value.slice(0, count) };
  }

  return { error: `unknown operator "${id || "(empty)"}"` };
}

/**
 * Parses `first:3 | grep:todo`. An invalid source is rejected whole: a pipe
 * never runs half a filter, because half a filter is a silent data bug.
 */
export function parseTransform(source: string): TransformParse {
  const text = source.trim();
  if (!text) return { ok: true, ops: [], source: "" };
  if (text.length > MAX_SOURCE) return { ok: false, errors: [`operators are limited to ${MAX_SOURCE} characters`] };

  const segments = text.split("|").map((segment) => segment.trim());
  if (segments.length > MAX_OPS) return { ok: false, errors: [`at most ${MAX_OPS} operators`] };

  const ops: PipeOp[] = [];
  const errors: string[] = [];
  for (const [index, segment] of segments.entries()) {
    if (!segment) {
      errors.push(`operator ${index + 1} is empty`);
      continue;
    }
    const colon = segment.indexOf(":");
    const id = (colon === -1 ? segment : segment.slice(0, colon)).trim().toLowerCase();
    const arg = colon === -1 ? "" : segment.slice(colon + 1).trim();
    if (id === "upper" && arg) {
      errors.push("upper takes no argument");
      continue;
    }
    const compiled = compileOne(id, arg);
    if ("error" in compiled) errors.push(compiled.error);
    else ops.push(compiled.op);
  }

  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, ops, source: segments.join(" | ") };
}

/** Runs a compiled chain. Returns `null` when an operator drops the envelope. */
export function applyTransform(ops: readonly PipeOp[], value: string): string | null {
  let current: string | null = value;
  for (const op of ops) {
    if (current === null) return null;
    current = op(current);
  }
  return current;
}
