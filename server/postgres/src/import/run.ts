import fs from 'node:fs';
import path from 'node:path';
import {
  extractFromMongo,
  extractFromSnapshotFile,
  redactUri,
  writePrivateSnapshot,
  type ConsistencyMethod,
  type SourceSnapshot,
} from './source.js';
import { inventorySnapshot } from './inventory.js';
import { convertSnapshot } from './convert.js';
import { buildRedactedReport, type RedactedConversionReport } from './report.js';
import { applyConversionPlan, ImportError, type ApplyResult } from './apply.js';
import { validateTarget } from '../../efc.config.js';

export type ImportRunMode = 'inventory' | 'rehearsal';
export type SourceKind = 'synthetic' | 'retained';

const VALID_CONSISTENCY_METHODS = new Set<ConsistencyMethod>([
  'immutable-export',
  'maintenance-window',
  'isolated-fixture-snapshot',
  'read-only-replica',
]);

export interface ImportCliArgs {
  mode: ImportRunMode;
  sourceKind: SourceKind;
  sourceId?: string;
  sourceMongo?: string;
  sourceSnapshot?: string;
  expectedSnapshotSha256?: string;
  consistency?: ConsistencyMethod;
  requireTestNamespace?: boolean;
  probeReadOnly?: boolean;
  targetPg?: string;
  reportOut?: string;
  privateSnapshotOut?: string;
  ownerId?: string;
}

export interface RedactedRehearsalReport {
  schemaVersion: '1.0.0';
  mode: ImportRunMode;
  sourceKind: SourceKind;
  actualSourceAcceptance: boolean;
  verified: boolean;
  conversion: RedactedConversionReport;
  target?: {
    database: string;
    schema: string;
    locationRedacted: string;
    manifestId: string;
    ownerId: string;
    applyMode: ApplyResult['mode'];
  };
  reconciliation?: ApplyResult['reconciliation'];
  recoveryGuidance: string[];
  error?: { code: string; message: string };
}

export function parseImportArgv(argv: string[]): ImportCliArgs {
  const map = new Map<string, string | boolean>();
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (!arg.startsWith('--')) {
      throw new ImportError('INVALID_ARG', `Unexpected positional argument "${arg}"`);
    }
    const key = arg.slice(2);
    if (key === 'probe-readonly' || key === 'require-test-namespace') {
      map.set(key, true);
      continue;
    }
    const val = argv[i + 1];
    if (val === undefined || val.startsWith('--')) {
      throw new ImportError('INVALID_ARG', `Flag --${key} requires a value`);
    }
    map.set(key, val);
    i += 1;
  }

  const rawMode = map.get('mode');
  if (rawMode !== 'inventory' && rawMode !== 'rehearsal') {
    throw new ImportError('INVALID_MODE', 'Explicit --mode inventory|rehearsal is required');
  }

  const rawSourceKind = (map.get('source-kind') as string | undefined) ?? 'synthetic';
  if (rawSourceKind !== 'synthetic' && rawSourceKind !== 'retained') {
    throw new ImportError('INVALID_SOURCE_KIND', '--source-kind must be synthetic or retained');
  }

  const sourceMongo = map.get('source-mongo') as string | undefined;
  const sourceSnapshot = map.get('source-snapshot') as string | undefined;
  if (Boolean(sourceMongo) === Boolean(sourceSnapshot)) {
    throw new ImportError('INVALID_SOURCE', 'Exactly one of --source-mongo or --source-snapshot is required (no .env fallback)');
  }

  let consistency = map.get('consistency') as ConsistencyMethod | undefined;
  if (sourceMongo) {
    if (!consistency || !VALID_CONSISTENCY_METHODS.has(consistency)) {
      throw new ImportError(
        'INVALID_CONSISTENCY',
        '--consistency must be one of immutable-export|maintenance-window|isolated-fixture-snapshot|read-only-replica when reading MongoDB',
      );
    }
  } else if (consistency && !VALID_CONSISTENCY_METHODS.has(consistency)) {
    throw new ImportError('INVALID_CONSISTENCY', `Invalid --consistency "${consistency}"`);
  }

  const targetPg = map.get('target-pg') as string | undefined;
  if (rawMode === 'rehearsal' && !targetPg) {
    throw new ImportError('MISSING_TARGET', 'Explicit --target-pg is required in rehearsal mode (no .env/DATABASE_URL fallback)');
  }
  if (sourceMongo && targetPg && sourceMongo === targetPg) {
    throw new ImportError('SAME_SOURCE_TARGET', 'Source and destination URLs cannot be identical');
  }

  return {
    mode: rawMode,
    sourceKind: rawSourceKind,
    sourceId: map.get('source-id') as string | undefined,
    sourceMongo,
    sourceSnapshot,
    expectedSnapshotSha256: map.get('expected-snapshot-sha256') as string | undefined,
    consistency,
    requireTestNamespace: Boolean(map.get('require-test-namespace')),
    probeReadOnly: Boolean(map.get('probe-readonly')),
    targetPg,
    reportOut: map.get('report-out') as string | undefined,
    privateSnapshotOut: map.get('private-snapshot-out') as string | undefined,
    ownerId: map.get('owner-id') as string | undefined,
  };
}

function writeRedactedReportFile(destPath: string, report: RedactedRehearsalReport): void {
  const absPath = path.resolve(destPath);
  fs.mkdirSync(path.dirname(absPath), { recursive: true });
  fs.writeFileSync(absPath, JSON.stringify(report, null, 2) + '\n', { encoding: 'utf8', flag: 'wx', mode: 0o600 });
}

const DEFAULT_RECOVERY_GUIDANCE = [
  'Default recovery preserves the source database unchanged and keeps manifest/archive rows intact for inspection.',
  'If an import fails mid-run, inspect importmanifests.status and provenance.failedStep before retrying with the identical immutable snapshot.',
  'Never reuse a destination after source mutations; provision a fresh owned PostgreSQL schema and rerun migrate before importing a new snapshot.',
  'Cleanup requires cleanupImportOwnedRows(targetUrl, sourceId, originalConversionPlan), an unchanged reconciled target and exclusive write protection; divergence preserves all rows. Never drop retained/source databases.',
];

export async function runImport(args: ImportCliArgs): Promise<{ exitCode: number; report: RedactedRehearsalReport }> {
  // Validate every output before extraction, target mutation or private output.
  // New-file-only outputs eliminate inode aliases and TOCTOU replacement of a
  // source artifact; the writers independently enforce exclusive creation.
  const outputs = [args.reportOut, args.privateSnapshotOut].filter((p): p is string => Boolean(p));
  const identities = new Set<string>();
  for (const output of outputs) {
    const absolute = path.resolve(output);
    fs.mkdirSync(path.dirname(absolute), { recursive: true, mode: 0o700 });
    const identity = path.join(fs.realpathSync(path.dirname(absolute)), path.basename(absolute));
    if (identities.has(identity) || fs.existsSync(absolute) || fs.lstatSync(absolute, { throwIfNoEntry: false })) {
      throw new ImportError('UNSAFE_OUTPUT_PATH', 'Import outputs must be distinct new files; existing paths and aliases are refused');
    }
    identities.add(identity);
  }
  // 1. Validate target early in rehearsal mode so unsafe targets fail BEFORE any source extraction or writes.
  let validatedTargetUrl: URL | undefined;
  if (args.mode === 'rehearsal') {
    if (!args.targetPg) {
      throw new ImportError('MISSING_TARGET', 'Explicit --target-pg is required in rehearsal mode');
    }
    validatedTargetUrl = validateTarget(args.targetPg);
  }

  // 2. Extract immutable source snapshot (read-only boundary, before/after hash check).
  let snapshot: SourceSnapshot;
  let verifySourceAfter: (() => Promise<string>) | undefined;

  if (args.sourceMongo) {
    const derivedSourceId =
      args.sourceId?.trim() ||
      (() => {
        try {
          const parsed = new URL(args.sourceMongo);
          return parsed.pathname.slice(1) || 'mongo-source';
        } catch {
          return 'mongo-source';
        }
      })();
    snapshot = await extractFromMongo({
      uri: args.sourceMongo,
      sourceId: derivedSourceId,
      consistencyMethod: args.consistency ?? 'isolated-fixture-snapshot',
      requireTestNamespace: args.requireTestNamespace,
      probeReadOnly: args.probeReadOnly,
    });
    verifySourceAfter = async () => {
      const after = await extractFromMongo({
        uri: args.sourceMongo,
        sourceId: derivedSourceId,
        consistencyMethod: args.consistency ?? 'isolated-fixture-snapshot',
        requireTestNamespace: args.requireTestNamespace,
        probeReadOnly: false,
      });
      return after.digest;
    };
  } else {
    const extracted = extractFromSnapshotFile({
      filePath: args.sourceSnapshot,
      expectedFileSha256: args.expectedSnapshotSha256,
    });
    snapshot = extracted.snapshot;
    if (args.sourceId?.trim()) {
      snapshot = { ...snapshot, sourceId: args.sourceId.trim() };
    }
    verifySourceAfter = async () => {
      const after = extractFromSnapshotFile({
        filePath: args.sourceSnapshot,
        expectedFileSha256: extracted.fileSha256,
      });
      return after.snapshot.digest;
    };
  }

  if (args.privateSnapshotOut) {
    writePrivateSnapshot(snapshot, args.privateSnapshotOut);
  }

  // 3. Complete inventory & strict pure conversion.
  const inventory = inventorySnapshot(snapshot);
  const plan = convertSnapshot(snapshot);
  const conversionReport = buildRedactedReport(inventory, plan);

  if (args.mode === 'inventory') {
    const report: RedactedRehearsalReport = {
      schemaVersion: '1.0.0',
      mode: 'inventory',
      sourceKind: args.sourceKind,
      actualSourceAcceptance: false,
      verified: false,
      conversion: conversionReport,
      recoveryGuidance: DEFAULT_RECOVERY_GUIDANCE,
    };
    if (args.reportOut) writeRedactedReportFile(args.reportOut, report);
    return { exitCode: plan.promotable ? 0 : 2, report };
  }

  // 4. Rehearsal mode: refuse any PG write when blocking anomalies exist.
  if (!plan.promotable) {
    const report: RedactedRehearsalReport = {
      schemaVersion: '1.0.0',
      mode: 'rehearsal',
      sourceKind: args.sourceKind,
      actualSourceAcceptance: false,
      verified: false,
      conversion: conversionReport,
      recoveryGuidance: DEFAULT_RECOVERY_GUIDANCE,
      error: {
        code: 'NON_PROMOTABLE_PLAN',
        message: `Blocked rehearsal apply: ${conversionReport.blockingAnomalyCount} blocking anomaly(ies) detected`,
      },
    };
    if (args.reportOut) writeRedactedReportFile(args.reportOut, report);
    return { exitCode: 2, report };
  }

  // 5. Apply + mandatory reconciliation.
  try {
    const applyResult = await applyConversionPlan(validatedTargetUrl!.href, plan, {
      ownerId: args.ownerId,
      verifySourceAfter,
    });
    const verified =
      plan.promotable &&
      applyResult.reconciliation.passed &&
      applyResult.reconciliation.sourceUnchanged !== false;

    const report: RedactedRehearsalReport = {
      schemaVersion: '1.0.0',
      mode: 'rehearsal',
      sourceKind: args.sourceKind,
      actualSourceAcceptance: verified && args.sourceKind === 'retained',
      verified,
      conversion: conversionReport,
      target: {
        database: applyResult.targetDatabase,
        schema: applyResult.targetSchema,
        locationRedacted: redactUri(validatedTargetUrl!.href),
        manifestId: applyResult.manifestId,
        ownerId: applyResult.ownerId,
        applyMode: applyResult.mode,
      },
      reconciliation: applyResult.reconciliation,
      recoveryGuidance: DEFAULT_RECOVERY_GUIDANCE,
    };
    if (args.reportOut) writeRedactedReportFile(args.reportOut, report);
    return { exitCode: verified ? 0 : 1, report };
  } catch (err) {
    const code = err instanceof ImportError ? err.code : 'REHEARSAL_FAILED';
    const message = err instanceof Error ? err.message : String(err);
    const report: RedactedRehearsalReport = {
      schemaVersion: '1.0.0',
      mode: 'rehearsal',
      sourceKind: args.sourceKind,
      actualSourceAcceptance: false,
      verified: false,
      conversion: conversionReport,
      recoveryGuidance: DEFAULT_RECOVERY_GUIDANCE,
      error: { code, message },
    };
    if (args.reportOut) writeRedactedReportFile(args.reportOut, report);
    return { exitCode: 1, report };
  }
}

async function main(): Promise<void> {
  try {
    const args = parseImportArgv(process.argv.slice(2));
    const { exitCode, report } = await runImport(args);
    process.stdout.write(JSON.stringify(report, null, 2) + '\n');
    process.exitCode = exitCode;
  } catch (err) {
    const code = err instanceof ImportError ? err.code : 'CLI_ERROR';
    const message = err instanceof Error ? err.message : String(err);
    process.stderr.write(JSON.stringify({ error: { code, message } }) + '\n');
    process.exitCode = 1;
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]).endsWith(path.join('import', 'run.ts'));
if (isMain) {
  void main();
}
