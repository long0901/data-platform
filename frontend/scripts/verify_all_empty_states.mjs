import { chromium } from "playwright-core";
import fs from "fs";
import path from "path";

const CONV_ID = "65b11b8c-f560-4a12-9d20-853c422eb345";
const ARTIFACT_DIR = `/home/cthuy/.gemini/antigravity-ide/brain/${CONV_ID}`;
const DOCS_DIR = "/home/cthuy/archetype/architype/docs/e2e-evidence";
const CHROME_PATH = "/home/cthuy/.cache/ms-playwright/chromium-1223/chrome-linux64/chrome";

const pages = [
  { name: "postgres", url: "http://127.0.0.1:3010/postgres", file: "empty_01_postgres.png", expectedTitle: "PostgreSQL Catalog & Editor" },
  { name: "dlt", url: "http://127.0.0.1:3010/dlt", file: "empty_02_dlt.png", expectedTitle: "dlt Ingestion Studio" },
  { name: "dbt", url: "http://127.0.0.1:3010/dbt", file: "empty_03_dbt.png", expectedTitle: "dbt Transformations & Models" },
  { name: "pipelines", url: "http://127.0.0.1:3010/pipelines", file: "empty_04_pipelines.png", expectedTitle: "Airflow Pipelines Studio" },
  { name: "vectors", url: "http://127.0.0.1:3010/vectors", file: "empty_05_vectors.png", expectedTitle: "pgvector Semantic Studio" },
];

async function run() {
  if (!fs.existsSync(DOCS_DIR)) fs.mkdirSync(DOCS_DIR, { recursive: true });
  if (!fs.existsSync(ARTIFACT_DIR)) fs.mkdirSync(ARTIFACT_DIR, { recursive: true });

  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    args: ["--no-sandbox", "--disable-setuid-sandbox"]
  });
  const context = await browser.newContext({ viewport: { width: 1440, height: 960 } });
  const page = await context.newPage();

  console.log("=== VERIFYING EMPTY STATE & NO LINEAGE GRAPH ON INITIAL LOAD ===");
  const results = [];

  for (const item of pages) {
    console.log(`\nTesting page [${item.name}] at ${item.url}...`);
    await page.goto(item.url, { waitUntil: "networkidle" });
    await page.waitForTimeout(1500);

    const textContent = await page.innerText("body");
    const hasExpectedTitle = textContent.includes(item.expectedTitle);

    // Verify that NO lineage graph / react-flow canvas is present on initial empty load
    const graphCount = await page.locator(".react-flow").count();
    const hasNoGraph = graphCount === 0;

    const docPath = path.join(DOCS_DIR, item.file);
    const artPath = path.join(ARTIFACT_DIR, item.file);
    await page.screenshot({ path: docPath });
    fs.copyFileSync(docPath, artPath);

    console.log(`[${item.name}] Title: ${hasExpectedTitle ? "PASS" : "FAIL"} ("${item.expectedTitle}") | Lineage Graphs visible: ${graphCount} (${hasNoGraph ? "CLEAN" : "UNWANTED"})`);
    results.push({ name: item.name, file: item.file, pass: hasExpectedTitle && hasNoGraph, graphCount });
  }

  await browser.close();

  console.log("\n=== SUMMARY RESULTS ===");
  results.forEach(r => console.log(`- ${r.name.padEnd(12)}: ${r.pass ? "PASS (CLEAN EMPTY)" : "FAIL"} (Graphs: ${r.graphCount})`));

  const allPass = results.every(r => r.pass);
  if (!allPass) {
    throw new Error("One or more pages failed empty state verification!");
  }
  console.log("\nSUCCESS: All 5 pages have 100% clean, unified empty states with NO uninvited lineage graphs!");
}

run().catch((err) => {
  console.error("Test failed:", err);
  process.exit(1);
});
