import { describe, expect, it } from "vitest";
import {
  extractSqlOutputColumns,
  validateModelForm,
  type ModelFormValidationInput,
} from "@/features/transformations/lib/modelValidation";

function makeInput(overrides: Partial<ModelFormValidationInput> = {}): ModelFormValidationInput {
  return {
    isEdit: false,
    name: "dim_sellout_product",
    layer: "dwh",
    materialized: "",
    uniqueKey: "",
    incrementalStrategy: "merge",
    rls: false,
    sql: "select sku, product_name, category from {{ ref('stg_dim_product') }}",
    indexes: [],
    testRules: [],
    existingModelNames: ["stg_dim_product"],
    ...overrides,
  };
}

describe("extractSqlOutputColumns", () => {
  it("extracts explicit columns and aliases from simple SELECT", () => {
    const cols = extractSqlOutputColumns(`
      -- comment
      select
        p.sku,
        trim(p.product_name) as product_name,
        {{ mask_hash('customer_id') }} as customer_hash,
        "Category"
      from {{ ref('stg_dim_product') }} p
    `);
    expect(cols).not.toBeNull();
    expect(Array.from(cols ?? [])).toEqual(["sku", "product_name", "customer_hash", "category"]);
  });

  it("traces SELECT * FROM <cte> back into the CTE projection", () => {
    const cols = extractSqlOutputColumns(`
      with base as (
        select sku, product_name from {{ ref('stg_dim_product') }}
      ),
      enriched as (
        select
          b.sku,
          upper(b.product_name) as product_name_en,
          case when b.sku is not null then 1 else 0 end as is_valid
        from base b
      )
      select * from enriched
    `);
    expect(cols).not.toBeNull();
    expect(cols?.has("sku")).toBe(true);
    expect(cols?.has("product_name_en")).toBe(true);
    expect(cols?.has("is_valid")).toBe(true);
    expect(cols?.has("sk")).toBe(false);
  });

  it("returns null for SELECT * FROM external source/ref to avoid false positives", () => {
    const cols = extractSqlOutputColumns("select * from {{ source('raw', 'dim_calendar') }}");
    expect(cols).toBeNull();
  });
});

describe("validateModelForm", () => {
  it("accepts a fully valid model configuration", () => {
    const res = validateModelForm(
      makeInput({
        indexes: [{ columns: "sku", type: "btree", unique: true }],
        testRules: [{ column: "sku", notNull: true, unique: true, acceptedValues: "" }],
      }),
    );
    expect(res.hasErrors).toBe(false);
  });

  it("rejects non-existent column in PostgreSQL Indexes (e.g. 'sk' instead of 'sku')", () => {
    const res = validateModelForm(
      makeInput({
        indexes: [{ columns: "sk", type: "btree", unique: false }],
      }),
    );
    expect(res.hasErrors).toBe(true);
    expect(res.indexErrors[0]).toContain("Column 'sk' not found in SQL output");
  });

  it("rejects invalid syntax, empty rows, composite hash, and non-btree unique indexes", () => {
    const res = validateModelForm(
      makeInput({
        indexes: [
          { columns: "", type: "btree", unique: false },
          { columns: "sku!@#", type: "btree", unique: false },
          { columns: "sku, category", type: "hash", unique: false },
          { columns: "sku", type: "brin", unique: true },
          { columns: "sku, sku", type: "btree", unique: false },
        ],
      }),
    );
    expect(res.hasErrors).toBe(true);
    expect(res.indexErrors[0]).toContain("required");
    expect(res.indexErrors[1]).toContain("Invalid column name");
    expect(res.indexErrors[2]).toContain("hash");
    expect(res.indexErrors[3]).toContain("UNIQUE");
    expect(res.indexErrors[4]).toContain("Duplicate column");
  });

  it("rejects invalid model names and duplicate model names", () => {
    const invalidName = validateModelForm(makeInput({ name: "Dim-Product!" }));
    expect(invalidName.nameError).toContain("lowercase snake_case");

    const duplicate = validateModelForm(makeInput({ name: "stg_dim_product" }));
    expect(duplicate.nameError).toContain("already exists");
  });

  it("rejects non-SELECT SQL and unbalanced parentheses", () => {
    const dropSql = validateModelForm(makeInput({ sql: "DROP TABLE raw.dim_product" }));
    expect(dropSql.sqlError).toContain("SELECT or WITH");

    const unbalanced = validateModelForm(
      makeInput({ sql: "select coalesce(sku, 'x' from {{ ref('stg_dim_product') }}" }),
    );
    expect(unbalanced.sqlError).toContain("unclosed parenthesis");
  });

  it("validates dbt Generic Data Tests rows thoroughly", () => {
    const res = validateModelForm(
      makeInput({
        testRules: [
          { column: "", notNull: true, unique: false, acceptedValues: "" },
          { column: "nonexistent_col", notNull: true, unique: false, acceptedValues: "" },
          { column: "sku", notNull: false, unique: false, acceptedValues: "" },
          { column: "sku", notNull: true, unique: false, acceptedValues: "" },
        ],
      }),
    );
    expect(res.testRuleErrors[0]).toContain("required");
    expect(res.testRuleErrors[1]).toContain("not found");
    expect(res.testRuleErrors[2]).toContain("Select at least one test");
    expect(res.testRuleErrors[3]).toContain("Duplicate test rule");
  });

  it("validates incremental unique_key and RLS entity_code requirement", () => {
    const res = validateModelForm(
      makeInput({
        materialized: "incremental",
        incrementalStrategy: "merge",
        uniqueKey: "bad_col",
        rls: true,
      }),
    );
    expect(res.uniqueKeyError).toContain("bad_col");
    expect(res.rlsError).toContain("entity_code");
  });
});
