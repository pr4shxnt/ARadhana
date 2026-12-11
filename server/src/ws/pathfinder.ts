import type { Server as HttpServer } from 'node:http';
import { WebSocketServer, type WebSocket, type RawData } from 'ws';
import { jwtVerify } from 'jose';
import { HttpError } from 'express-file-cluster';
import { Place } from '../model/Content.js';
import { User, Admin } from '../model/Identity.js';
import { isUuid, resolveEntityId } from '../lib/ids.js';
import { evaluateProximity, confirmVisit } from '../lib/proximity.js';

interface TicketPayload {
  id: string;
  role: string;
  email: string;
  purpose: string;
}

function rejectUpgrade(socket: { write(data: string): void; destroy(): void }, status: number, text: string): void {
  socket.write(`HTTP/1.1 ${status} ${text}\r\n\r\n`);
  socket.destroy();
}

export function attachPathfinderWebSocketServer(server: HttpServer): void {
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url ?? '', 'http://internal');
    if (url.pathname !== '/ws/pathfinder') {
      return;
    }

    const ticket = url.searchParams.get('ticket');
    const rawPlaceId = url.searchParams.get('visiting_place_id');

    if (!ticket || !rawPlaceId) {
      rejectUpgrade(socket, 400, 'Bad Request');
      return;
    }

    (async () => {
      let ticketPayload: TicketPayload;
      try {
        const secret = new TextEncoder().encode(process.env.JWT_SECRET);
        const { payload } = await jwtVerify(ticket, secret);
        ticketPayload = payload as unknown as TicketPayload;
      } catch {
        rejectUpgrade(socket, 401, 'Unauthorized');
        return;
      }

      if (
        ticketPayload.purpose !== 'ws-ticket' ||
        !isUuid(ticketPayload.id) ||
        (ticketPayload.role !== 'user' && ticketPayload.role !== 'admin')
      ) {
        rejectUpgrade(socket, 401, 'Unauthorized');
        return;
      }

      const account =
        ticketPayload.role === 'admin'
          ? await Admin.findUnique({ where: { id: ticketPayload.id } })
          : await User.findUnique({ where: { id: ticketPayload.id } });
      if (!account || !account.isActive) {
        rejectUpgrade(socket, 401, 'Unauthorized');
        return;
      }

      let visitingPlaceId: string;
      try {
        visitingPlaceId = await resolveEntityId('VisitingPlace', rawPlaceId);
      } catch (err) {
        if (err instanceof HttpError && err.statusCode === 400) {
          rejectUpgrade(socket, 400, 'Bad Request');
        } else {
          rejectUpgrade(socket, 404, 'Not Found');
        }
        return;
      }

      const place = await Place.findUnique({ where: { id: visitingPlaceId } });
      if (!place) {
        rejectUpgrade(socket, 404, 'Not Found');
        return;
      }

      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, ticketPayload, visitingPlaceId);
      });
    })().catch(() => {
      rejectUpgrade(socket, 500, 'Internal Server Error');
    });
  });

  wss.on('connection', (ws: WebSocket, user: TicketPayload, visitingPlaceId: string) => {
    let lastLocation: { lat: number; long: number } | null = null;

    ws.on('message', async (raw: RawData) => {
      let msg: unknown;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        ws.send(JSON.stringify({ type: 'error', message: 'invalid JSON' }));
        return;
      }

      if (!msg || typeof msg !== 'object' || Array.isArray(msg)) {
        ws.send(JSON.stringify({ type: 'error', message: 'expected JSON object frame' }));
        return;
      }

      const parsed = msg as { type?: string; lat?: number; long?: number; route_id?: string };

      if (parsed.type === 'confirm_visit') {
        if (typeof parsed.route_id !== 'string' || !parsed.route_id.trim()) {
          ws.send(JSON.stringify({ type: 'error', message: 'expected {type:"confirm_visit", route_id}' }));
          return;
        }
        if (!lastLocation) {
          ws.send(JSON.stringify({ type: 'visit_result', confirmed: false, reason: 'No location received yet.' }));
          return;
        }
        try {
          const routeId = await resolveEntityId('VisitingRoutes', parsed.route_id);
          const result = await confirmVisit({
            userId: user.id,
            visitingPlaceId,
            routeId,
            lat: lastLocation.lat,
            long: lastLocation.long,
          });
          ws.send(
            JSON.stringify({
              type: 'visit_result',
              confirmed: result.confirmed,
              reason: result.confirmed ? undefined : result.reason,
              route_id: parsed.route_id,
            }),
          );
          ws.send(JSON.stringify({ type: 'progress', ...result.progress }));
        } catch (err) {
          ws.send(JSON.stringify({ type: 'error', message: err instanceof Error ? err.message : 'Unknown error' }));
        }
        return;
      }

      if (
        parsed.type !== 'location' ||
        typeof parsed.lat !== 'number' ||
        typeof parsed.long !== 'number' ||
        !Number.isFinite(parsed.lat) ||
        !Number.isFinite(parsed.long) ||
        parsed.lat < -90 ||
        parsed.lat > 90 ||
        parsed.long < -180 ||
        parsed.long > 180
      ) {
        ws.send(
          JSON.stringify({
            type: 'error',
            message: 'expected {type:"location", lat, long} or {type:"confirm_visit", route_id}',
          }),
        );
        return;
      }

      lastLocation = { lat: parsed.lat, long: parsed.long };

      try {
        const result = await evaluateProximity({
          userId: user.id,
          visitingPlaceId,
          lat: parsed.lat,
          long: parsed.long,
        });
        ws.send(JSON.stringify({ type: 'progress', ...result }));
      } catch (err) {
        ws.send(JSON.stringify({ type: 'error', message: err instanceof Error ? err.message : 'Unknown error' }));
      }
    });
  });
}
