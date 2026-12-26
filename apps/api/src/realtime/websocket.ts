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
}
const clients = new Map<string, Set<ClientState>>();

function sendBall(client: ClientState, message: BallMessage): void {
  if (client.socket.readyState !== WebSocket.OPEN || message.seq <= client.cursor) return;
  client.socket.send(JSON.stringify(message));
  client.cursor = message.seq;
}

export function broadcastBall(matchId: string, ball: Record<string, unknown> & { seq: number }): void {
  const room = clients.get(matchId);
  if (!room) return;
  const message: BallMessage = { type: 'ball', seq: ball.seq, ball };
  for (const client of room) {
    if (client.ready) sendBall(client, message);
    else if (ball.seq > client.cursor) client.pending.set(ball.seq, message);
  }
}

export function broadcastCommentary(matchId: string, seq: number, commentary: string): void {
  const room = clients.get(matchId);
  if (!room) return;
  const payload = JSON.stringify({ type: 'commentary', seq, commentary });
  for (const client of room) {
    if (client.socket.readyState === WebSocket.OPEN) client.socket.send(payload);
  }
}

export function broadcastChat(matchId: string, chat: Record<string, unknown>): void {
  const room = clients.get(matchId);
  if (!room) return;
  const payload = JSON.stringify({ type: 'chat', chat });
  for (const client of room) {
    if (client.socket.readyState === WebSocket.OPEN) client.socket.send(payload);
  }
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
      sendBall(client, { type: 'ball', seq: ball.seq, ball: ball as unknown as Record<string, unknown> });
      cursor = ball.seq;
    }
    if (batch.length < 1000) break;
  }
  if (client.socket.readyState !== WebSocket.OPEN) return;
  client.cursor = Math.max(client.cursor, cursor);
  client.ready = true;
  const pending = [...client.pending.values()].sort((a, b) => a.seq - b.seq);
  client.pending.clear();
  for (const message of pending) sendBall(client, message);
}

export function attachWebSocketHub(server: Server): WebSocketServer {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 });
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
        const client: ClientState = { socket: ws, matchId, cursor: since, ready: false, pending: new Map() };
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
