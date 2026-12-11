import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';
import { runImport } from '../src/import/run.js';
import { buildSyntheticSourceData } from './helpers/mongoSource.js';

test('import output safety rejects source aliases and existing output without changing bytes or permissions', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aradhana-output-safety-'));
  const source = path.join(dir, 'source.json');
  fs.writeFileSync(source, JSON.stringify({ sourceId: 'immutable-test', capturedAt: '2026-12-01T00:00:00Z', consistencyMethod: 'immutable-export', collections: buildSyntheticSourceData().collections }), { mode: 0o600 });
  const before = fs.readFileSync(source);
  try {
    fs.symlinkSync(source, path.join(dir, 'symlink.json'));
    fs.linkSync(source, path.join(dir, 'hardlink.json'));
    for (const dest of [source, path.join(dir, 'symlink.json'), path.join(dir, 'hardlink.json')]) {
      for (const output of ['reportOut', 'privateSnapshotOut'] as const) {
        await expect(runImport({ mode: 'inventory', sourceKind: 'synthetic', sourceSnapshot: source, [output]: dest })).rejects.toThrow();
        expect(fs.readFileSync(source)).toEqual(before);
        expect(fs.statSync(source).mode & 0o777).toBe(0o600);
      }
    }
    const dest = path.join(dir, 'new.json');
    await expect(runImport({ mode: 'inventory', sourceKind: 'synthetic', sourceSnapshot: source, reportOut: dest, privateSnapshotOut: dest })).rejects.toThrow();
    expect(fs.existsSync(dest)).toBe(false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
