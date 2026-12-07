/** Tiny DOM builder: one helper instead of a framework. */

/** Tags and attributes a markup sink will let through. Everything else is dropped. */
const HTML_TAGS: ReadonlySet<string> = new Set([
  "p", "br", "strong", "em", "code", "pre", "ul", "ol", "li", "blockquote",
  "hr", "h1", "h2", "h3", "h4", "h5", "h6", "a", "span", "mark", "del", "svg",
]);
const SVG_NS = "http://www.w3.org/2000/svg";
const HTML_ATTRS: ReadonlySet<string> = new Set(["class", "data-lang", "href", "rel", "target", "title", "aria-hidden"]);
const SVG_TAGS: ReadonlySet<string> = new Set([
  "svg", "g", "path", "circle", "rect", "line", "polyline", "polygon", "ellipse",
]);
const SVG_ATTRS: ReadonlySet<string> = new Set([
  "class", "d", "fill", "stroke", "stroke-width", "stroke-linecap", "stroke-linejoin",
  "fill-rule", "clip-rule", "viewBox", "width", "height", "x", "y", "rx", "ry",
  "cx", "cy", "r", "points", "transform", "opacity", "aria-hidden", "focusable",
  "xmlns",
]);
const SAFE_URL = /^(?:https?:|mailto:|#|\/|\.\.?\/)/i;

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
  if (props.html !== undefined) setMarkup(node, props.html);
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
  // An SVG parsed as XML without `xmlns` is in no namespace: it keeps its
  // attributes and its class, gets a zero box and paints nothing — invisible,
  // present, and impossible to spot in a screenshot-less review. Anything in that
  // state goes through the namespace-aware path instead of vanishing.
  if (svg.namespaceURI !== SVG_NS) {
    setMarkup(node, markup);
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

/**
 * Replaces a node's children with sanitised markup.
 *
 * Parsing happens in an inert document (SVG/XML when the markup is an icon,
 * HTML otherwise), then only allowlisted tags and attributes are imported, and
 * links are restricted to safe schemes. Nothing here goes through `innerHTML`,
 * so a note, a theme name or a file name can never become executable markup.
 */
export function setMarkup(node: Element, markup: string): void {
  const trimmed = markup.trim();
  if (!trimmed) {
    clear(node);
    return;
  }
  // One parser for icons and prose: inline <svg> is legal HTML, and parsing as
  // an inert document means no script runs and no handler is attached.
  const parsed = new DOMParser().parseFromString(trimmed, "text/html");
  const fragment = document.createDocumentFragment();
  for (const child of [...parsed.body.childNodes]) {
    const clean = sanitizeNode(child, false);
    if (clean) fragment.append(clean);
  }
  node.replaceChildren(fragment);
}

function sanitizeNode(source: Node, insideSvg: boolean): Node | null {
  if (source.nodeType === Node.TEXT_NODE) return document.createTextNode(source.textContent ?? "");
  if (source.nodeType !== Node.ELEMENT_NODE) return null;
  const element = source as Element;
  const tag = element.tagName.toLowerCase();
  const svg = insideSvg || tag === "svg";
  const allowedTags = svg ? SVG_TAGS : HTML_TAGS;
  if (tag === "parsererror" || !allowedTags.has(tag)) return null;

  const clean = svg
    ? document.createElementNS(SVG_NS, tag)
    : document.createElement(tag);
  const allowedAttrs = svg ? SVG_ATTRS : HTML_ATTRS;
  for (const attribute of [...element.attributes]) {
    const name = attribute.name;
    if (!allowedAttrs.has(name)) continue;
    if (name === "href" && !SAFE_URL.test(attribute.value)) continue;
    clean.setAttribute(name, attribute.value);
  }
  if (tag === "a" && clean.hasAttribute("href")) {
    clean.setAttribute("rel", "noreferrer noopener");
    clean.setAttribute("target", "_blank");
  }
  for (const child of [...element.childNodes]) {
    const childClean = sanitizeNode(child, svg);
    if (childClean) clean.append(childClean);
  }
  return clean;
}

/** An icon followed by a text label, without handing markup to a DOM sink. */
export function setIconLabel(node: Element, markup: string, label: string): void {
  const holder = document.createElement("span");
  setIcon(holder, markup);
  const text = document.createElement("span");
  text.textContent = label;
  node.replaceChildren(...holder.childNodes, text);
}
