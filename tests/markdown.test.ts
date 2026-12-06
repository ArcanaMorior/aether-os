import { describe, expect, it } from "vitest";
import { countWords, renderMarkdown } from "../src/shared/markdown";

describe("renderMarkdown", () => {
  it("renders headings, lists, quotes and rules", () => {
    const html = renderMarkdown("# Title\n\n- one\n- two\n\n> quote\n\n---");
    expect(html).toContain("<h1>Title</h1>");
    expect(html).toContain("<ul>");
    expect(html).toContain("<li>one</li>");
    expect(html).toContain("<blockquote>quote</blockquote>");
    expect(html).toContain("<hr />");
  });

  it("supports ordered lists and fenced code with language", () => {
    const html = renderMarkdown("1. first\n2. second\n\n```ts\nconst a = 1 < 2;\n```");
    expect(html).toContain("<ol>");
    expect(html).toContain('<pre><code data-lang="ts">const a = 1 &lt; 2;</code></pre>');
  });

  it("renders emphasis, inline code and safe links", () => {
    const html = renderMarkdown("**bold** *it* `x` [site](https://example.com)");
    expect(html).toContain("<strong>bold</strong>");
    expect(html).toContain("<em>it</em>");
    expect(html).toContain("<code>x</code>");
    expect(html).toContain('href="https://example.com"');
  });

  it("escapes untrusted markup", () => {
    const html = renderMarkdown('<script>alert("x")</script> & <img src=x>');
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain("&amp;");
  });

  it("rejects javascript: links", () => {
    const html = renderMarkdown("[click](javascript:alert(1))");
    expect(html).not.toContain('href="javascript:');
  });

  it("keeps paragraphs separate", () => {
    expect(renderMarkdown("one\n\ntwo")).toBe("<p>one</p>\n<p>two</p>");
  });
});

describe("countWords", () => {
  it("ignores code blocks and markdown punctuation", () => {
    expect(countWords("# Hello\n\nworld")).toBe(2);
    expect(countWords("```\nnot counted\n```")).toBe(0);
    expect(countWords("")).toBe(0);
  });
});
