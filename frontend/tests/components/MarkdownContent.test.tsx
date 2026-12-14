import { describe, expect, it } from "vitest";
import React from "react";
import { renderToString } from "react-dom/server";
import { MarkdownContent } from "@/components/ui/MarkdownContent";

describe("MarkdownContent Component", () => {
  it("renders plain paragraphs without crashing", () => {
    const html = renderToString(<MarkdownContent content="Hello world from Data Platform" />);
    expect(html).toContain("Hello world from Data Platform");
  });

  it("renders headings with appropriate tags", () => {
    const md = "# Heading 1\n## Heading 2\n### Heading 3";
    const html = renderToString(<MarkdownContent content={md} />);
    expect(html).toContain("<h1");
    expect(html).toContain("Heading 1");
    expect(html).toContain("<h2");
    expect(html).toContain("Heading 2");
    expect(html).toContain("<h3");
    expect(html).toContain("Heading 3");
  });

  it("renders bold, italic, and inline code", () => {
    const md = "This has **bold text**, *italic text*, and `inline_code()`.";
    const html = renderToString(<MarkdownContent content={md} />);
    expect(html).toContain("<strong");
    expect(html).toContain("bold text");
    expect(html).toContain("<em");
    expect(html).toContain("italic text");
    expect(html).toContain("<code");
    expect(html).toContain("inline_code()");
  });

  it("transforms UI element tags into pill badges", () => {
    const md = "Click on #btn-create-user and configure #select-base-role";
    const html = renderToString(<MarkdownContent content={md} />);
    expect(html).toContain("btn-create-user");
    expect(html).toContain("select-base-role");
    expect(html).toContain("Target UI element: #btn-create-user");
  });

  it("renders lists with ordered and unordered elements", () => {
    const md = "- Item A\n- Item B\n\n1. First\n2. Second";
    const html = renderToString(<MarkdownContent content={md} />);
    expect(html).toContain("<ul");
    expect(html).toContain("<li");
    expect(html).toContain("Item A");
    expect(html).toContain("<ol");
    expect(html).toContain("First");
  });

  it("renders fenced code blocks with language badge", () => {
    const md = "```sql\nSELECT * FROM mart.daily_kpis;\n```";
    const html = renderToString(<MarkdownContent content={md} />);
    expect(html).toContain("SQL");
    expect(html).toContain("SELECT * FROM mart.daily_kpis;");
  });
});
