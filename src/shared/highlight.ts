/**
 * Markdown highlighting for the editor overlay.
 *
 * A textarea cannot colour its own text, so the editor draws a second layer
 * behind it with identical metrics and lets the caret sit on top. That layer
 * needs HTML, and the one rule that matters is: the *text is escaped*, always,
 * before any markup is added. Nothing here trusts the document.
 *
 * Pure and bounded: past `MAX_HIGHLIGHT_CHARS` the text is escaped and left
 * plain, because colouring a two-megabyte note is a way to freeze a laptop.
 */
import { escapeHtml } from "@/shared/util";

export const MAX_HIGHLIGHT_CHARS = 300_000;

export type LineKind = "heading" | "task" | "list" | "quote" | "code" | "rule" | "text";

/** The class a line gets, or null for a plain paragraph. */
export function lineKind(line: string, inFence: boolean): LineKind {
  if (/^\s{0,3}(```|~~~)/.test(line)) return "code";
  if (inFence) return "code";
  if (/^\s{0,3}#{1,6}\s/.test(line)) return "heading";
  if (/^\s*[-*+]\s+\[[ xX]\]\s/.test(line)) return "task";
  if (/^\s*([-*+]|\d+[.)])\s+/.test(line)) return "list";
  if (/^\s*>\s?/.test(line)) return "quote";
  if (/^\s{0,3}(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) return "rule";
  return "text";
}

/** Inline spans: bold, italic, code and links. Input is escaped first. */
export function inline(text: string): string {
  let out = escapeHtml(text);
  out = out.replace(/`([^`]+)`/g, '<code class="hl-code">$1</code>');
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong class="hl-strong">$1</strong>');
  out = out.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em class="hl-em">$2</em>');
  out = out.replace(
    /\[([^\]]+)\]\(([^)\s]+)\)/g,
    '<span class="hl-link">$1</span>',
  );
  return out;
}

export interface HighlightResult {
  html: string;
  lines: number;
  /** True when the document was too large and was only escaped. */
  plain: boolean;
}

export function highlightMarkdown(source: string): HighlightResult {
  const lines = source.split("\n");
  if (source.length > MAX_HIGHLIGHT_CHARS) {
    return { html: escapeHtml(source), lines: lines.length, plain: true };
  }

  let inFence = false;
  const out: string[] = [];
  for (const line of lines) {
    const kind = lineKind(line, inFence);
    if (kind === "code" && /^\s{0,3}(```|~~~)/.test(line)) inFence = !inFence;
    const body = kind === "text" ? inline(line) : inline(line);
    out.push(kind === "text" ? `${body}\n` : `<span class="hl-${kind}">${body}</span>\n`);
  }
  // The last line has no trailing break, so the caret rests on a real line.
  const html = out.join("");
  return { html: html.endsWith("\n") ? html.slice(0, -1) : html, lines: lines.length, plain: false };
}
