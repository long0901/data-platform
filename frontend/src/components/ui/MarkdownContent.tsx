"use client";

import React, { useState, useMemo, useRef, useEffect } from "react";
import { Check, Copy, Terminal, Image as ImageIcon } from "lucide-react";

export interface MarkdownContentProps {
  content: string;
  className?: string;
  variant?: "chat" | "document";
}

// Sub-component for lazy loading images with IntersectionObserver
function LazyMarkdownImage({ src, alt }: { src: string; alt: string }) {
  const containerRef = useRef<HTMLSpanElement>(null);
  const [isInViewport, setIsInViewport] = useState(
    () => typeof IntersectionObserver === "undefined"
  );
  const [isLoaded, setIsLoaded] = useState(false);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    if (typeof IntersectionObserver === "undefined") return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setIsInViewport(true);
          observer.disconnect();
        }
      },
      { rootMargin: "250px" }
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <span ref={containerRef} className="block my-3 w-full">
      {isInViewport ? (
        <span className="relative block">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={src}
            alt={alt || "Image"}
            onLoad={() => setIsLoaded(true)}
            className={`rounded-lg border border-border bg-surface shadow-xs max-w-full h-auto object-contain transition-all duration-300 hover:shadow-md ${
              isLoaded ? "opacity-100 scale-100" : "opacity-0 scale-press absolute inset-0"
            }`}
          />
          {!isLoaded && (
            <div className="flex min-h-empty-loading flex-col items-center justify-center gap-2 rounded-lg border border-border/70 bg-surface/80 p-4 text-3xs text-text-muted animate-pulse">
              <ImageIcon size={20} className="text-primary/60 animate-bounce" />
              <span>Loading image...</span>
            </div>
          )}
        </span>
      ) : (
        <div className="flex min-h-empty-compact flex-col items-center justify-center rounded-lg border border-dashed border-border/80 bg-surface/50 p-4 text-3xs text-text-muted">
          <div className="flex items-center gap-1.5 font-medium text-text-secondary">
            <ImageIcon size={14} className="text-text-muted" />
            <span>{alt || "Illustration image"}</span>
          </div>
          <span className="mt-1 text-4xs opacity-60">Will load when scrolled into view</span>
        </div>
      )}
      {alt ? (
        <span className="block mt-1.5 text-center text-3xs text-text-muted italic">
          📸 {alt}
        </span>
      ) : null}
    </span>
  );
}

// Sub-component for code blocks with copy-to-clipboard functionality
function CodeBlock({ code, language }: { code: string; language?: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="my-2.5 overflow-hidden rounded-lg border border-border bg-bg shadow-2xs">
      <div className="flex items-center justify-between border-b border-border/70 bg-surface px-3 py-1.5 text-3xs font-mono text-text-secondary">
        <div className="flex items-center gap-1.5">
          <Terminal size={12} className="text-primary" />
          <span className="uppercase font-semibold tracking-wider">{(language || "code").toUpperCase()}</span>
        </div>
        <button
          type="button"
          onClick={handleCopy}
          className="flex items-center gap-1 rounded px-1.5 py-0.5 text-text-secondary transition-colors hover:bg-surface-hover hover:text-text-primary cursor-pointer"
          title="Copy code"
        >
          {copied ? (
            <>
              <Check size={11} className="text-success" />
              <span className="text-success font-medium">Copied!</span>
            </>
          ) : (
            <>
              <Copy size={11} />
              <span>Copy</span>
            </>
          )}
        </button>
      </div>
      <pre className="overflow-x-auto p-3 text-2xs font-mono text-text-primary leading-relaxed">
        <code>{code}</code>
      </pre>
    </div>
  );
}

// Inline Markdown Parser: handles bold, italic, inline code, selectors, links
function parseInline(text: string): React.ReactNode[] {
  if (!text) return [];

  // Match:
  // 0. Images: ![alt](url)
  // 1. Links: [text](url)
  // 2. Bold: **bold** or __bold__
  // 3. Italic: *italic* or _italic_
  // 4. Inline code: `code`
  // 5. UI Selectors: #(?:btn|select|link|input|tab|table|card|form)-[a-zA-Z0-9_-]+
  const pattern = /(!\[[^\]]*\]\([^)]+\)|\[[^\]]+\]\([^)]+\)|\*\*[^*]+\*\*|__[^\_]+__|\*[^*]+\*|_[^\_]+_|`[^`]+`|#(?:btn|select|link|input|tab|table|card|form)-[a-zA-Z0-9_-]+)/g;

  const parts = text.split(pattern);
  const elements: React.ReactNode[] = [];

  parts.forEach((part, index) => {
    if (!part) return;

    // Image: ![alt](url)
    const imgMatch = part.match(/^!\[([^\]]*)\]\(([^)]+)\)$/);
    if (imgMatch) {
      const altText = imgMatch[1];
      let imgSrc = imgMatch[2];
      if (imgSrc.startsWith("assets/") || imgSrc.startsWith("./assets/")) {
        const cleanPath = imgSrc.replace(/^\.\//, "");
        imgSrc = `/api/workspace/asset?path=${encodeURIComponent(cleanPath)}`;
      }
      elements.push(
        <LazyMarkdownImage key={`img-lazy-${index}`} src={imgSrc} alt={altText} />
      );
      return;
    }

    // Link: [label](url)
    const linkMatch = part.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
    if (linkMatch) {
      elements.push(
        <a
          key={`link-${index}`}
          href={linkMatch[2]}
          target="_blank"
          rel="noopener noreferrer"
          className="font-medium text-primary underline underline-offset-2 hover:text-primary-hover transition-colors"
        >
          {linkMatch[1]}
        </a>
      );
      return;
    }

    // Bold: **text** or __text__
    if ((part.startsWith("**") && part.endsWith("**")) || (part.startsWith("__") && part.endsWith("__"))) {
      const inner = part.slice(2, -2);
      elements.push(
        <strong key={`bold-${index}`} className="font-semibold text-text-primary">
          {parseInline(inner)}
        </strong>
      );
      return;
    }

    // Italic: *text* or _text_
    if ((part.startsWith("*") && part.endsWith("*")) || (part.startsWith("_") && part.endsWith("_"))) {
      const inner = part.slice(1, -1);
      elements.push(
        <em key={`italic-${index}`} className="italic text-text-secondary">
          {parseInline(inner)}
        </em>
      );
      return;
    }

    // Inline Code: `code`
    if (part.startsWith("`") && part.endsWith("`")) {
      const code = part.slice(1, -1);
      elements.push(
        <code
          key={`code-${index}`}
          className="mx-0.5 rounded border border-border/80 bg-bg-app px-1.5 py-0.5 font-mono text-3xs font-medium text-primary shadow-2xs"
        >
          {code}
        </code>
      );
      return;
    }

    // UI Selector Badge: #btn-...
    if (part.startsWith("#") && /#(?:btn|select|link|input|tab|table|card|form)-[a-zA-Z0-9_-]+/.test(part)) {
      elements.push(
        <span
          key={`sel-${index}`}
          className="inline-flex items-center gap-0.5 mx-0.5 rounded border border-primary/30 bg-primary/10 px-1.5 py-0.2 font-mono text-3xs font-semibold text-primary shadow-2xs"
          title={`Target UI element: ${part}`}
        >
          <span className="opacity-60 text-4xs">#</span>
          {part.slice(1)}
        </span>
      );
      return;
    }

    // Plain text
    elements.push(<span key={`text-${index}`}>{part}</span>);
  });

  return elements;
}

type Block =
  | { type: "heading"; level: number; text: string }
  | { type: "code"; language: string; code: string }
  | { type: "blockquote"; lines: string[] }
  | { type: "callout"; text: string }
  | { type: "hr" }
  | { type: "list"; ordered: boolean; items: { text: string; indent: number; checked?: boolean }[] }
  | { type: "table"; headers: string[]; rows: string[][] }
  | { type: "paragraph"; text: string };

function parseMarkdownBlocks(rawContent: string): Block[] {
  const lines = rawContent.split("\n");
  const blocks: Block[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Empty lines
    if (!line.trim()) {
      i++;
      continue;
    }

    // Fenced Code Block
    if (line.trim().startsWith("```")) {
      const langMatch = line.trim().match(/^```([a-zA-Z0-9_-]*)/);
      const language = langMatch ? langMatch[1] : "";
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        codeLines.push(lines[i]);
        i++;
      }
      i++; // skip closing ```
      blocks.push({
        type: "code",
        language,
        code: codeLines.join("\n"),
      });
      continue;
    }

    // Horizontal Rule
    if (/^(\*\*\*|---|___)$/.test(line.trim())) {
      blocks.push({ type: "hr" });
      i++;
      continue;
    }

    // Heading (# to ######)
    const headingMatch = line.match(/^(#{1,6})\s+(.+)$/);
    if (headingMatch) {
      blocks.push({
        type: "heading",
        level: headingMatch[1].length,
        text: headingMatch[2].trim(),
      });
      i++;
      continue;
    }

    // Callout Note: *(Lưu ý: ...)* or *(Mẹo: ...)* or *Note: ...*
    const calloutMatch = line.match(/^\*\s*\((Lưu ý|Mẹo|Ghi chú|Note|Tip|Warning):\s*([^)]+)\)\s*\*$/i);
    if (calloutMatch) {
      blocks.push({
        type: "callout",
        text: `${calloutMatch[1]}: ${calloutMatch[2]}`,
      });
      i++;
      continue;
    }

    // Blockquote
    if (line.startsWith(">")) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].startsWith(">")) {
        quoteLines.push(lines[i].replace(/^>\s?/, ""));
        i++;
      }
      blocks.push({
        type: "blockquote",
        lines: quoteLines,
      });
      continue;
    }

    // Markdown Table
    if (line.trim().startsWith("|") && line.trim().endsWith("|")) {
      const tableLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith("|") && lines[i].trim().endsWith("|")) {
        tableLines.push(lines[i].trim());
        i++;
      }

      if (tableLines.length >= 2) {
        const headerRow = tableLines[0];
        const headers = headerRow
          .split("|")
          .slice(1, -1)
          .map((c) => c.trim());

        // Check if second row is separator |---|---|
        const isSeparator = /^\|?(\s*:?-+:?\s*\|)+$/.test(tableLines[1]);
        const dataRows = (isSeparator ? tableLines.slice(2) : tableLines.slice(1)).map((r) =>
          r
            .split("|")
            .slice(1, -1)
            .map((c) => c.trim())
        );

        blocks.push({
          type: "table",
          headers,
          rows: dataRows,
        });
        continue;
      }
    }

    // Ordered or Unordered List
    const isOrdered = /^\s*\d+\.\s+/.test(line);
    const isUnordered = /^\s*[-*+]\s+/.test(line);

    if (isOrdered || isUnordered) {
      const listItems: { text: string; indent: number; checked?: boolean }[] = [];
      const isCurrentOrdered = isOrdered;

      while (i < lines.length) {
        const currentLine = lines[i];
        const orderedMatch = currentLine.match(/^(\s*)(\d+)\.\s+(.+)$/);
        const unorderedMatch = currentLine.match(/^(\s*)([-*+])\s+(.+)$/);

        if (isCurrentOrdered && orderedMatch) {
          const indent = Math.floor(orderedMatch[1].length / 2);
          listItems.push({ text: orderedMatch[3].trim(), indent });
          i++;
        } else if (!isCurrentOrdered && unorderedMatch) {
          const indent = Math.floor(unorderedMatch[1].length / 2);
          let itemText = unorderedMatch[3].trim();
          let checked: boolean | undefined;

          // Checkbox support: - [ ] or - [x]
          if (itemText.startsWith("[ ] ")) {
            checked = false;
            itemText = itemText.slice(4);
          } else if (itemText.startsWith("[x] ") || itemText.startsWith("[X] ")) {
            checked = true;
            itemText = itemText.slice(4);
          }

          listItems.push({ text: itemText, indent, checked });
          i++;
        } else if (!currentLine.trim()) {
          // If empty line followed by list item of same type, might be loose list, else break
          if (i + 1 < lines.length && ((isCurrentOrdered && /^\s*\d+\.\s+/.test(lines[i + 1])) || (!isCurrentOrdered && /^\s*[-*+]\s+/.test(lines[i + 1])))) {
            i++;
          } else {
            break;
          }
        } else {
          break;
        }
      }

      blocks.push({
        type: "list",
        ordered: isCurrentOrdered,
        items: listItems,
      });
      continue;
    }

    // Paragraph (group consecutive non-empty lines)
    const pLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !lines[i].trim().startsWith("```") &&
      !lines[i].trim().startsWith("#") &&
      !lines[i].trim().startsWith(">") &&
      !/^\s*(\d+\.|[-*+])\s+/.test(lines[i]) &&
      !lines[i].trim().startsWith("|") &&
      !/^(\*\*\*|---|___)$/.test(lines[i].trim())
    ) {
      pLines.push(lines[i]);
      i++;
    }

    if (pLines.length > 0) {
      blocks.push({
        type: "paragraph",
        text: pLines.join("\n"),
      });
    }
  }

  return blocks;
}

export function MarkdownContent({ content, className = "", variant = "chat" }: MarkdownContentProps) {
  const blocks = useMemo(() => parseMarkdownBlocks(content || ""), [content]);

  const isChat = variant === "chat";

  return (
    <div
      className={`markdown-content w-full ${isChat ? "text-xs space-y-2 leading-relaxed" : "text-sm space-y-3.5 leading-relaxed"} ${className}`}
    >
      {blocks.map((block, bIdx) => {
        switch (block.type) {
          case "heading": {
            const hText = parseInline(block.text);
            if (block.level === 1) {
              return (
                <h1
                  key={bIdx}
                  className={`${isChat ? "text-sm mt-3 mb-1.5" : "text-xl mt-5 mb-2.5"} font-bold tracking-tight text-text-primary border-b border-border/40 pb-1`}
                >
                  {hText}
                </h1>
              );
            }
            if (block.level === 2) {
              return (
                <h2
                  key={bIdx}
                  className={`${isChat ? "text-xs mt-2.5 mb-1" : "text-base mt-4 mb-2"} font-bold text-text-primary`}
                >
                  {hText}
                </h2>
              );
            }
            if (block.level === 3) {
              return (
                <h3
                  key={bIdx}
                  className={`${isChat ? "text-2xs mt-2 mb-0.5" : "text-sm mt-3 mb-1.5"} font-semibold text-text-primary`}
                >
                  {hText}
                </h3>
              );
            }
            return (
              <h4
                key={bIdx}
                className={`${isChat ? "text-3xs" : "text-xs"} font-semibold text-text-secondary uppercase tracking-wider mt-1.5 mb-0.5`}
              >
                {hText}
              </h4>
            );
          }

          case "code":
            return <CodeBlock key={bIdx} code={block.code} language={block.language} />;

          case "blockquote":
            return (
              <blockquote
                key={bIdx}
                className="my-2 rounded-r-lg border-l-3 border-primary/50 bg-primary/5 px-3 py-2 text-text-secondary italic"
              >
                {block.lines.map((line, lIdx) => (
                  <p key={lIdx} className="leading-relaxed">
                    {parseInline(line)}
                  </p>
                ))}
              </blockquote>
            );

          case "callout":
            return (
              <div
                key={bIdx}
                className="my-2 flex items-start gap-2 rounded-lg border border-primary/30 bg-primary/5 p-2.5 text-2xs text-text-primary shadow-2xs"
              >
                <div className="size-1.5 mt-1.5 shrink-0 rounded-full bg-primary" />
                <div className="flex-1 font-medium leading-relaxed">{parseInline(block.text)}</div>
              </div>
            );

          case "hr":
            return <hr key={bIdx} className="my-3 border-border/70" />;

          case "list": {
            const ListTag = block.ordered ? "ol" : "ul";
            return (
              <ListTag
                key={bIdx}
                className={`my-1.5 ${block.ordered ? "list-decimal" : "list-disc"} list-outside pl-4 space-y-1`}
              >
                {block.items.map((item, iIdx) => {
                  const paddingLeftClass = item.indent > 0 ? `pl-${Math.min(item.indent * 3, 6)}` : "";

                  return (
                    <li key={iIdx} className={`${paddingLeftClass} leading-relaxed`}>
                      {item.checked !== undefined ? (
                        <div className="flex items-center gap-1.5">
                          <input
                            type="checkbox"
                            checked={item.checked}
                            readOnly
                            aria-label={item.text}
                            className="size-3.5 rounded border-border text-primary pointer-events-none"
                          />
                          <span className={item.checked ? "line-through text-text-muted" : "text-text-primary"}>
                            {parseInline(item.text)}
                          </span>
                        </div>
                      ) : (
                        <span className="text-text-primary">{parseInline(item.text)}</span>
                      )}
                    </li>
                  );
                })}
              </ListTag>
            );
          }

          case "table":
            return (
              <div key={bIdx} className="my-2.5 overflow-x-auto rounded-lg border border-border bg-surface">
                <table className="w-full border-collapse text-left text-2xs">
                  <thead className="bg-bg-app border-b border-border text-text-secondary font-semibold">
                    <tr>
                      {block.headers.map((h, hIdx) => (
                        <th key={hIdx} className="p-2 border-r border-border/60 last:border-r-0">
                          {parseInline(h)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60 text-text-primary">
                    {block.rows.map((row, rIdx) => (
                      <tr key={rIdx} className="hover:bg-surface-hover/50 transition-colors">
                        {row.map((cell, cIdx) => (
                          <td key={cIdx} className="p-2 border-r border-border/60 last:border-r-0">
                            {parseInline(cell)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );

          case "paragraph":
            return (
              <div key={bIdx} className="leading-relaxed text-text-primary">
                {parseInline(block.text)}
              </div>
            );

          default:
            return null;
        }
      })}
    </div>
  );
}
