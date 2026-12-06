export interface FuzzyMatch {
  score: number;
  indices: number[];
}

const WORD_BOUNDARY = /[\s/._\-:[\]()]/;

function isWordStart(target: string, index: number): boolean {
  if (index === 0) return true;
  const prev = target[index - 1] ?? "";
  if (WORD_BOUNDARY.test(prev)) return true;
  const current = target[index] ?? "";
  return prev === prev.toLowerCase() && current !== current.toLowerCase();
}

/**
 * Score how well `query` describes `target`. Higher is better; null means no
 * match. Direct substrings always beat scattered subsequences.
 */
export function fuzzyMatch(query: string, target: string): FuzzyMatch | null {
  const q = query.trim().toLowerCase();
  const t = target.toLowerCase();
  if (!q) return { score: 0, indices: [] };
  if (q.length > t.length) return null;

  const direct = t.indexOf(q);
  if (direct !== -1) {
    let score = 120 - direct * 2;
    if (direct === 0) score += 40;
    if (isWordStart(t, direct)) score += 24;
    if (t === q) score += 40;
    score += Math.min(20, q.length * 2);
    return { score, indices: range(direct, q.length) };
  }

  const indices: number[] = [];
  let cursor = 0;
  let score = 0;
  let consecutive = 0;

  for (const char of q) {
    const found = t.indexOf(char, cursor);
    if (found === -1) return null;
    if (found > cursor) consecutive = 0;
    score += 4;
    if (isWordStart(t, found)) score += 10;
    if (consecutive > 0) score += 6;
    score -= Math.min(6, (found - cursor) * 0.4);
    consecutive += 1;
    indices.push(found);
    cursor = found + 1;
  }

  // Scattered matches across very long labels are weak signals.
  const coverage = q.length / t.length;
  score = score * (0.55 + coverage * 0.45);
  return score > 0 ? { score, indices } : null;
}

/** Best match across a label and its keywords; keyword hits are discounted. */
export function fuzzyBest(
  query: string,
  label: string,
  keywords: string[] = [],
): FuzzyMatch | null {
  let best = fuzzyMatch(query, label);
  for (const keyword of keywords) {
    const match = fuzzyMatch(query, keyword);
    if (match) {
      const discounted = { score: match.score * 0.72, indices: [] as number[] };
      if (!best || discounted.score > best.score) best = discounted;
    }
  }
  return best;
}

function range(start: number, length: number): number[] {
  return Array.from({ length }, (_, i) => start + i);
}
