import assert from "node:assert";
import { stripAnsi, parseAnsiLine } from "../ansi.ts";

console.log("=== Testing ANSI parser utility ===");

// Test 1: stripAnsi
const sampleAnsi = "\x1b[32mCREATE VIEW\x1b[0m \x1b[33mWARNING\x1b[0m";
assert.strictEqual(stripAnsi(sampleAnsi), "CREATE VIEW WARNING");
console.log("✓ stripAnsi passed");

// Test 2: parseAnsiLine with green code
const line1 = "\x1b[32mCREATE VIEW\x1b[0m";
const tokens1 = parseAnsiLine(line1);
assert.strictEqual(tokens1.length, 1);
assert.strictEqual(tokens1[0].text, "CREATE VIEW");
assert.ok(tokens1[0].className?.includes("text-success"));
console.log("✓ parseAnsiLine green passed");

// Test 3: parseAnsiLine with multiple colors
const line2 = "Status: \x1b[33mWARN\x1b[0m, Result: \x1b[31mFAIL\x1b[0m";
const tokens2 = parseAnsiLine(line2);
assert.strictEqual(tokens2.length, 4);
assert.strictEqual(tokens2[0].text, "Status: ");
assert.strictEqual(tokens2[1].text, "WARN");
assert.ok(tokens2[1].className?.includes("text-warning"));
assert.strictEqual(tokens2[2].text, ", Result: ");
assert.strictEqual(tokens2[3].text, "FAIL");
assert.ok(tokens2[3].className?.includes("text-danger"));
console.log("✓ parseAnsiLine multi-color passed");

// Test 4: semantic highlighting without ANSI
const line3 = "2026-08-18 [info] ::group::Pre Execute";
const tokens3 = parseAnsiLine(line3);
assert.ok(tokens3[0].className?.includes("italic"));
console.log("✓ semantic highlighting passed");

console.log("All ANSI tests passed successfully!");
