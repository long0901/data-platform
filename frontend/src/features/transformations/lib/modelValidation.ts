// Validation helpers for dbt Model Create/Edit form.
// Validates model name, SQL structure, output columns (best-effort static SQL parser),
// incremental unique_key, dbt generic data tests, PostgreSQL indexes, and RLS.

export interface IndexFormItem {
  columns: string;
  unique: boolean;
  type: "btree" | "hash" | "gin" | "gist" | "brin";
}

export interface TestRuleItem {
  column: string;
  notNull: boolean;
  unique: boolean;
  acceptedValues: string;
}

export interface ModelFormValidationInput {
  isEdit: boolean;
  name: string;
  layer: string;
  materialized: string;
  uniqueKey: string;
  incrementalStrategy: string;
  rls: boolean;
  sql: string;
  indexes: IndexFormItem[];
  testRules: TestRuleItem[];
  existingModelNames: string[];
}

export interface ModelFormValidationResult {
  nameError?: string;
  sqlError?: string;
  uniqueKeyError?: string;
  rlsError?: string;
  testRuleErrors: Record<number, string>;
  indexErrors: Record<number, string>;
  detectedColumns: Set<string> | null;
  hasErrors: boolean;
  firstError: string | null;
}

const MODEL_NAME_REGEX = /^[a-z_][a-z0-9_]{0,62}$/;
const IDENTIFIER_REGEX = /^[a-zA-Z_][a-zA-Z0-9_]{0,62}$/;
const VALID_LAYERS = new Set(["staging", "dwh", "mart"]);
const VALID_INDEX_TYPES = new Set(["btree", "hash", "gin", "gist", "brin"]);
const FORBIDDEN_SQL_PREFIX = /^\s*(drop|delete|truncate|alter|insert|update|create|grant|revoke)\b/i;

/**
 * Strips SQL comments (-- and /* ... *\/) while preserving single- and double-quoted literals.
 */
function stripSqlComments(sql: string): string {
  let out = "";
  let i = 0;
  let inSingle = false;
  let inDouble = false;

  while (i < sql.length) {
    const ch = sql[i];
    const next = sql[i + 1];

    if (inSingle) {
      out += ch;
      if (ch === "'" && next === "'") {
        out += next;
        i += 2;
        continue;
      }
      if (ch === "'") inSingle = false;
      i += 1;
      continue;
    }

    if (inDouble) {
      out += ch;
      if (ch === '"' && next === '"') {
        out += next;
        i += 2;
        continue;
      }
      if (ch === '"') inDouble = false;
      i += 1;
      continue;
    }

    if (ch === "'") {
      inSingle = true;
      out += ch;
      i += 1;
      continue;
    }
    if (ch === '"') {
      inDouble = true;
      out += ch;
      i += 1;
      continue;
    }

    // Line comment
    if (ch === "-" && next === "-") {
      while (i < sql.length && sql[i] !== "\n") i += 1;
      continue;
    }
    // Block comment
    if (ch === "/" && next === "*") {
      i += 2;
      while (i < sql.length && !(sql[i] === "*" && sql[i + 1] === "/")) i += 1;
      i += 2;
      out += " ";
      continue;
    }

    out += ch;
    i += 1;
  }

  return out;
}

/**
 * Checks balanced parentheses and Jinja delimiters outside quoted string literals.
 */
function checkBalancedDelimiters(sql: string): string | null {
  const cleaned = stripSqlComments(sql);
  let parenDepth = 0;
  let inSingle = false;
  let inDouble = false;

  for (let i = 0; i < cleaned.length; i += 1) {
    const ch = cleaned[i];
    const next = cleaned[i + 1];

    if (inSingle) {
      if (ch === "'" && next === "'") {
        i += 1;
        continue;
      }
      if (ch === "'") inSingle = false;
      continue;
    }
    if (inDouble) {
      if (ch === '"' && next === '"') {
        i += 1;
        continue;
      }
      if (ch === '"') inDouble = false;
      continue;
    }

    if (ch === "'") {
      inSingle = true;
      continue;
    }
    if (ch === '"') {
      inDouble = true;
      continue;
    }

    if (ch === "(") {
      parenDepth += 1;
    } else if (ch === ")") {
      parenDepth -= 1;
      if (parenDepth < 0) return "SQL has an unmatched closing parenthesis ')'.";
    }
  }

  if (inSingle) return "SQL has an unclosed single-quoted string literal.";
  if (inDouble) return "SQL has an unclosed double-quoted identifier.";
  if (parenDepth > 0) return `SQL has ${parenDepth} unclosed parenthesis '('.`;

  // Check Jinja {{ }} and {% %} balance
  const openExpr = (cleaned.match(/\{\{/g) ?? []).length;
  const closeExpr = (cleaned.match(/\}\}/g) ?? []).length;
  if (openExpr !== closeExpr) return "SQL has unclosed Jinja expression '{{ ... }}'.";

  const openStmt = (cleaned.match(/\{%/g) ?? []).length;
  const closeStmt = (cleaned.match(/%\}/g) ?? []).length;
  if (openStmt !== closeStmt) return "SQL has unclosed Jinja statement '{% ... %}'.";

  return null;
}

/**
 * Replaces Jinja expressions {{ ... }} with __jinja_expr__ and strips {% ... %} blocks
 * (only safe for structural parsing).
 */
function normalizeJinja(sql: string): string {
  return sql
    .replace(/\{#[\s\S]*?#\}/g, " ")
    .replace(/\{\{[\s\S]*?\}\}/g, "__jinja_expr__");
}

/**
 * Splits a SQL segment by top-level commas (outside parentheses and quotes).
 */
function splitTopLevelCommas(segment: string): string[] {
  const parts: string[] = [];
  let current = "";
  let depth = 0;
  let inSingle = false;
  let inDouble = false;

  for (let i = 0; i < segment.length; i += 1) {
    const ch = segment[i];
    const next = segment[i + 1];

    if (inSingle) {
      current += ch;
      if (ch === "'" && next === "'") {
        current += next;
        i += 1;
      } else if (ch === "'") {
        inSingle = false;
      }
      continue;
    }
    if (inDouble) {
      current += ch;
      if (ch === '"' && next === '"') {
        current += next;
        i += 1;
      } else if (ch === '"') {
        inDouble = false;
      }
      continue;
    }

    if (ch === "'") {
      inSingle = true;
      current += ch;
    } else if (ch === '"') {
      inDouble = true;
      current += ch;
    } else if (ch === "(") {
      depth += 1;
      current += ch;
    } else if (ch === ")") {
      depth -= 1;
      current += ch;
    } else if (ch === "," && depth === 0) {
      parts.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

/**
 * Finds the index of a top-level SQL keyword (outside parens and quotes).
 */
function findTopLevelKeyword(sql: string, keyword: string, startIndex = 0): number {
  const kwLower = keyword.toLowerCase();
  const len = kwLower.length;
  let depth = 0;
  let inSingle = false;
  let inDouble = false;

  for (let i = startIndex; i < sql.length; i += 1) {
    const ch = sql[i];
    const next = sql[i + 1];

    if (inSingle) {
      if (ch === "'" && next === "'") i += 1;
      else if (ch === "'") inSingle = false;
      continue;
    }
    if (inDouble) {
      if (ch === '"' && next === '"') i += 1;
      else if (ch === '"') inDouble = false;
      continue;
    }
    if (ch === "'") {
      inSingle = true;
      continue;
    }
    if (ch === '"') {
      inDouble = true;
      continue;
    }
    if (ch === "(") {
      depth += 1;
      continue;
    }
    if (ch === ")") {
      depth -= 1;
      continue;
    }

    if (depth === 0) {
      const slice = sql.slice(i, i + len).toLowerCase();
      if (slice === kwLower) {
        const prev = i > 0 ? sql[i - 1] : " ";
        const after = i + len < sql.length ? sql[i + len] : " ";
        if (!/[a-zA-Z0-9_$]/.test(prev) && !/[a-zA-Z0-9_$]/.test(after)) {
          return i;
        }
      }
    }
  }
  return -1;
}

/**
 * Parses leading WITH CTEs into a map of lowercase CTE name -> body SQL,
 * and returns the remaining main query starting at the final top-level SELECT.
 */
function parseCtesAndMainQuery(sql: string): { ctes: Map<string, string>; mainQuery: string } {
  const ctes = new Map<string, string>();
  const trimmed = sql.trim();
  const withMatch = /^with\s+(?:recursive\s+)?/i.exec(trimmed);
  if (!withMatch) {
    return { ctes, mainQuery: trimmed };
  }

  let i = withMatch[0].length;
  while (i < trimmed.length) {
    // Skip whitespace
    while (i < trimmed.length && /\s/.test(trimmed[i])) i += 1;

    // Parse CTE name
    const nameMatch = /^"?([a-zA-Z_][a-zA-Z0-9_]*)"?\s*(?:\([^)]*\))?\s+as\s*(?:(?:not\s+)?materialized\s+)?\(/i.exec(
      trimmed.slice(i),
    );
    if (!nameMatch) break;

    const cteName = nameMatch[1].toLowerCase();
    i += nameMatch[0].length; // right after '('

    // Find matching ')'
    const bodyStart = i;
    let depth = 1;
    let inSingle = false;
    let inDouble = false;
    while (i < trimmed.length && depth > 0) {
      const ch = trimmed[i];
      const next = trimmed[i + 1];
      if (inSingle) {
        if (ch === "'" && next === "'") i += 2;
        else {
          if (ch === "'") inSingle = false;
          i += 1;
        }
        continue;
      }
      if (inDouble) {
        if (ch === '"' && next === '"') i += 2;
        else {
          if (ch === '"') inDouble = false;
          i += 1;
        }
        continue;
      }
      if (ch === "'") inSingle = true;
      else if (ch === '"') inDouble = true;
      else if (ch === "(") depth += 1;
      else if (ch === ")") depth -= 1;
      i += 1;
    }

    const body = trimmed.slice(bodyStart, i - 1).trim();
    ctes.set(cteName, body);

    while (i < trimmed.length && /\s/.test(trimmed[i])) i += 1;
    if (trimmed[i] === ",") {
      i += 1;
      continue;
    }
    break;
  }

  return { ctes, mainQuery: trimmed.slice(i).trim() };
}

/**
 * Extracts the output column alias from a single SELECT projection expression.
 * Returns null if the column name cannot be statically determined (e.g. `*` or bare macro).
 */
function extractColumnAlias(expr: string): string | null {
  const cleaned = expr.trim();
  if (!cleaned || cleaned === "*" || /\.\*$/.test(cleaned)) {
    return null;
  }
  if (/^__jinja_expr__$/.test(cleaned)) {
    return null;
  }

  // Find top-level AS <alias>
  let depth = 0;
  let inSingle = false;
  let inDouble = false;
  let lastAsIndex = -1;

  for (let i = 0; i < cleaned.length; i += 1) {
    const ch = cleaned[i];
    const next = cleaned[i + 1];
    if (inSingle) {
      if (ch === "'" && next === "'") i += 1;
      else if (ch === "'") inSingle = false;
      continue;
    }
    if (inDouble) {
      if (ch === '"' && next === '"') i += 1;
      else if (ch === '"') inDouble = false;
      continue;
    }
    if (ch === "'") {
      inSingle = true;
      continue;
    }
    if (ch === '"') {
      inDouble = true;
      continue;
    }
    if (ch === "(") depth += 1;
    else if (ch === ")") depth -= 1;
    else if (depth === 0) {
      const slice = cleaned.slice(i, i + 2).toLowerCase();
      if (slice === "as") {
        const prev = i > 0 ? cleaned[i - 1] : " ";
        const after = i + 2 < cleaned.length ? cleaned[i + 2] : " ";
        if (!/[a-zA-Z0-9_$]/.test(prev) && !/[a-zA-Z0-9_$]/.test(after)) {
          lastAsIndex = i;
        }
      }
    }
  }

  if (lastAsIndex !== -1) {
    const aliasPart = cleaned.slice(lastAsIndex + 2).trim();
    const aliasMatch = /^"?([a-zA-Z_][a-zA-Z0-9_]*)"?$/.exec(aliasPart);
    return aliasMatch ? aliasMatch[1].toLowerCase() : null;
  }

  // Check simple column reference: col or alias.col (with optional double quotes)
  const simpleRef = /^(?:"?[a-zA-Z_][a-zA-Z0-9_]*"?\.)?"?([a-zA-Z_][a-zA-Z0-9_]*)"?$/.exec(cleaned);
  if (simpleRef) {
    return simpleRef[1].toLowerCase();
  }

  // Check implicit alias at the end (e.g. `trim(sku) sku` or `case ... end status`)
  const implicitAlias = /[\s)]"?([a-zA-Z_][a-zA-Z0-9_]*)"?$/.exec(cleaned);
  if (implicitAlias) {
    const candidate = implicitAlias[1].toLowerCase();
    const reservedEndings = new Set(["end", "null", "true", "false", "desc", "asc"]);
    if (!reservedEndings.has(candidate)) {
      return candidate;
    }
  }

  return null;
}

/**
 * Best-effort static extraction of SQL output column names (lowercase).
 * Returns `null` when columns cannot be statically determined (e.g. `SELECT * FROM {{ ref(...) }}`),
 * so callers can safely skip "column not found" checks without false positives.
 */
export function extractSqlOutputColumns(sql: string): Set<string> | null {
  const withoutComments = stripSqlComments(sql);
  // Strip leading Jinja config/set statements
  const strippedLeading = withoutComments
    .replace(/^\s*(?:\{\{[\s\S]*?\}\}|\{%[\s\S]*?%\}\s*)+/g, "")
    .trim();

  const normalized = normalizeJinja(strippedLeading);
  const { ctes, mainQuery } = parseCtesAndMainQuery(normalized);

  return extractFromSelectQuery(mainQuery, ctes, 0);
}

function extractFromSelectQuery(
  query: string,
  ctes: Map<string, string>,
  recursionDepth: number,
): Set<string> | null {
  if (recursionDepth > 8) return null;

  const trimmed = query.trim();
  const selectMatch = /^select\b/i.exec(trimmed);
  if (!selectMatch) return null;

  // Strip SELECT [DISTINCT [ON (...)] | ALL]
  let projStart = selectMatch[0].length;
  const afterSelect = trimmed.slice(projStart);
  const distinctOn = /^\s+distinct\s+on\s*\(/i.exec(afterSelect);
  if (distinctOn) {
    let idx = projStart + distinctOn[0].length;
    let depth = 1;
    while (idx < trimmed.length && depth > 0) {
      if (trimmed[idx] === "(") depth += 1;
      else if (trimmed[idx] === ")") depth -= 1;
      idx += 1;
    }
    projStart = idx;
  } else {
    const distinctOrAll = /^\s+(?:distinct|all)\b/i.exec(afterSelect);
    if (distinctOrAll) {
      projStart += distinctOrAll[0].length;
    }
  }

  const fromIndex = findTopLevelKeyword(trimmed, "from", projStart);
  const unionIndex = findTopLevelKeyword(trimmed, "union", projStart);
  let projEnd = trimmed.length;
  if (fromIndex !== -1 && (unionIndex === -1 || fromIndex < unionIndex)) {
    projEnd = fromIndex;
  } else if (unionIndex !== -1) {
    projEnd = unionIndex;
  }

  const projectionSql = trimmed.slice(projStart, projEnd).trim();
  if (!projectionSql) return null;

  // If projection contains Jinja control flow {% ... %}, bail out to avoid false positives
  if (/\{%/.test(projectionSql)) return null;

  const items = splitTopLevelCommas(projectionSql);
  if (items.length === 0) return null;

  // Handle `SELECT * FROM <cte_name>` (no JOIN)
  if (items.length === 1 && items[0] === "*" && fromIndex !== -1) {
    const afterFrom = trimmed.slice(fromIndex + 4).trim();
    const simpleFrom = /^"?([a-zA-Z_][a-zA-Z0-9_]*)"?(?:\s+(?:as\s+)?[a-zA-Z_][a-zA-Z0-9_]*)?(?:\s+(?:where|order|limit|offset|fetch|group|having)\b|;|\s*$)/i.exec(
      afterFrom,
    );
    if (simpleFrom) {
      const targetCte = simpleFrom[1].toLowerCase();
      const cteBody = ctes.get(targetCte);
      if (cteBody) {
        return extractFromSelectQuery(cteBody, ctes, recursionDepth + 1);
      }
    }
    return null;
  }

  const cols = new Set<string>();
  for (const item of items) {
    const alias = extractColumnAlias(item);
    if (!alias) {
      // Unresolved `*`, `alias.*`, or bare macro — cannot reliably know all output columns
      return null;
    }
    cols.add(alias);
  }

  return cols.size > 0 ? cols : null;
}

/**
 * Validates all fields of the Create / Edit dbt Model form.
 */
export function validateModelForm(input: ModelFormValidationInput): ModelFormValidationResult {
  const {
    isEdit,
    name,
    layer,
    materialized,
    uniqueKey,
    incrementalStrategy,
    rls,
    sql,
    indexes,
    testRules,
    existingModelNames,
  } = input;

  let nameError: string | undefined;
  let sqlError: string | undefined;
  let uniqueKeyError: string | undefined;
  let rlsError: string | undefined;
  const testRuleErrors: Record<number, string> = {};
  const indexErrors: Record<number, string> = {};

  // 1. Model Name
  const trimmedName = name.trim();
  if (!trimmedName) {
    nameError = "Model name is required.";
  } else if (!isEdit && !MODEL_NAME_REGEX.test(trimmedName)) {
    nameError = "Must be lowercase snake_case (a-z, 0-9, _), starting with a letter or '_', max 63 chars.";
  } else if (
    !isEdit &&
    existingModelNames.some((existing) => existing.toLowerCase() === trimmedName.toLowerCase())
  ) {
    nameError = `Model '${trimmedName}' already exists in workspace. Please choose another name.`;
  }

  // 2. Layer
  if (!VALID_LAYERS.has(layer)) {
    nameError = nameError ?? `Invalid layer '${layer}'.`;
  }

  // 3. SQL
  const trimmedSql = sql.trim();
  if (!trimmedSql) {
    sqlError = "SQL query is required.";
  } else {
    const withoutComments = stripSqlComments(trimmedSql)
      .replace(/^\s*(?:\{\{[\s\S]*?\}\}|\{%[\s\S]*?%\}\s*)+/g, "")
      .trim();

    if (!withoutComments) {
      sqlError = "SQL query cannot contain only comments or config blocks.";
    } else if (FORBIDDEN_SQL_PREFIX.test(withoutComments)) {
      sqlError = "dbt model SQL must be a SELECT or WITH query (DDL/DML statements are not allowed).";
    } else if (!/^(select|with)\b/i.test(withoutComments)) {
      sqlError = "dbt model SQL must start with SELECT or WITH.";
    } else {
      const balanceErr = checkBalancedDelimiters(trimmedSql);
      if (balanceErr) {
        sqlError = balanceErr;
      }
    }
  }

  const detectedColumns = !sqlError ? extractSqlOutputColumns(trimmedSql) : null;

  // 4. Incremental Unique Key
  const isIncremental = materialized === "incremental";
  if (isIncremental) {
    const rawUk = uniqueKey.trim();
    const requiresUk = incrementalStrategy === "merge" || incrementalStrategy === "delete+insert";
    if (!rawUk) {
      if (requiresUk) {
        uniqueKeyError = `Unique Key is required when incremental strategy is '${incrementalStrategy}'.`;
      }
    } else {
      const ukParts = rawUk.split(",").map((c) => c.trim());
      if (ukParts.some((c) => !c)) {
        uniqueKeyError = "Unique Key contains an empty column name (check trailing/double commas).";
      } else {
        const seenUk = new Set<string>();
        for (const col of ukParts) {
          if (!IDENTIFIER_REGEX.test(col)) {
            uniqueKeyError = `Invalid column name '${col}' (use letters, digits, and '_' only).`;
            break;
          }
          const lower = col.toLowerCase();
          if (seenUk.has(lower)) {
            uniqueKeyError = `Duplicate column '${col}' in Unique Key.`;
            break;
          }
          seenUk.add(lower);
          if (detectedColumns && !detectedColumns.has(lower)) {
            uniqueKeyError = `Column '${col}' does not exist in SQL output.`;
            break;
          }
        }
      }
    }
  }

  // 5. dbt Generic Data Tests
  const seenTestCols = new Set<string>();
  testRules.forEach((rule, i) => {
    const col = rule.column.trim();
    const hasRule =
      rule.notNull ||
      rule.unique ||
      rule.acceptedValues
        .split(",")
        .map((v) => v.trim())
        .filter(Boolean).length > 0;

    if (!col) {
      testRuleErrors[i] = "Column name is required (or remove this empty test rule).";
      return;
    }
    if (!IDENTIFIER_REGEX.test(col)) {
      testRuleErrors[i] = `Invalid column name '${col}' (use letters, digits, and '_' only).`;
      return;
    }
    const lower = col.toLowerCase();
    if (seenTestCols.has(lower)) {
      testRuleErrors[i] = `Duplicate test rule for column '${col}'. Combine rules on one row.`;
      return;
    }
    seenTestCols.add(lower);

    if (!hasRule) {
      testRuleErrors[i] = `Select at least one test (Not Null, Unique, or accepted_values) for '${col}'.`;
      return;
    }
    if (detectedColumns && !detectedColumns.has(lower)) {
      testRuleErrors[i] = `Column '${col}' not found in SQL output.`;
    }
  });

  // 6. PostgreSQL Indexes (only active when table or incremental)
  const isTableOrIncremental =
    layer === "dwh" || layer === "mart" || materialized === "table" || materialized === "incremental";
  if (isTableOrIncremental) {
    const seenIndexDefs = new Set<string>();
    indexes.forEach((idx, i) => {
      const rawCols = idx.columns.trim();
      if (!rawCols) {
        indexErrors[i] = "Index column(s) required (or remove this empty index row).";
        return;
      }
      if (!VALID_INDEX_TYPES.has(idx.type)) {
        indexErrors[i] = `Invalid index type '${idx.type}'.`;
        return;
      }

      const cols = rawCols.split(",").map((c) => c.trim());
      if (cols.some((c) => !c)) {
        indexErrors[i] = "Empty column name detected (remove extra commas).";
        return;
      }

      const seenInRow = new Set<string>();
      for (const col of cols) {
        if (!IDENTIFIER_REGEX.test(col)) {
          indexErrors[i] = `Invalid column name '${col}' (use letters, digits, and '_' only).`;
          return;
        }
        const lower = col.toLowerCase();
        if (seenInRow.has(lower)) {
          indexErrors[i] = `Duplicate column '${col}' in the same index.`;
          return;
        }
        seenInRow.add(lower);
        if (detectedColumns && !detectedColumns.has(lower)) {
          indexErrors[i] = `Column '${col}' not found in SQL output.`;
          return;
        }
      }

      if (idx.type === "hash" && cols.length > 1) {
        indexErrors[i] = "PostgreSQL 'hash' index only supports a single column (use 'btree' for composite indexes).";
        return;
      }
      if (idx.unique && idx.type !== "btree") {
        indexErrors[i] = `PostgreSQL UNIQUE index is only supported for 'btree' (not '${idx.type}').`;
        return;
      }

      const signature = `${idx.type}:${idx.unique ? "u" : "n"}:${cols.map((c) => c.toLowerCase()).join(",")}`;
      if (seenIndexDefs.has(signature)) {
        indexErrors[i] = "Duplicate index definition.";
        return;
      }
      seenIndexDefs.add(signature);
    });
  }

  // 7. Row-Level Security
  if (isTableOrIncremental && rls && layer !== "staging") {
    if (detectedColumns && !detectedColumns.has("entity_code")) {
      rlsError = "RLS requires the SQL query to output an 'entity_code' column.";
    }
  }

  const firstError =
    nameError ??
    uniqueKeyError ??
    Object.values(testRuleErrors)[0] ??
    Object.values(indexErrors)[0] ??
    rlsError ??
    sqlError ??
    null;

  return {
    nameError,
    sqlError,
    uniqueKeyError,
    rlsError,
    testRuleErrors,
    indexErrors,
    detectedColumns,
    hasErrors: firstError !== null,
    firstError,
  };
}
