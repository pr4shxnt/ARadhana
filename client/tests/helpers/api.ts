import type { BrowserContext, Route, WebSocketRoute } from '@playwright/test';

export const APP_ORIGIN = 'http://127.0.0.1:4179';
export const API_PATH = '/v1/api';
export const user = { id: 'baseline-user', role: 'user', email: 'visitor@example.test', username: 'baseline_visitor', phone: '+9779801234567', onboardingCompletedAt: '2026-12-11T00:00:00Z' };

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
  handleSocket?: (socket: WebSocketRoute) => void,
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
    if (url.origin === 'ws://127.0.0.1:4180' && url.pathname === '/ws/pathfinder' && handleSocket) {
      handleSocket(socket);
    } else if (url.origin === 'ws://127.0.0.1:4179') {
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

export async function installSession(context: BrowserContext, role: 'user' | 'admin' = 'user') {
  const state = {
    authenticated: true,
    rejectLogin: false,
    rejectSave: false,
    profile: { ...user, role, name: 'Baseline Visitor', avatar: null as string | null },
    saves: [] as { name: string; email: string; avatar: string | null; username: string; phone: string }[],
  };
  const api = await installApi(context, async (route, call) => {
    if (call.path === '/auth/login' && call.method === 'POST') {
      state.authenticated = !state.rejectLogin;
      await json(route, state.rejectLogin ? 401 : 200,
        state.rejectLogin ? { error: 'Invalid credentials' } : { message: 'Logged in' });
    } else if (call.path === '/auth/refresh') {
      await json(route, 401, { error: 'Invalid or expired refresh token' });
    } else if (call.path === '/auth/logout') {
      state.authenticated = false;
      await json(route, 200, { message: 'Logged out successfully' });
    } else if (call.path === '/auth/me') {
      await json(route, state.authenticated ? 200 : 401,
        state.authenticated ? { user: state.profile } : { error: 'Unauthorized' });
    } else if (call.path === '/user/profile' && call.method === 'PUT') {
      const body = route.request().postDataJSON() as typeof state.saves[number];
      state.saves.push(body);
      if (state.rejectSave) {
        // A concurrent change is returned by the mutation-triggered real RTK refetch.
        state.profile = { ...state.profile, name: 'Latest Visitor', email: 'latest@example.test' };
        await json(route, 409, { error: 'Email already in use' });
      } else {
        state.profile = { ...state.profile, ...body };
        await json(route, 200, { message: 'Profile updated', user: state.profile });
      }
    } else if (call.path === '/user/profile' && call.method === 'GET') {
      await json(route, 200, { user: state.profile });
    } else if (call.path === '/user-progress/summary') {
      await json(route, 200, { user: state.profile, trips: [] });
    } else if (call.path === '/user/points') {
      await json(route, 200, { total: 0 });
    } else if (call.path === '/admin/dashboard') {
      await json(route, 200, { stats: { totalUsers: 1, activeUsers: 1, verifiedUsers: 1 } });
    } else if (call.path === '/admin/analytics') {
      await json(route, 200, {
        periodDays: 30, registrations: [], milestones: [], roles: [], places: [],
        status: { active: 1, suspended: 0, verified: 1, unverified: 0 },
      });
    } else {
      api.unexpected.push(`${call.method} ${call.path}`);
      await json(route, 500, { error: 'Unexpected test API request' });
    }
  });
  return { ...api, state };
}
