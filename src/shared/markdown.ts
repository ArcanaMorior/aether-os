import { escapeHtml } from "@/shared/util";

/**
 * A deliberately small markdown renderer (headings, lists, quotes, rules,
 * fenced code, inline emphasis/code/links). It escapes all source text before
 * formatting, so untrusted notes cannot inject markup.
 */
export function renderMarkdown(source: string): string {
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  const out: string[] = [];
  let paragraph: string[] = [];
  let list: "ul" | "ol" | null = null;
  let code: string[] | null = null;
  let codeLang = "";

  const flushParagraph = (): void => {
    if (paragraph.length === 0) return;
    out.push(`<p>${inline(paragraph.join(" "))}</p>`);
    paragraph = [];
  };

  const closeList = (): void => {
    if (!list) return;
    out.push(`</${list}>`);
    list = null;
  };

  const closeBlocks = (): void => {
    flushParagraph();
    closeList();
  };

  for (const raw of lines) {
    const line = raw.trimEnd();

    if (code !== null) {
      if (/^```/.test(line.trim())) {
        out.push(
          `<pre><code${codeLang ? ` data-lang="${escapeHtml(codeLang)}"` : ""}>${code.join("\n")}</code></pre>`,
        );
        code = null;
        codeLang = "";
      } else {
        code.push(escapeHtml(raw));
      }
      continue;
    }

    const fence = /^```\s*([\w-]*)\s*$/.exec(line.trim());
    if (fence) {
      closeBlocks();
      code = [];
      codeLang = fence[1] ?? "";
      continue;
    }

    if (line.trim() === "") {
      closeBlocks();
      continue;
    }

    if (/^(-{3,}|\*{3,})$/.test(line.trim())) {
      closeBlocks();
      out.push("<hr />");
      continue;
    }

    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      closeBlocks();
      const level = heading[1]?.length ?? 1;
      out.push(`<h${level}>${inline(heading[2] ?? "")}</h${level}>`);
      continue;
    }

    if (/^&gt;\s?/.test(escapeHtml(line)) || /^>\s?/.test(line)) {
      closeBlocks();
      out.push(`<blockquote>${inline(line.replace(/^>\s?/, ""))}</blockquote>`);
      continue;
    }

    const unordered = /^\s*[-*+]\s+(.*)$/.exec(line);
    if (unordered) {
      flushParagraph();
      if (list !== "ul") {
        closeList();
        out.push("<ul>");
        list = "ul";
      }
      out.push(`<li>${inline(unordered[1] ?? "")}</li>`);
      continue;
    }

    const ordered = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    if (ordered) {
      flushParagraph();
      if (list !== "ol") {
        closeList();
        out.push("<ol>");
        list = "ol";
      }
      out.push(`<li>${inline(ordered[1] ?? "")}</li>`);
      continue;
    }

    closeList();
    paragraph.push(line);
  }

  if (code !== null) {
    out.push(`<pre><code>${code.join("\n")}</code></pre>`);
  }
  closeBlocks();
  return out.join("\n");
}

function inline(text: string): string {
  const escaped = escapeHtml(text);
  return escaped
    .split(/(`[^`\n]+`)/g)
    .map((part) => {
      if (part.startsWith("`") && part.endsWith("`") && part.length > 1) {
        return `<code>${part.slice(1, -1)}</code>`;
      }
      return part
        .replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>")
        .replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>")
        .replace(
          /\[([^\]\n]+)\]\((https?:\/\/[^\s)"]+|\/[^\s)"]*)\)/g,
          '<a href="$2" target="_blank" rel="noreferrer noopener">$1</a>',
        );
    })
    .join("");
}

/** Rough word count that ignores code fences and markdown punctuation. */
export function countWords(source: string): number {
  const prose = source
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/[#>*_`~[\]-]/g, " ")
    .trim();
  if (!prose) return 0;
  return prose.split(/\s+/).filter(Boolean).length;
}
