/**
 * Three-way line merge for linked sessions.
 *
 * When two windows change the same file, the kernel must not pick a winner: it
 * merges the two versions against the state they both started from, the way a
 * version control system does. Clean, disjoint edits merge silently; edits that
 * touch the same lines are kept side by side with conflict markers, because a
 * lost paragraph is worse than a visible marker.
 *
 * This is line merging, not a CRDT. It is deterministic — both windows compute
 * the same result from the same inputs — which is what makes convergence
 * possible without a server telling anyone who won.
 */

export interface MergeLabels {
  local: string;
  remote: string;
  base: string;
}

export interface MergeResult {
  text: string;
  /** False when at least one conflict block was written. */
  clean: boolean;
  conflicts: number;
  /** True when the inputs were too large to merge line by line. */
  oversize?: boolean;
}

/** Beyond these sizes the table is unsafe; a conflict block is honest instead. */
const MAX_TOTAL_LINES = 4_000;
const MAX_MIDDLE_LINES = 1_200;

interface Hunk {
  /** Base line range [start, end) that this hunk replaces. */
  start: number;
  end: number;
  lines: string[];
}

const DEFAULT_LABELS: MergeLabels = { local: "local", remote: "remote", base: "base" };

function splitLines(text: string): string[] {
  if (text === "") return [];
  return text.replace(/\r\n/g, "\n").split("\n");
}

function joinLines(lines: string[]): string {
  return lines.join("\n");
}

/** Longest common subsequence table over the trimmed middles. */
function lcsMatrix(a: string[], b: string[]): Uint32Array {
  const width = b.length + 1;
  const table = new Uint32Array((a.length + 1) * width);
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      table[i * width + j] =
        a[i] === b[j]
          ? (table[(i + 1) * width + (j + 1)] ?? 0) + 1
          : Math.max(table[(i + 1) * width + j] ?? 0, table[i * width + (j + 1)] ?? 0);
    }
  }
  return table;
}

/**
 * Changes from `base` to `side`, as replaced base ranges. Common prefix and
 * suffix are stripped first, so a one-line edit in a 500-line note never builds
 * a 500×500 table.
 */
function hunksBetween(base: string[], side: string[]): Hunk[] {
  let prefix = 0;
  while (prefix < base.length && prefix < side.length && base[prefix] === side[prefix]) prefix += 1;
  let suffix = 0;
  while (
    suffix < base.length - prefix &&
    suffix < side.length - prefix &&
    base[base.length - 1 - suffix] === side[side.length - 1 - suffix]
  ) {
    suffix += 1;
  }

  const baseMiddle = base.slice(prefix, base.length - suffix);
  const sideMiddle = side.slice(prefix, side.length - suffix);
  if (baseMiddle.length === 0 && sideMiddle.length === 0) return [];
  if (baseMiddle.length === 0) {
    return [{ start: prefix, end: prefix, lines: sideMiddle }];
  }
  if (sideMiddle.length === 0) {
    return [{ start: prefix, end: prefix + baseMiddle.length, lines: [] }];
  }

  const table = lcsMatrix(baseMiddle, sideMiddle);
  const width = sideMiddle.length + 1;
  const hunks: Hunk[] = [];
  let i = 0;
  let j = 0;
  let current: Hunk | null = null;

  const flush = (): void => {
    if (current) {
      hunks.push(current);
      current = null;
    }
  };

  while (i < baseMiddle.length || j < sideMiddle.length) {
    const same = i < baseMiddle.length && j < sideMiddle.length && baseMiddle[i] === sideMiddle[j];
    if (same) {
      flush();
      i += 1;
      j += 1;
      continue;
    }
    const skipBase =
      i < baseMiddle.length &&
      (j >= sideMiddle.length || (table[(i + 1) * width + j] ?? 0) >= (table[i * width + (j + 1)] ?? 0));
    if (!current) current = { start: prefix + i, end: prefix + i, lines: [] };
    if (skipBase) {
      current.end = prefix + i + 1;
      i += 1;
    } else {
      current.lines.push(sideMiddle[j] ?? "");
      j += 1;
    }
  }
  flush();
  return hunks.map((hunk) => ({ ...hunk, start: hunk.start, end: hunk.end }));
}

function conflictBlock(
  labels: MergeLabels,
  baseLines: string[],
  localLines: string[],
  remoteLines: string[],
): string[] {
  const block = [`<<<<<<< ${labels.local}`, ...localLines];
  if (baseLines.length > 0) block.push(`||||||| ${labels.base}`, ...baseLines);
  block.push("=======", ...remoteLines, `>>>>>>> ${labels.remote}`);
  return block;
}

/**
 * Merges `local` and `remote` against `base`.
 *
 * Pass the two labels already ordered canonically (see {@link orderSides}): the
 * caller must produce identical arguments on both sessions, or the two sides
 * would write different text and never converge.
 */
export function merge3(
  base: string,
  local: string,
  remote: string,
  labels: MergeLabels = DEFAULT_LABELS,
): MergeResult {
  if (local === remote) return { text: local, clean: true, conflicts: 0 };

  const baseLines = splitLines(base);
  const localLines = splitLines(local);
  const remoteLines = splitLines(remote);

  if (
    baseLines.length + localLines.length + remoteLines.length > MAX_TOTAL_LINES ||
    Math.min(localLines.length, remoteLines.length) > MAX_MIDDLE_LINES
  ) {
    return {
      text: joinLines(conflictBlock(labels, baseLines.slice(0, 200), localLines, remoteLines)),
      clean: false,
      conflicts: 1,
      oversize: true,
    };
  }

  const localHunks = hunksBetween(baseLines, localLines);
  const remoteHunks = hunksBetween(baseLines, remoteLines);

  const out: string[] = [];
  let cursor = 0;
  let conflicts = 0;
  let li = 0;
  let ri = 0;

  while (li < localHunks.length || ri < remoteHunks.length) {
    const lh = localHunks[li];
    const rh = remoteHunks[ri];

    if (lh && (!rh || lh.end <= rh.start)) {
      // Local only: base up to the change, then the change.
      out.push(...baseLines.slice(cursor, lh.start), ...lh.lines);
      cursor = lh.end;
      li += 1;
      continue;
    }
    if (rh && (!lh || rh.end <= lh.start)) {
      out.push(...baseLines.slice(cursor, rh.start), ...rh.lines);
      cursor = rh.end;
      ri += 1;
      continue;
    }
    if (!lh || !rh) break;

    // Overlapping ranges.
    if (joinLines(lh.lines) === joinLines(rh.lines)) {
      // Both sides made the same edit: keep it once, no conflict.
      const start = Math.min(lh.start, rh.start);
      out.push(...baseLines.slice(cursor, start), ...lh.lines);
      cursor = Math.max(lh.end, rh.end);
      li += 1;
      ri += 1;
      continue;
    }

    const start = Math.min(lh.start, rh.start);
    const end = Math.max(lh.end, rh.end);
    out.push(...baseLines.slice(cursor, start));
    const localChunk = [
      ...baseLines.slice(lh.start, Math.min(lh.start, start)),
      ...lh.lines,
      ...baseLines.slice(lh.end, end),
    ];
    const remoteChunk = [
      ...baseLines.slice(rh.start, Math.min(rh.start, start)),
      ...rh.lines,
      ...baseLines.slice(rh.end, end),
    ];
    out.push(...conflictBlock(labels, baseLines.slice(start, end), localChunk, remoteChunk));
    conflicts += 1;
    cursor = end;
    li += 1;
    ri += 1;
  }

  out.push(...baseLines.slice(cursor));
  return { text: joinLines(out), clean: conflicts === 0, conflicts };
}

/**
 * Orders two sides by session id so both sessions describe the same merge the
 * same way: same base argument, same local/remote order, same marker labels.
 */
export function orderSides(
  selfId: string,
  selfText: string,
  peerId: string,
  peerText: string,
): { local: string; remote: string; labels: MergeLabels } {
  const selfLabel = shortId(selfId);
  const peerLabel = shortId(peerId);
  if (selfId <= peerId) {
    return { local: selfText, remote: peerText, labels: { local: selfLabel, remote: peerLabel, base: "base" } };
  }
  return { local: peerText, remote: selfText, labels: { local: peerLabel, remote: selfLabel, base: "base" } };
}

function shortId(id: string): string {
  const tail = id.split("_").pop() ?? id;
  return tail.slice(0, 6).toLowerCase();
}
