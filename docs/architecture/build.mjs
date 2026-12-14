#!/usr/bin/env node
import { readdirSync, statSync, existsSync } from 'node:fs';
import { join, dirname, basename, extname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const rootDir = join(__dirname, '../..');
const archifyBin = join(rootDir, '.agents/skills/archify/bin/archify.mjs');
const docsDir = __dirname;

function findDiagramJsonFiles(dir) {
  let results = [];
  if (!existsSync(dir)) return results;
  const list = readdirSync(dir);
  for (const file of list) {
    const filePath = join(dir, file);
    const stat = statSync(filePath);
    if (stat.isDirectory()) {
      results = results.concat(findDiagramJsonFiles(filePath));
    } else if (file.endsWith('.json')) {
      const parts = file.split('.');
      if (parts.length >= 3) {
        const diagramType = parts[parts.length - 2];
        const validTypes = ['architecture', 'workflow', 'sequence', 'dataflow', 'lifecycle'];
        if (validTypes.includes(diagramType)) {
          results.push({
            inputPath: filePath,
            outputPath: filePath.replace(/\.json$/, '.html'),
            type: diagramType,
            name: file
          });
        }
      }
    }
  }
  return results;
}

console.log('🔍 Scanning docs/architecture for Archify diagram sources...');
const diagrams = findDiagramJsonFiles(docsDir);

if (diagrams.length === 0) {
  console.log('ℹ️ No diagram JSON sources found in docs/architecture yet.');
  process.exit(0);
}

console.log(`🚀 Compiling ${diagrams.length} diagrams with Archify (quality: showcase)...\n`);
let successCount = 0;
let failCount = 0;

for (const diagram of diagrams) {
  process.stdout.write(`  [${diagram.type.toUpperCase()}] ${diagram.name} -> `);
  const args = [
    archifyBin,
    'deliver',
    diagram.type,
    diagram.inputPath,
    diagram.outputPath,
    '--quality',
    'showcase'
  ];

  const res = spawnSync('node', args, { encoding: 'utf-8', cwd: rootDir });
  if (res.status === 0) {
    console.log('✅ OK');
    successCount++;
  } else {
    console.log('❌ FAILED');
    console.error(res.stderr || res.stdout);
    failCount++;
  }
}

console.log(`\n📊 Summary: ${successCount} built successfully, ${failCount} failed.`);
if (failCount > 0) {
  process.exit(1);
}
