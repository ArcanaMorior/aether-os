/** Tiny DOM builder: one helper instead of a framework. */

export interface ElProps {
  className?: string;
  text?: string;
  html?: string;
  title?: string;
  attrs?: Record<string, string | number | boolean | null | undefined>;
  dataset?: Record<string, string>;
}

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: ElProps = {},
  children: Array<Node | string> = [],
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (props.className) node.className = props.className;
  if (props.text !== undefined) node.textContent = props.text;
  if (props.html !== undefined) node.innerHTML = props.html;
  if (props.title !== undefined) node.title = props.title;
  if (props.attrs) {
    for (const [name, value] of Object.entries(props.attrs)) {
      if (value === null || value === undefined || value === false) continue;
      node.setAttribute(name, value === true ? "" : String(value));
    }
  }
  if (props.dataset) {
    for (const [name, value] of Object.entries(props.dataset)) node.dataset[name] = value;
  }
  for (const child of children) {
    node.append(typeof child === "string" ? document.createTextNode(child) : child);
  }
  return node;
}

export function clear(node: Element): void {
  node.replaceChildren();
}

export function setText(node: Element, value: string): void {
  if (node.textContent !== value) node.textContent = value;
}

/**
 * Replaces a node's children with an inline icon. The markup is parsed as inert
 * SVG/XML instead of going through the HTML parser, so no script, event handler
 * or foreign element can ride along with it.
 */
export function setIcon(node: Element, markup: string): void {
  const parsed = new DOMParser().parseFromString(markup, "image/svg+xml");
  const svg = parsed.documentElement;
  if (!svg || svg.nodeName.toLowerCase() !== "svg") {
    clear(node);
    return;
  }
  node.replaceChildren(document.importNode(svg, true));
}

/** Highlight fuzzy-match indices without injecting markup. */
export function highlight(text: string, indices: number[]): DocumentFragment {
  const fragment = document.createDocumentFragment();
  if (indices.length === 0) {
    fragment.append(text);
    return fragment;
  }
  const set = new Set(indices);
  let buffer = "";
  let marking = false;
  const flush = (): void => {
    if (!buffer) return;
    if (marking) {
      const mark = document.createElement("mark");
      mark.className = "match";
      mark.textContent = buffer;
      fragment.append(mark);
    } else {
      fragment.append(buffer);
    }
    buffer = "";
  };
  for (let i = 0; i < text.length; i += 1) {
    const next = set.has(i);
    if (next !== marking) {
      flush();
      marking = next;
    }
    buffer += text[i] ?? "";
  }
  flush();
  return fragment;
}

export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.tagName === "INPUT" ||
    target.tagName === "TEXTAREA" ||
    target.tagName === "SELECT" ||
    target.isContentEditable
  );
}
