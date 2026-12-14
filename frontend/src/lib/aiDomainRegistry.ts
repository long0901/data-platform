/**
 * Static Frontend Domain Adapter Registry for Data Platform AI Copilot.
 *
 * Defines domain-level capabilities, routes, starter prompts, and slash commands.
 * Replaces hardcoded switch-cases and domain guesses in GlobalAssistantDrawer.
 */

export type AssistantDomain =
  | "workspace"
  | "access"
  | "postgres"
  | "pipelines"
  | "ingestion"
  | "dbt"
  | "vectors";

export interface SlashCommandDef {
  command: string;
  description: string;
  example: string;
}

export interface AssistantDomainAdapter {
  domain: AssistantDomain;
  name: string;
  routes: string[];
  starterPrompts: string[];
  slashCommands: SlashCommandDef[];
}

export const DOMAIN_ADAPTERS: Record<AssistantDomain, AssistantDomainAdapter> = {
  access: {
    domain: "access",
    name: "PostgreSQL Access Studio",
    routes: ["/postgres/access", "/access"],
    starterPrompts: [
      "Explain inherited base roles in PostgreSQL 18",
      "How to provision a secure bi_user account",
      "How to configure Row-Level Security (RLS) for entities",
      "Check active database connections and terminate idle sessions",
      "List all database roles and system users",
      "Inspect permissions matrix for bi_user and dbt_user",
    ],
    slashCommands: [
      {
        command: "/list",
        description: "List all database roles and user accounts",
        example: "/list",
      },
      {
        command: "/create",
        description: "Open user creation form with specified username and base role",
        example: "/create hoang_nam bi_user",
      },
      {
        command: "/grant",
        description: "Pre-fill RLS entity access grant form for a user",
        example: "/grant hoang_nam CORP_HQ viewer",
      },
      {
        command: "/info",
        description: "Inspect role permissions and spotlight on system matrix",
        example: "/info bi_user",
      },
      {
        command: "/sessions",
        description: "Open active PostgreSQL connection and leak monitor",
        example: "/sessions",
      },
      {
        command: "/new",
        description: "Clear current chat session and start fresh",
        example: "/new",
      },
    ],
  },

  postgres: {
    domain: "postgres",
    name: "PostgreSQL Database Explorer",
    routes: ["/postgres"],
    starterPrompts: [
      "Inspect database schemas and storage distribution",
      "Check dead tuple ratio and recommend table VACUUM",
      "Explain layer topology across raw, staging, dwh, and mart",
      "Inspect table DDL and active constraints",
      "List all user tables across schemas",
    ],
    slashCommands: [
      {
        command: "/list",
        description: "List tables and views in schema (e.g., /list raw)",
        example: "/list raw",
      },
      {
        command: "/info",
        description: "Inspect table columns, size, and constraints",
        example: "/info raw.customers",
      },
      {
        command: "/bloat",
        description: "Audit table bloat and scan dead tuples ratio",
        example: "/bloat",
      },
      {
        command: "/vacuum",
        description: "Recommend safe VACUUM ANALYZE strategy for table",
        example: "/vacuum raw.customers",
      },
      {
        command: "/create",
        description: "Scaffold new table in specified schema",
        example: "/create raw new_table",
      },
      {
        command: "/new",
        description: "Clear current chat session and start fresh",
        example: "/new",
      },
    ],
  },

  workspace: {
    domain: "workspace",
    name: "Declarative Modeling Studio",
    routes: ["/workspace"],
    starterPrompts: [
      "Review dirty files and suggest Plan/Apply changes",
      "Explain schema contract between raw and staging layers",
      "How to add composite primary key in dlt source",
      "Check dbt model dependencies for fct_orders",
      "Validate pipeline DAG schedule and catchup policy",
    ],
    slashCommands: [
      {
        command: "/create",
        description: "Scaffold a new pipeline DAG, dbt model, or dlt source file",
        example: "/create model staging stg_leads",
      },
      {
        command: "/list",
        description: "List all registered sources, models, and pipelines in bundle",
        example: "/list",
      },
      {
        command: "/info",
        description: "Spotlight and open a specific file in Monaco Editor",
        example: "/info pipelines/pos_sync.yaml",
      },
      {
        command: "/plan",
        description: "Review pending zipper diff and explain structural changes",
        example: "/plan",
      },
      {
        command: "/new",
        description: "Clear current chat session and start fresh",
        example: "/new",
      },
    ],
  },

  pipelines: {
    domain: "pipelines",
    name: "Airflow Pipeline Orchestrator",
    routes: ["/pipelines"],
    starterPrompts: [
      "Check failed Airflow task logs for pipeline",
      "How to re-trigger a failed DAG run safely",
      "Explain batch pipeline chain: dlt >> dbt_build >> refresh_notify",
      "Why is catchup: false mandatory on LocalExecutor?",
      "Scaffold a new hourly pipeline DAG",
    ],
    slashCommands: [
      {
        command: "/list",
        description: "List all active pipeline DAGs managed by Airflow 3",
        example: "/list",
      },
      {
        command: "/info",
        description: "Spotlight and inspect a specific pipeline DAG spec",
        example: "/info pos_sync",
      },
      {
        command: "/trigger",
        description: "Review and trigger a pipeline DAG execution (MUTATE risk)",
        example: "/trigger pos_sync",
      },
      {
        command: "/diagnose",
        description: "Diagnose task failures and inspect logs for a DAG",
        example: "/diagnose pos_sync",
      },
      {
        command: "/create",
        description: "Scaffold a new pipeline DAG with schedule and catchup: false",
        example: "/create hourly_sync @hourly",
      },
      {
        command: "/new",
        description: "Clear current chat session and start fresh",
        example: "/new",
      },
    ],
  },

  ingestion: {
    domain: "ingestion",
    name: "dlt Data Ingestion",
    routes: ["/dlt", "/dlt/files", "/ingestion", "/sources"],
    starterPrompts: [
      "List all active database ingestion sources",
      "How to configure composite primary key and incremental cursor",
      "Run smoke test (100 rows into raw_smoke) for source",
      "Explain difference between raw and raw_smoke schema",
      "Choose write disposition: append, replace, or merge",
    ],
    slashCommands: [
      {
        command: "/list",
        description: "List all active database and landing file sources",
        example: "/list",
      },
      {
        command: "/info",
        description: "Inspect source connection, schema, primary key and lineage",
        example: "/info pos_mysql",
      },
      {
        command: "/test",
        description: "Prepare smoke test run (100 rows into raw_smoke)",
        example: "/test pos_mysql",
      },
      {
        command: "/create",
        description: "Open form to provision a new database source",
        example: "/create source postgres",
      },
      {
        command: "/new",
        description: "Clear chat session",
        example: "/new",
      },
    ],
  },

  dbt: {
    domain: "dbt",
    name: "dbt Transformation Studio",
    routes: ["/dbt", "/models"],
    starterPrompts: [
      "List all dbt transformation models by layer",
      "Explain strict 4-layer architecture (raw -> staging -> dwh -> mart)",
      "How to configure incremental merge strategy and unique_key",
      "Run safe model preview (5 rows) with dbt show",
      "Why is 'dbt --empty' strictly banned on table models?",
      "Recommend PostgreSQL indexes for fact table queries",
    ],
    slashCommands: [
      {
        command: "/list",
        description: "List all dbt models organized by architectural layer",
        example: "/list",
      },
      {
        command: "/info",
        description: "Inspect model layer, materialization, unique key, and spec",
        example: "/info fct_orders",
      },
      {
        command: "/preview",
        description: "Trigger safe model preview (5 rows) via dbt show",
        example: "/preview stg_orders",
      },
      {
        command: "/create",
        description: "Pre-fill model creation form (staging, dwh, mart)",
        example: "/create mart_sales mart",
      },
      {
        command: "/new",
        description: "Clear chat session",
        example: "/new",
      },
    ],
  },

  vectors: {
    domain: "vectors",
    name: "pgvector Knowledge Embeddings",
    routes: ["/vectors"],
    starterPrompts: [
      "Verify HNSW index acceleration on vector embeddings column",
      "Benchmark cosine similarity search performance and latency",
      "How to configure embedding dimensions for product catalog",
      "Explain distance metrics: cosine vs l2 vs inner product",
      "Generate embeddings for product descriptions",
    ],
    slashCommands: [
      {
        command: "/list",
        description: "List all vector profiles and indexed relation targets",
        example: "/list",
      },
      {
        command: "/info",
        description: "Inspect profile configuration, dimensions, model, and distance metric",
        example: "/info dwh.product_embeddings",
      },
      {
        command: "/search",
        description: "Execute semantic similarity search sample on vector playground",
        example: "/search dwh.product_embeddings premium coffee beans",
      },
      {
        command: "/hnsw",
        description: "Audit HNSW index acceleration vs sequential scan status",
        example: "/hnsw dwh.product_embeddings",
      },
      {
        command: "/create",
        description: "Open profile wizard to enable vector search on a relation",
        example: "/create profile dwh.products",
      },
      {
        command: "/new",
        description: "Clear chat session",
        example: "/new",
      },
    ],
  },
};

export function getDomainAdapterForRoute(pathname: string): AssistantDomainAdapter {
  const cleanPath = (pathname || "").toLowerCase().trim();

  let bestMatch: AssistantDomainAdapter | null = null;
  let longestMatchLength = -1;

  for (const adapter of Object.values(DOMAIN_ADAPTERS)) {
    for (const r of adapter.routes) {
      if (cleanPath === r || cleanPath.startsWith(`${r}/`)) {
        if (r.length > longestMatchLength) {
          longestMatchLength = r.length;
          bestMatch = adapter;
        }
      }
    }
  }

  return bestMatch || DOMAIN_ADAPTERS.workspace;
}

export function getAllDomainAdapters(): AssistantDomainAdapter[] {
  return Object.values(DOMAIN_ADAPTERS);
}
