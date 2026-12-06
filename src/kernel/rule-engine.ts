/**
 * Rule evaluation: matching a context against a condition, and rendering the
 * text an action writes. Split from the rule book so the matching code is
 * fetched by the runner (after boot) and not by the kernel itself.
 */
import type { RuleContext, RuleWhen } from "./rules";

/** `*` matches one path segment, `**` matches anything, `?` one character. */
export function matchesPath(pattern: string | undefined, path: string | undefined): boolean {
  if (!pattern) return true;
  if (path === undefined) return false;
  const source = pattern
    .split("")
    .map((char) => (char === "*" ? "*" : char.replace(/[.+^${}()|[\]\\]/g, "\\$&")))
    .join("")
    .replace(/\/\*\*$/g, "\u0002")
    .replace(/\*\*\//g, "\u0000")
    .replace(/\*\*/g, "\u0001")
    .replace(/\*/g, "[^/]*")
    .replace(/\u0000/g, "(?:.*/)?")
    .replace(/\u0001/g, ".*")
    // `?` is substituted before the group below is inserted, or the `?` inside
    // that group would be rewritten into a character class.
    .replace(/\?/g, "[^/]")
    .replace(/\u0002/g, "(?:/.*)?");
  try {
    return new RegExp(`^${source}$`).test(path);
  } catch {
    return false;
  }
}

export function matchesRule(when: RuleWhen, context: RuleContext): boolean {
  if (when.on !== context.event) return false;
  // `update` means "the contents changed": a new file counts, because a rule
  // that ignores creation is a rule that misses half its cases.
  if (when.change) {
    const wanted = when.change;
    const actual = context.change;
    const same =
      wanted === actual || (wanted === "update" && actual === "create");
    if (!same) return false;
  }
  if (when.fromApp && when.fromApp !== context.app) return false;
  if (!matchesPath(when.path, context.path)) return false;
  if (when.contains) {
    const haystack = `${context.text ?? ""}\n${context.value ?? ""}`.toLowerCase();
    if (!haystack.includes(when.contains.toLowerCase())) return false;
  }
  return true;
}

/**
 * Substitutes `{path}`, `{text}`, `{app}`, `{value}` and `{time}`. Nothing is
 * evaluated: a rule can produce text, never run it.
 */
export function renderTemplate(template: string, context: RuleContext): string {
  return template.replace(/\{(\w+)\}/g, (_match, key: string) => {
    switch (key) {
      case "path":
        return context.path ?? "";
      case "text":
        return context.text ?? "";
      case "app":
        return context.app ?? "";
      case "value":
        return context.value ?? "";
      case "time":
        return new Date(context.at).toISOString();
      default:
        return `{${key}}`;
    }
  });
}

/** The first non-empty line of a text, trimmed — what an inbox entry wants. */
export function firstLine(text: string, limit = 120): string {
  const line = text.split("\n").find((candidate) => candidate.trim().length > 0) ?? "";
  const trimmed = line.trim();
  return trimmed.length <= limit ? trimmed : `${trimmed.slice(0, limit - 1)}…`;
}

