import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const cwd = fileURLToPath(new URL('..', import.meta.url));
const argv = process.argv.slice(2);

// Extract any credential substrings from URI flags so stdout/stderr can never leak secrets.
const secrets = new Set();
for (let i = 0; i < argv.length; i++) {
  if ((argv[i] === '--source-mongo' || argv[i] === '--target-pg') && argv[i + 1]) {
    const raw = argv[i + 1];
    secrets.add(raw);
    try {
      const parsed = new URL(raw);
      if (parsed.password) {
        secrets.add(parsed.password);
        secrets.add(decodeURIComponent(parsed.password));
      }
    } catch {
      // Invalid URL will be rejected by run.ts
    }
  }
}

function redact(chunk) {
  let text = String(chunk);
  for (const s of secrets) {
    if (s) text = text.replaceAll(s, '[redacted]');
  }
  return text;
}

const tsxCli = require.resolve('tsx/cli');
// Clean minimal environment: never passes DATABASE_URL, MONGO_URI, or .env credentials.
const child = spawn(process.execPath, [tsxCli, 'src/import/run.ts', ...argv], {
  cwd,
  stdio: ['ignore', 'pipe', 'pipe'],
  env: {
    PATH: process.env.PATH,
    NODE_ENV: process.env.NODE_ENV ?? 'test',
  },
});

child.stdout.on('data', (chunk) => process.stdout.write(redact(chunk)));
child.stderr.on('data', (chunk) => process.stderr.write(redact(chunk)));
child.once('error', () => {
  console.error('pg:import runner failed to spawn');
  process.exitCode = 1;
});
child.once('exit', (code) => {
  process.exitCode = code ?? 1;
});
