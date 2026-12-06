/**
 * Windowed editing for large documents.
 *
 * A `<textarea>` holding two megabytes costs hundreds of milliseconds per
 * keystroke — the browser re-synchronises and re-lays-out the whole value, and
 * no amount of care in the listener changes that. So above a threshold the
 * editor stops holding the document: it holds a *window* of it, and edits are
 * spliced back by offset.
 *
 * The maths is here, pure and testable; the notes app only moves the caret.
 */

export const WINDOW_CHARS = 60_000;
/** How close to an edge the caret has to get before the window slides. */
export const WINDOW_MARGIN = 1_500;

export interface DocWindow {
  start: number;
  end: number;
}

export function isWindowed(length: number, limit: number): boolean {
  return length > limit;
}

/** The window that contains `caret`, clamped to the document. */
export function windowFor(length: number, caret: number, size = WINDOW_CHARS): DocWindow {
  if (length <= size) return { start: 0, end: length };
  const anchor = Math.min(Math.max(0, caret), length);
  let start = Math.max(0, anchor - Math.floor(size / 2));
  if (start + size > length) start = Math.max(0, length - size);
  // Prefer a line boundary so the first visible line is not a fragment.
  const end = Math.min(length, start + size);
  return { start, end };
}

/** True when the caret is close enough to an edge that the window should move. */
export function needsRecenter(window: DocWindow, caret: number, margin = WINDOW_MARGIN): boolean {
  return caret - window.start < margin || window.end - caret < margin;
}

export interface SpliceResult {
  doc: string;
  start: number;
  end: number;
}

/**
 * Replaces `[start, end)` with `slice`. The window keeps its start: sliding it
 * on every keystroke would make the text jump under the caret. The end follows
 * the change in length, and {@link needsRecenter} decides when to move.
 */
export function spliceWindow(doc: string, window: DocWindow, slice: string): SpliceResult {
  const previous = window.end - window.start;
  const next = `${doc.slice(0, window.start)}${slice}${doc.slice(window.end)}`;
  const end = Math.min(next.length, window.start + slice.length);
  return { doc: next, start: window.start, end: Math.max(end, window.start + Math.min(previous, slice.length)) };
}

/** Caret position inside the document, given the window and the local caret. */
export function toDocumentOffset(window: DocWindow, caretInSlice: number): number {
  return window.start + caretInSlice;
}

/** Caret position inside the window, clamped — used after the window slides. */
export function toWindowOffset(window: DocWindow, documentOffset: number): number {
  return Math.min(Math.max(0, documentOffset - window.start), window.end - window.start);
}
