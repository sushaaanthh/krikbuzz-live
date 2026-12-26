import type { Server } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import { prisma } from '../db/prisma';
import { env } from '../config/env';

interface BallMessage { type: 'ball'; seq: number; ball: Record<string, unknown> }
interface ClientState {
  socket: WebSocket;
  matchId: string;
  cursor: number;
  ready: boolean;
  pending: Map<number, BallMessage>;
  alive: boolean;
}
const clients = new Map<string, Set<ClientState>>();
const MAX_BUFFERED_BYTES = 1_048_576;
const MAX_PENDING_BALLS = 5_000;

function sendPayload(client: ClientState, payload: string): boolean {
  if (client.socket.readyState !== WebSocket.OPEN) return false;
  if (client.socket.bufferedAmount > MAX_BUFFERED_BYTES) {
    client.socket.close(1013, 'Client is too slow; reconnect to replay missed deliveries.');
    return false;
  }
  client.socket.send(payload);
  return true;
}

function sendBall(client: ClientState, message: BallMessage): boolean {
  if (message.seq <= client.cursor) return true;
  if (!sendPayload(client, JSON.stringify(message))) return false;
  client.cursor = message.seq;
  return true;
}

export function broadcastBall(matchId: string, ball: Record<string, unknown> & { seq: number }): void {
  const room = clients.get(matchId);
  if (!room) return;
  const message: BallMessage = { type: 'ball', seq: ball.seq, ball };
  for (const client of room) {
    if (client.ready) sendBall(client, message);
    else if (ball.seq > client.cursor) {
      if (client.pending.size >= MAX_PENDING_BALLS) {
        client.socket.close(1013, 'Replay backlog exceeded; reconnect to replay missed deliveries.');
        continue;
      }
      client.pending.set(ball.seq, message);
    }
  }
}

export function broadcastCommentary(matchId: string, seq: number, commentary: string): void {
  const room = clients.get(matchId);
  if (!room) return;
  const payload = JSON.stringify({ type: 'commentary', seq, commentary });
  for (const client of room) sendPayload(client, payload);
}

export function broadcastChat(matchId: string, chat: Record<string, unknown>): void {
  const room = clients.get(matchId);
  if (!room) return;
  const payload = JSON.stringify({ type: 'chat', chat });
  for (const client of room) sendPayload(client, payload);
}

async function replayThenStream(client: ClientState): Promise<void> {
  let cursor = client.cursor;
  while (client.socket.readyState === WebSocket.OPEN) {
    const batch = await prisma.ball.findMany({
      where: { matchId: client.matchId, seq: { gt: cursor } },
      orderBy: { seq: 'asc' },
      take: 1000,
    });
    for (const ball of batch) {
      const sent = sendBall(client, { type: 'ball', seq: ball.seq, ball: ball as unknown as Record<string, unknown> });
      if (!sent) return;
      cursor = ball.seq;
    }
    if (batch.length < 1000) break;
  }
  if (client.socket.readyState !== WebSocket.OPEN) return;
  client.cursor = Math.max(client.cursor, cursor);
  client.ready = true;
  const pending = [...client.pending.values()].sort((a, b) => a.seq - b.seq);
  client.pending.clear();
  for (const message of pending) {
    if (!sendBall(client, message)) break;
  }
}

export function attachWebSocketHub(server: Server): WebSocketServer {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 });
  const heartbeat = setInterval(() => {
    for (const room of clients.values()) {
      for (const client of room) {
        if (!client.alive) {
          client.socket.terminate();
          continue;
        }
        client.alive = false;
        if (client.socket.readyState === WebSocket.OPEN) client.socket.ping();
      }
    }
  }, 30_000);
  heartbeat.unref();
  wss.on('close', () => clearInterval(heartbeat));
  server.on('upgrade', (request, socket, head) => {
    let url: URL;
    try { url = new URL(request.url ?? '/', 'http://localhost'); }
    catch { socket.destroy(); return; }
    if (url.pathname !== '/ws') { socket.destroy(); return; }
    const origin = request.headers.origin?.replace(/\/$/, '');
    const allowedOrigins = new Set(
      env.CORS_ORIGIN.split(',').map((value) => value.trim().replace(/\/$/, '')),
    );
    if (origin && !allowedOrigins.has(origin)) {
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
      socket.destroy();
      return;
    }
    const matchId = url.searchParams.get('matchId');
    const since = Number(url.searchParams.get('since') ?? '0');
    if (!matchId || !Number.isSafeInteger(since) || since < 0) {
      socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
      socket.destroy();
      return;
    }
    wss.handleUpgrade(request, socket, head, (ws) => {
      void (async () => {
        const match = await prisma.match.findUnique({ where: { id: matchId }, select: { id: true } });
        if (!match) { ws.close(1008, 'Unknown match'); return; }
        const client: ClientState = { socket: ws, matchId, cursor: since, ready: false, pending: new Map(), alive: true };
        ws.on('pong', () => { client.alive = true; });
        const room = clients.get(matchId) ?? new Set<ClientState>();
        room.add(client);
        clients.set(matchId, room);
        const remove = () => {
          room.delete(client);
          if (room.size === 0) clients.delete(matchId);
        };
        ws.on('close', remove);
        ws.on('error', remove);
        try { await replayThenStream(client); }
        catch { ws.close(1011, 'Replay failed'); }
      })().catch(() => ws.close(1011, 'Connection setup failed'));
    });
  });
  return wss;
}
