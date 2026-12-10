import { createServer } from 'node:http';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { createTestApp } from 'express-file-cluster/testing';

export class CookieJar {
  private values = new Map<string, { value: string; expires: number }>();
  absorb(headers: Headers) {
    for (const header of headers.getSetCookie()) {
      const [pair, ...attributes] = header.split(';').map(part => part.trim());
      const equals = pair.indexOf('=');
      const name = pair.slice(0, equals);
      let expires = Infinity;
      for (const attribute of attributes) {
        if (/^expires=/i.test(attribute)) expires = Date.parse(attribute.slice(8));
      }
      const maxAge = attributes.find(attribute => /^max-age=/i.test(attribute));
      if (maxAge) expires = Date.now() + Number(maxAge.slice(8)) * 1000;
      if (!pair.slice(equals + 1) || expires <= Date.now()) this.values.delete(name);
      else this.values.set(name, { value: pair.slice(equals + 1), expires });
    }
  }
  header() {
    return [...this.values].filter(([, cookie]) => cookie.expires > Date.now())
      .map(([name, cookie]) => `${name}=${cookie.value}`).join('; ');
  }
  value(name: string) { return this.values.get(name)?.value; }
}

export async function startHttp() {
  const app = await createTestApp({
    apiDir: fileURLToPath(new URL('../../dist/src/api', import.meta.url)),
    auth: { secret: 'baseline-test-only-secret-with-no-production-use', strategy: 'http-only' },
    requestTimeout: 4_000,
  });
  const server = createServer(app);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Missing loopback test port');
  const base = `http://127.0.0.1:${address.port}/v1/api`;
  return {
    async request(path: string, options: { method?: string; body?: unknown; jar?: CookieJar; cookie?: string } = {}) {
      const response = await fetch(`${base}${path}`, {
        method: options.method ?? 'GET',
        headers: { 'Content-Type': 'application/json', Cookie: options.cookie ?? options.jar?.header() ?? '' },
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
        signal: AbortSignal.timeout(5_000),
      });
      options.jar?.absorb(response.headers);
      return { status: response.status, body: await response.json(), cookies: response.headers.getSetCookie() };
    },
    async close() {
      await new Promise<void>((resolve, reject) => {
        server.close(error => error ? reject(error) : resolve());
        server.closeAllConnections();
      });
    },
  };
}
