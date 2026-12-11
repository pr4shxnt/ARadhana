import { fork } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { CookieJar } from './http.js';
import { applyRuntimeMigrations } from './runtimeMigrations.js';
export { CookieJar };
export async function startPgHttp(url: string, extraEnv: Record<string, string> = {}) {
  await applyRuntimeMigrations(url);
  const child = fork(fileURLToPath(new URL('./pg-runtime.mjs', import.meta.url)), [], {
    cwd: fileURLToPath(new URL('../../dist', import.meta.url)),
    env: { PATH: process.env.PATH, NODE_ENV: 'test', DATABASE_URL: url,
      JWT_SECRET: 'pg-test-only-secret-with-no-production-use', CROSS_SITE_COOKIES: 'false',
      ...extraEnv },
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });
  let output = '';
  child.stdout?.on('data', chunk => { output += chunk; });
  child.stderr?.on('data', chunk => { output += chunk; });
  const ready = once(child, 'message');
  const timeout = setTimeout(() => child.kill('SIGKILL'), 15_000);
  let port: number;
  try {
    const result = await Promise.race([ready, once(child, 'exit').then(() => { throw new Error(`PG runtime exited: ${output}`); })]);
    port = (result[0] as { port: number }).port;
  } finally { clearTimeout(timeout); }
  const emails: { name: string; payload: { to: string; subject: string; body: string } }[] = [];
  child.on('message', message => {
    if (message && typeof message === 'object' && 'email' in message) emails.push(message.email as typeof emails[number]);
  });
  return {
    wsUrl: `ws://127.0.0.1:${port}/ws/pathfinder`,
    emails,
    async request(path: string, options: { method?: string; body?: unknown; jar?: CookieJar; cookie?: string; headers?: Record<string, string>; redirect?: RequestRedirect } = {}) {
      const response = await fetch(`http://127.0.0.1:${port}/v1/api${path}`, {
        method: options.method ?? 'GET',
        redirect: options.redirect ?? 'follow',
        headers: {
          'Content-Type': 'application/json',
          Cookie: options.cookie ?? options.jar?.header() ?? '',
          ...(options.headers ?? {}),
        },
        body: options.body === undefined ? undefined : JSON.stringify(options.body), signal: AbortSignal.timeout(5_000),
      });
      options.jar?.absorb(response.headers);
      const raw = await response.text();
      let body; try { body = JSON.parse(raw); } catch { body = raw; }
      return { status: response.status, body, cookies: response.headers.getSetCookie(), location: response.headers.get('location') };
    },
    async close() {
      if (child.exitCode !== null) return;
      const done = once(child, 'exit');
      child.send('close');
      const kill = setTimeout(() => child.kill('SIGKILL'), 5_000);
      try { await done; } finally { clearTimeout(kill); }
    },
  };
}
