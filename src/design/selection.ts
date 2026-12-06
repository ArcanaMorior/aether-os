/**
 * Viewport rect of a caret inside a textarea. A hidden mirror replicates the
 * textarea's typography so wrapping matches exactly. Used by the action halo;
 * call it on selection changes, never per animation frame.
 */
export function textareaCaretRect(
  textarea: HTMLTextAreaElement,
  position: number,
): { x: number; y: number; width: number; height: number } {
  const rect = textarea.getBoundingClientRect();
  const computed = getComputedStyle(textarea);
  const mirror = document.createElement("div");

  const properties = [
    "boxSizing",
    "width",
    "paddingTop",
    "paddingRight",
    "paddingBottom",
    "paddingLeft",
    "borderTopWidth",
    "borderRightWidth",
    "borderBottomWidth",
    "borderLeftWidth",
    "fontFamily",
    "fontSize",
    "fontWeight",
    "fontStyle",
    "lineHeight",
    "letterSpacing",
    "wordSpacing",
    "textTransform",
    "textIndent",
    "whiteSpace",
    "wordBreak",
    "overflowWrap",
    "tabSize",
  ] as const;

  mirror.style.position = "fixed";
  mirror.style.left = `${rect.left}px`;
  mirror.style.top = `${rect.top}px`;
  mirror.style.width = `${rect.width}px`;
  mirror.style.height = `${rect.height}px`;
  mirror.style.visibility = "hidden";
  mirror.style.pointerEvents = "none";
  mirror.style.overflow = "hidden";
  mirror.style.whiteSpace = "pre-wrap";
  mirror.style.wordBreak = "break-word";
  for (const property of properties) {
    mirror.style[property] = computed[property];
  }

  const content = textarea.value.slice(0, Math.max(0, position));
  mirror.textContent = content;
  const marker = document.createElement("span");
  marker.textContent = "\u200b";
  mirror.append(marker);
  document.body.append(mirror);
  mirror.scrollTop = textarea.scrollTop;

  const markerRect = marker.getBoundingClientRect();
  const lineHeight = Number.parseFloat(computed.lineHeight) || 20;
  document.body.removeChild(mirror);

  return {
    x: markerRect.left || rect.left,
    y: (markerRect.top || rect.top) + lineHeight / 2,
    width: 0,
    height: 0,
  };
}
