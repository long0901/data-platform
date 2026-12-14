/**
 * ANSI Escape Code Parser & Log Line Tokenizer for Modern Light Console
 */

export interface AnsiToken {
  text: string;
  className?: string;
  bold?: boolean;
}

// Regex matching ANSI SGR escape sequences like \x1b[32m, \x1b[0m, \x1b[1;33m, \u001b[...
const ANSI_REGEX = /\x1b\[([0-9;]*)m/g;

/**
 * Strips all ANSI escape codes from a string
 */
export function stripAnsi(text: string): string {
  return text.replace(ANSI_REGEX, "");
}

/**
 * Maps ANSI color / style codes to Tailwind semantic utility classes
 */
function getClassesForCodes(codes: number[]): { className: string; bold: boolean } {
  let isBold = false;
  let colorClass = "";

  for (const code of codes) {
    if (code === 0) {
      isBold = false;
      colorClass = "";
    } else if (code === 1) {
      isBold = true;
    } else if (code === 2) {
      colorClass = "text-text-secondary";
    } else if (code === 31 || code === 91) {
      colorClass = "text-danger";
    } else if (code === 32 || code === 92) {
      colorClass = "text-success";
    } else if (code === 33 || code === 93) {
      colorClass = "text-warning";
    } else if (code === 34 || code === 94) {
      colorClass = "text-primary";
    } else if (code === 35 || code === 95) {
      colorClass = "text-purple-600";
    } else if (code === 36 || code === 96) {
      colorClass = "text-cyan-600";
    } else if (code === 37 || code === 97) {
      colorClass = "text-text-primary";
    } else if (code === 90) {
      colorClass = "text-text-secondary";
    }
  }

  const classes: string[] = [];
  if (colorClass) classes.push(colorClass);
  if (isBold) classes.push("font-semibold");

  return { className: classes.join(" "), bold: isBold };
}

/**
 * Parses a single log line into colored tokens based on ANSI escape codes and semantic keywords
 */
export function parseAnsiLine(line: string): AnsiToken[] {
  if (!line) return [{ text: "" }];

  const tokens: AnsiToken[] = [];
  let lastIndex = 0;
  let activeCodes: number[] = [];
  let match: RegExpExecArray | null;

  // Reset regex
  ANSI_REGEX.lastIndex = 0;

  while ((match = ANSI_REGEX.exec(line)) !== null) {
    const textSegment = line.slice(lastIndex, match.index);
    if (textSegment) {
      const { className, bold } = getClassesForCodes(activeCodes);
      tokens.push({
        text: textSegment,
        className: className || undefined,
        bold: bold || undefined,
      });
    }

    const codeStr = match[1] || "0";
    const parts = codeStr.split(";").map((p) => (p ? parseInt(p, 10) : 0));

    for (const code of parts) {
      if (code === 0) {
        activeCodes = [];
      } else {
        activeCodes.push(code);
      }
    }

    lastIndex = ANSI_REGEX.lastIndex;
  }

  // Trailing text segment
  const remaining = line.slice(lastIndex);
  if (remaining) {
    const { className, bold } = getClassesForCodes(activeCodes);
    tokens.push({
      text: remaining,
      className: className || undefined,
      bold: bold || undefined,
    });
  }

  // If no ANSI codes were present, apply smart semantic highlighting for Airflow/dbt logs
  if (tokens.length === 1 && !tokens[0].className) {
    const raw = tokens[0].text;
    if (raw.includes("::group::") || raw.includes("::endgroup::")) {
      return [{ text: raw, className: "text-text-disabled italic font-mono" }];
    }
    if (raw.includes("[warning]") || raw.toLowerCase().includes("warn")) {
      return [{ text: raw, className: "text-warning" }];
    }
    if (raw.includes("[error]") || raw.includes("ERROR:") || raw.includes("FAIL")) {
      return [{ text: raw, className: "text-danger font-medium" }];
    }
    if (raw.includes("OK created") || raw.includes("Completed successfully") || raw.includes("SUCCESS")) {
      return [{ text: raw, className: "text-success font-medium" }];
    }
  }

  return tokens;
}
