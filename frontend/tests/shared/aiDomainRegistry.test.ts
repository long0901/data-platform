import { describe, it, expect } from "vitest";
import {
  getDomainAdapterForRoute,
  getAllDomainAdapters,
  DOMAIN_ADAPTERS,
} from "../../src/lib/aiDomainRegistry";

describe("Frontend AI Domain Registry", () => {
  it("resolves domain adapter correctly from route path", () => {
    expect(getDomainAdapterForRoute("/postgres/access").domain).toBe("access");
    expect(getDomainAdapterForRoute("/postgres/access/subpath").domain).toBe("access");
    expect(getDomainAdapterForRoute("/workspace").domain).toBe("workspace");
    expect(getDomainAdapterForRoute("/pipelines").domain).toBe("pipelines");
    expect(getDomainAdapterForRoute("/ingestion").domain).toBe("ingestion");
    expect(getDomainAdapterForRoute("/unknown/route").domain).toBe("workspace"); // default fallback
  });

  it("provides starter prompts and slash commands for access domain", () => {
    const accessAdapter = DOMAIN_ADAPTERS.access;
    expect(accessAdapter.starterPrompts.length).toBeGreaterThan(3);
    const commandNames = accessAdapter.slashCommands.map((c) => c.command);
    expect(commandNames).toContain("/list");
    expect(commandNames).toContain("/create");
    expect(commandNames).toContain("/grant");
    expect(commandNames).toContain("/info");
    expect(commandNames).toContain("/sessions");
  });

  it("provides starter prompts and slash commands for workspace domain", () => {
    const wsAdapter = DOMAIN_ADAPTERS.workspace;
    expect(wsAdapter.starterPrompts.length).toBeGreaterThan(3);
    const commandNames = wsAdapter.slashCommands.map((c) => c.command);
    expect(commandNames).toContain("/create");
    expect(commandNames).toContain("/list");
    expect(commandNames).toContain("/info");
    expect(commandNames).toContain("/plan");
  });

  it("resolves dlt studio routes and provides database source commands", () => {
    expect(getDomainAdapterForRoute("/dlt").domain).toBe("ingestion");
    expect(getDomainAdapterForRoute("/dlt/pos_mysql").domain).toBe("ingestion");
    expect(getDomainAdapterForRoute("/dlt/files").domain).toBe("ingestion");

    const ingestionAdapter = DOMAIN_ADAPTERS.ingestion;
    const commandNames = ingestionAdapter.slashCommands.map((c) => c.command);
    expect(commandNames).toContain("/list");
    expect(commandNames).toContain("/info");
    expect(commandNames).toContain("/test");
    expect(commandNames).toContain("/create");
  });

  it("resolves dedicated postgres explorer domain distinguishing from access studio", () => {
    expect(getDomainAdapterForRoute("/postgres").domain).toBe("postgres");
    expect(getDomainAdapterForRoute("/postgres/tables").domain).toBe("postgres");
    expect(getDomainAdapterForRoute("/postgres/access").domain).toBe("access");
    expect(getDomainAdapterForRoute("/postgres/access/roles").domain).toBe("access");

    const pgAdapter = DOMAIN_ADAPTERS.postgres;
    expect(pgAdapter.starterPrompts.length).toBeGreaterThan(3);
    const commandNames = pgAdapter.slashCommands.map((c) => c.command);
    expect(commandNames).toContain("/list");
    expect(commandNames).toContain("/info");
    expect(commandNames).toContain("/bloat");
    expect(commandNames).toContain("/vacuum");
    expect(commandNames).toContain("/create");
  });

  it("resolves pgvector embeddings domain routes and provides vector search commands", () => {
    expect(getDomainAdapterForRoute("/vectors").domain).toBe("vectors");
    expect(getDomainAdapterForRoute("/vectors/product_embeddings").domain).toBe("vectors");

    const vectorsAdapter = DOMAIN_ADAPTERS.vectors;
    expect(vectorsAdapter.starterPrompts.length).toBeGreaterThanOrEqual(4);
    const commandNames = vectorsAdapter.slashCommands.map((c) => c.command);
    expect(commandNames).toContain("/list");
    expect(commandNames).toContain("/info");
    expect(commandNames).toContain("/search");
    expect(commandNames).toContain("/hnsw");
    expect(commandNames).toContain("/create");
  });
});

