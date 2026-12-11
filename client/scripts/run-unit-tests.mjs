import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const root = path.resolve(import.meta.dirname, '..');
const trackingDir = path.join(root, 'tests', 'tracking');

const filters = process.argv.slice(2).filter((arg) => !arg.startsWith('-'));

function listUnitFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...listUnitFiles(full));
    } else if (entry.isFile() && entry.name.endsWith('.test.ts')) {
      results.push(full);
    }
  }
  return results.sort();
}

const allFiles = listUnitFiles(trackingDir);
const selected =
  filters.length === 0
    ? allFiles
    : allFiles.filter((file) => filters.some((f) => path.basename(file).includes(f) || file.includes(f)));

if (selected.length === 0) {
  console.error(`No unit test files matched filters: ${filters.join(', ') || '(all)'}`);
  process.exit(1);
}

const result = spawnSync(
  process.execPath,
  ['--experimental-strip-types', '--disable-warning=ExperimentalWarning', '--test', ...selected],
  { stdio: 'inherit', cwd: root },
);
process.exit(result.status ?? 1);
