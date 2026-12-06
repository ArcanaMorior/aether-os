import { normalizePath } from "@/kernel/vfs";

/** Split a shell line into arguments, honouring single and double quotes. */
export function tokenize(input: string): string[] {
  const tokens: string[] = [];
  let current = "";
  let quote: '"' | "'" | null = null;
  let escaped = false;
  let hasContent = false;

  for (const char of input) {
    if (escaped) {
      current += char;
      escaped = false;
      hasContent = true;
      continue;
    }
    if (char === "\\") {
      escaped = true;
      continue;
    }
    if (quote) {
      if (char === quote) quote = null;
      else current += char;
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      hasContent = true;
      continue;
    }
    if (/\s/.test(char)) {
      if (hasContent) {
        tokens.push(current);
        current = "";
        hasContent = false;
      }
      continue;
    }
    current += char;
    hasContent = true;
  }
  if (hasContent) tokens.push(current);
  return tokens;
}

export function resolvePathArg(cwd: string, arg: string): string {
  if (arg.startsWith("/")) return normalizePath(arg);
  return normalizePath(cwd === "/" ? `/${arg}` : `${cwd}/${arg}`);
}

export interface Redirect {
  content: string;
  target: string;
}

/** Supports the classic `echo text > path` form. */
export function parseRedirect(input: string): Redirect | null {
  const match = /^echo(?:\s+([\s\S]*?))?\s*>\s*(\S+)\s*$/.exec(input.trim());
  if (!match) return null;
  let content = (match[1] ?? "").trim();
  if (
    content.length >= 2 &&
    ((content.startsWith('"') && content.endsWith('"')) ||
      (content.startsWith("'") && content.endsWith("'")))
  ) {
    content = content.slice(1, -1);
  }
  return { content, target: match[2] ?? "" };
}
