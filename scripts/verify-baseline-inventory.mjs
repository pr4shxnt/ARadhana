#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const INVENTORY_PATH = path.join(ROOT, 'docs', 'baseline-inventory.json');
const VALID_CLASSIFICATIONS = new Set([
  'implemented-and-tested',
  'implemented-but-unverified',
  'placeholder',
  'external-device-pending',
]);
const VALID_EVIDENCE_SCOPES = new Set([
  'real-http-mongo',
  'real-http-postgres',
  'controlled-browser',
  'source-only',
  'physical-device-pending',
]);
const HTTP_EXPORT_RE = /^export\s+(?:const|async\s+function|function)\s+(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\b/gm;

const errors = [];
const fail = (msg) => errors.push(msg);

if (!fs.existsSync(INVENTORY_PATH)) {
  console.error(`FAIL: Missing inventory file at ${INVENTORY_PATH}`);
  process.exit(1);
}

const inventory = JSON.parse(fs.readFileSync(INVENTORY_PATH, 'utf8'));
if (!Array.isArray(inventory.apiEndpoints) || !Array.isArray(inventory.uiActions)) {
  console.error('FAIL: docs/baseline-inventory.json must define apiEndpoints and uiActions arrays.');
  process.exit(1);
}

// 1. Enumerate every git-tracked API file and HTTP method export.
const trackedApiFiles = execFileSync('git', ['ls-files', 'server/src/api'], { cwd: ROOT, encoding: 'utf8' })
  .trim()
  .split('\n')
  .filter((f) => f.endsWith('.ts'))
  .sort();

const expectedApiMethods = new Map();
const scaffoldFiles = new Set();

for (const relPath of trackedApiFiles) {
  const absPath = path.join(ROOT, relPath);
  const src = fs.readFileSync(absPath, 'utf8');
  const methods = [...src.matchAll(HTTP_EXPORT_RE)].map((m) => m[1]);
  if (methods.length === 0) {
    fail(`Tracked API file has no exported HTTP methods: ${relPath}`);
  }
  const hasTodo = /\/\/\s*TODO:/i.test(src);
  const hasKnownScaffoldSignature =
    hasTodo ||
    src.includes("'BASE32SECRET'") ||
    src.includes("'otpauth://totp/...'") ||
    src.includes("'id,name,email,role,createdAt\\n'");
  if (hasKnownScaffoldSignature) {
    scaffoldFiles.add(relPath);
  }
  for (const method of methods) {
    expectedApiMethods.set(`${relPath}#${method}`, { relPath, method });
  }
}

// 2. Validate every entry across apiEndpoints and uiActions.
const seenIds = new Set();
const seenApiKeys = new Set();
const allEntries = [
  ...inventory.apiEndpoints.map((e) => ({ kind: 'api', entry: e })),
  ...inventory.uiActions.map((e) => ({ kind: 'ui', entry: e })),
];

const fileCache = new Map();
const readCached = (relPath) => {
  if (!fileCache.has(relPath)) {
    const absPath = path.join(ROOT, relPath);
    if (!fs.existsSync(absPath)) {
      fileCache.set(relPath, null);
    } else {
      fileCache.set(relPath, fs.readFileSync(absPath, 'utf8'));
    }
  }
  return fileCache.get(relPath);
};

for (const { kind, entry } of allEntries) {
  for (const field of ['id', 'routeOrAction', 'sourcePath', 'symbol', 'classification', 'evidenceScope', 'rationale', 'knownLimitations']) {
    if (typeof entry[field] !== 'string' || entry[field].trim() === '') {
      fail(`${kind} entry (${entry.id ?? 'unknown'}) missing non-empty string field "${field}"`);
    }
  }

  if (seenIds.has(entry.id)) {
    fail(`Duplicate inventory ID: ${entry.id}`);
  }
  seenIds.add(entry.id);

  if (!VALID_CLASSIFICATIONS.has(entry.classification)) {
    fail(`Invalid classification "${entry.classification}" on ${entry.id}`);
  }
  if (!VALID_EVIDENCE_SCOPES.has(entry.evidenceScope)) {
    fail(`Invalid evidenceScope "${entry.evidenceScope}" on ${entry.id}`);
  }

  const sourceText = readCached(entry.sourcePath);
  if (sourceText === null) {
    fail(`Missing sourcePath "${entry.sourcePath}" referenced by ${entry.id}`);
  } else if (!sourceText.includes(entry.symbol)) {
    fail(`Symbol "${entry.symbol}" not found in "${entry.sourcePath}" (entry ${entry.id})`);
  }

  if (kind === 'api') {
    if (typeof entry.method !== 'string' || entry.method.trim() === '') {
      fail(`API entry ${entry.id} missing method`);
    }
    if (entry.sourcePath.startsWith('server/src/api/')) {
      const key = `${entry.sourcePath}#${entry.method}`;
      if (seenApiKeys.has(key)) {
        fail(`Duplicate API method inventory entry: ${key}`);
      }
      seenApiKeys.add(key);
      if (!expectedApiMethods.has(key)) {
        fail(`Inventory lists API method not exported by tracked source: ${key} (${entry.id})`);
      }
      if (scaffoldFiles.has(entry.sourcePath) && entry.classification !== 'placeholder') {
        fail(`Recognized scaffold "${key}" (${entry.id}) must be classified as "placeholder", found "${entry.classification}"`);
      }
    }
  }

  if (entry.classification === 'implemented-and-tested') {
    if (!Array.isArray(entry.tests) || entry.tests.length === 0) {
      fail(`Entry ${entry.id} is marked "implemented-and-tested" without named tests`);
    } else {
      for (const t of entry.tests) {
        if (!t || typeof t.file !== 'string' || typeof t.testName !== 'string' || !t.file.trim() || !t.testName.trim()) {
          fail(`Entry ${entry.id} has malformed test reference`);
          continue;
        }
        const testSrc = readCached(t.file);
        if (testSrc === null) {
          fail(`Entry ${entry.id} references missing test file "${t.file}"`);
        } else if (!testSrc.includes(t.testName)) {
          fail(`Entry ${entry.id} references testName "${t.testName}" not found in "${t.file}"`);
        }
      }
    }
  }
}

// 3. Exhaustive API coverage check.
for (const key of expectedApiMethods.keys()) {
  if (!seenApiKeys.has(key)) {
    fail(`Tracked API method export missing from inventory: ${key}`);
  }
}

// 4. Verify every concrete route path declared in client/src/App.tsx is accounted for in uiActions.
const appSrc = readCached('client/src/App.tsx');
if (appSrc === null) {
  fail('Missing client/src/App.tsx');
} else {
  const appPaths = [...appSrc.matchAll(/path:\s*["'](\/[^"']+)["']/g)].map((m) => m[1]);
  const uiRoutesText = inventory.uiActions.map((a) => a.routeOrAction).join('\n');
  for (const routePath of appPaths) {
    if (!uiRoutesText.includes(routePath)) {
      fail(`Client route "${routePath}" in client/src/App.tsx is not represented in uiActions`);
    }
  }
}

if (errors.length > 0) {
  console.error(`Baseline inventory verification FAILED (${errors.length} error(s)):`);
  for (const err of errors) console.error(`  - ${err}`);
  process.exit(1);
}

const summarize = (list) => {
  const counts = {};
  for (const item of list) counts[item.classification] = (counts[item.classification] ?? 0) + 1;
  return counts;
};

console.log(JSON.stringify({
  status: 'OK',
  trackedApiFiles: trackedApiFiles.length,
  trackedApiMethods: expectedApiMethods.size,
  inventoriedApiEndpoints: inventory.apiEndpoints.length,
  inventoriedUiActions: inventory.uiActions.length,
  apiClassifications: summarize(inventory.apiEndpoints),
  uiClassifications: summarize(inventory.uiActions),
}, null, 2));
