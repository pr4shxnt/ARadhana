import type { BrowserContext, Route } from '@playwright/test';

export const APP_ORIGIN = 'http://127.0.0.1:4179';
export const API_PATH = '/v1/api';
export const user = { id: 'baseline-user', role: 'user', email: 'visitor@example.test' };

export interface ApiCall {
  method: string;
  path: string;
}

export function deferred() {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => { release = resolve; });
  return { promise, release };
}

/** All network control lives at the browser boundary; production query/router code runs intact. */
export async function installApi(
  context: BrowserContext,
  handle: (route: Route, call: ApiCall) => Promise<void>,
) {
  const calls: ApiCall[] = [];
  const unexpected: string[] = [];
  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== APP_ORIGIN) {
      unexpected.push(`${route.request().method()} ${url.origin}${url.pathname}`);
      await route.abort('blockedbyclient');
      return;
    }
    if (!url.pathname.startsWith(`${API_PATH}/`)) {
      await route.continue();
      return;
    }
    const call = { method: route.request().method(), path: url.pathname.slice(API_PATH.length) };
    calls.push(call);
    await handle(route, call);
  });
  await context.routeWebSocket('**/*', (socket) => {
    const url = new URL(socket.url());
    // Vite's local HMR socket is the only real socket allowed in this auth slice.
    if (url.origin === 'ws://127.0.0.1:4179') {
      socket.connectToServer();
    } else {
      unexpected.push(`WS ${url.origin}${url.pathname}`);
      socket.close();
    }
  });
  return { calls, unexpected };
}

export async function json(route: Route, status: number, body: unknown) {
  await route.fulfill({ status, json: body });
}
