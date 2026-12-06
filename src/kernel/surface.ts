/**
 * The surface protocol: how an isolated module describes its UI.
 *
 * A module that runs in a worker cannot touch the DOM — that is the point of
 * running it there. So instead of building elements it *describes* them, and the
 * host renders the description with its own components. The description is data:
 * no HTML strings, no attributes, no event handlers, a fixed node vocabulary and
 * a hard node budget. Rendering it cannot inject anything, because nothing in it
 * is markup.
 */
export type SurfaceNode =
  | { type: "column" | "row"; children: SurfaceNode[]; gap?: "sm" | "md" }
  | { type: "text"; text: string; tone?: "ink" | "muted" | "accent" | "warn"; size?: "sm" | "md" | "lg" }
  | { type: "list"; items: Array<{ text: string; detail?: string; action?: string }>; empty?: string }
  | { type: "button"; label: string; action: string; variant?: "default" | "primary" }
  | { type: "field"; label: string; action: string; value?: string; placeholder?: string }
  | { type: "stat"; label: string; value: string }
  | { type: "divider" };

export const MAX_SURFACE_NODES = 400;
export const MAX_SURFACE_DEPTH = 12;
export const MAX_SURFACE_TEXT = 2_000;

export type SurfaceValidation =
  | { ok: true; node: SurfaceNode }
  | { ok: false; error: string };

const NODE_TYPES = new Set([
  "column",
  "row",
  "text",
  "list",
  "button",
  "label",
  "field",
  "stat",
  "divider",
]);

function isText(value: unknown): value is string {
  return Object.prototype.toString.call(value) === "[object String]";
}

function clip(text: string, limit = MAX_SURFACE_TEXT): string {
  return text.length <= limit ? text : `${text.slice(0, limit - 1)}…`;
}

/** One of a fixed set, or the fallback. */
function pick<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return isText(value) && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

/**
 * Validates and sanitises a surface tree. Anything unknown is dropped, not
 * trusted: the renderer only ever sees node types it implements.
 */
export function validateSurface(input: unknown, depth = 0, budget = { left: MAX_SURFACE_NODES }): SurfaceValidation {
  if (depth > MAX_SURFACE_DEPTH) return { ok: false, error: "Surface is nested too deeply." };
  if (budget.left <= 0) return { ok: false, error: "Surface has too many nodes." };
  if (!input || Object.prototype.toString.call(input) !== "[object Object]") {
    return { ok: false, error: "A surface node must be an object." };
  }
  const node = input as Record<string, unknown>;
  if (!isText(node.type) || !NODE_TYPES.has(node.type)) {
    return { ok: false, error: `Unknown surface node "${String(node.type)}".` };
  }
  budget.left -= 1;

  switch (node.type) {
    case "column":
    case "row": {
      const children: SurfaceNode[] = [];
      const list = Array.isArray(node.children) ? node.children : [];
      for (const child of list) {
        const result = validateSurface(child, depth + 1, budget);
        if (!result.ok) return result;
        children.push(result.node);
      }
      return { ok: true, node: { type: node.type, children, gap: pick(node.gap, ["sm", "md"] as const, "md") } };
    }
    case "text":
      return {
        ok: true,
        node: {
          type: "text",
          text: clip(isText(node.text) ? node.text : ""),
          tone: pick(node.tone, ["ink", "muted", "accent", "warn"] as const, "ink"),
          size: pick(node.size, ["sm", "md", "lg"] as const, "md"),
        },
      };
    case "list": {
      const items = Array.isArray(node.items) ? node.items : [];
      const clean = items
        .slice(0, 100)
        .filter((item) => item && Object.prototype.toString.call(item) === "[object Object]")
        .map((item) => {
          const row = item as Record<string, unknown>;
          return {
            text: clip(isText(row.text) ? row.text : "", 400),
            detail: isText(row.detail) ? clip(row.detail, 400) : undefined,
            action: isText(row.action) ? clip(row.action, 80) : undefined,
          };
        });
      return {
        ok: true,
        node: { type: "list", items: clean, empty: isText(node.empty) ? clip(node.empty, 200) : undefined },
      };
    }
    case "button":
      if (!isText(node.action)) return { ok: false, error: "A button needs an action name." };
      return {
        ok: true,
        node: {
          type: "button",
          label: clip(isText(node.label) ? node.label : "Run", 80),
          action: clip(node.action, 80),
          variant: pick(node.variant, ["default", "primary"] as const, "default"),
        },
      };
    case "field":
      if (!isText(node.action)) return { ok: false, error: "A field needs an action name." };
      return {
        ok: true,
        node: {
          type: "field",
          label: clip(isText(node.label) ? node.label : "Value", 80),
          action: clip(node.action, 80),
          value: isText(node.value) ? clip(node.value, 400) : undefined,
          placeholder: isText(node.placeholder) ? clip(node.placeholder, 120) : undefined,
        },
      };
    case "stat":
      return {
        ok: true,
        node: {
          type: "stat",
          label: clip(isText(node.label) ? node.label : "", 60),
          value: clip(isText(node.value) ? node.value : "", 60),
        },
      };
    default:
      return { ok: true, node: { type: "divider" } };
  }
}

/** A stable, compact description of a surface, for logs and tests. */
export function describeSurface(node: SurfaceNode): string {
  switch (node.type) {
    case "column":
    case "row":
      return `${node.type}(${node.children.length})`;
    case "text":
      return `text:${node.text.slice(0, 40)}`;
    case "list":
      return `list(${node.items.length})`;
    case "button":
      return `button:${node.action}`;
    case "field":
      return `field:${node.action}`;
    case "stat":
      return `stat:${node.label}=${node.value}`;
    default:
      return "divider";
  }
}
