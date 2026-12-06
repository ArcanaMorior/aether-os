import { describe, expect, it } from "vitest";
import { MAX_HIGHLIGHT_CHARS, highlightMarkdown, inline, lineKind } from "../src/shared/highlight";

describe("editor highlighting", () => {
  it("classifies the line shapes a note actually has", () => {
    expect(lineKind("# Title", false)).toBe("heading");
    expect(lineKind("### smaller", false)).toBe("heading");
    expect(lineKind("- [ ] task", false)).toBe("task");
    expect(lineKind("- item", false)).toBe("list");
    expect(lineKind("1. first", false)).toBe("list");
    expect(lineKind("> quoted", false)).toBe("quote");
    expect(lineKind("---", false)).toBe("rule");
    expect(lineKind("plain words", false)).toBe("text");
    expect(lineKind("```ts", false)).toBe("code");
    expect(lineKind("inside a fence", true)).toBe("code");
  });

  it("escapes everything before adding markup", () => {
    const result = highlightMarkdown('<img src=x onerror="alert(1)">\n**bold** and `code`');
    expect(result.html).toContain("&lt;img");
    expect(result.html).not.toContain("<img");
    expect(result.html).toContain('<strong class="hl-strong">bold</strong>');
    expect(result.html).toContain('<code class="hl-code">code</code>');
  });

  it("colours whole lines and leaves the text intact", () => {
    const source = "# Heading\n\n- [ ] a task\n> quote";
    const { html } = highlightMarkdown(source);
    expect(html).toContain('<span class="hl-heading"># Heading</span>');
    expect(html).toContain('<span class="hl-task">- [ ] a task</span>');
    expect(html).toContain('<span class="hl-quote">&gt; quote</span>');
    // Stripping the tags gives the original text back, byte for byte.
    const text = html.replace(/<\/?span[^>]*>/g, "").replace(/&gt;/g, ">").replace(/&lt;/g, "<").replace(/&amp;/g, "&");
    expect(text).toBe(source);
  });

  it("keeps inline spans inside the line they belong to", () => {
    expect(inline("a **b** c")).toBe('a <strong class="hl-strong">b</strong> c');
    expect(inline("*em* and **strong**")).toBe('<em class="hl-em">em</em> and <strong class="hl-strong">strong</strong>');
    expect(inline("[label](https://example.com)")).toBe('<span class="hl-link">label</span>');
  });

  it("refuses to colour a document that would freeze the tab", () => {
    const huge = "x".repeat(MAX_HIGHLIGHT_CHARS + 1);
    const result = highlightMarkdown(huge);
    expect(result.plain).toBe(true);
    expect(result.html).toBe(huge);
    expect(result.lines).toBe(1);
  });

  it("does not leave a trailing break that would shift the caret", () => {
    expect(highlightMarkdown("# a\n# b").html.endsWith("\n")).toBe(false);
  });
});
