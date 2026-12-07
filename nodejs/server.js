import { createClient } from 'redis';
import { WebSocket, WebSocketServer } from 'ws';

const ROOM_PATTERN = /^[A-Za-z0-9_-]{1,32}$/;
const rooms = new Map();

const subscriber = await createClient({ url: 'redis://redis:6379' })
  .on('error', (error) => console.error('Redis 오류', error))
  .connect();

// PHP가 발행한 메시지를 같은 방 접속자에게 전달 (화면 연결도용 받는 인원과 서버 처리 시간 추가)
await subscriber.subscribe('chat', (raw) => {
  let message;
  // 형식이 깨진 발행 메시지 무시 (파싱 오류 시 서버 종료 방지)
  try {
    message = JSON.parse(raw);
  } catch {
    console.error('JSON이 아닌 메시지 무시', raw);
    return;
  }

  const members = rooms.get(message?.room);
  if (!members) return;
  const data = JSON.stringify({
    ...message,
    type: 'chat',
    recipients: members.size,
    serverMs: Number((performance.timeOrigin + performance.now() - message.php?.startedAt).toFixed(2)),
  });
  for (const ws of members) {
    if (ws.readyState === WebSocket.OPEN) ws.send(data);
  }
});

// 클라이언트 전송 크기 제한 (받기 전용 연결)
const wss = new WebSocketServer({ port: 3000, path: '/ws', maxPayload: 1024 });

wss.on('connection', (ws, request) => {
  const params = new URL(request.url, 'http://localhost').searchParams;
  const room = params.get('room') ?? '';
  if (!ROOM_PATTERN.test(room)) {
    ws.close(1008, 'invalid room');
    return;
  }

  ws.room = room;
  ws.nickname = (params.get('nickname') ?? '').trim().slice(0, 20) || '익명';
  if (!rooms.has(room)) rooms.set(room, new Set());
  rooms.get(room).add(ws);
  broadcastPresence();

  ws.isAlive = true;
  ws.on('pong', () => {
    ws.isAlive = true;
  });
  // 크기 초과 같은 프로토콜 오류 시 프로세스 종료 방지
  ws.on('error', console.error);
  ws.on('close', () => {
    const members = rooms.get(room);
    members.delete(ws);
    if (members.size === 0) rooms.delete(room);
    broadcastPresence();
  });
});

/**
 * 연결이 생기거나 끊길 때 전체 접속자에게 같은 방 접속자 목록 알림 (화면 연결도 표시용)
 */
function broadcastPresence() {
  for (const ws of wss.clients) {
    if (ws.readyState !== WebSocket.OPEN) continue;
    const members = [...(rooms.get(ws.room) ?? [])];
    ws.send(JSON.stringify({
      type: 'presence',
      connections: wss.clients.size,
      members: members.map((member) => member.nickname),
      you: members.indexOf(ws),
    }));
  }
}

// 응답 없는 연결 정리, nginx 유휴 타임아웃(60초) 전에 ping 전송
setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) {
      ws.terminate();
      continue;
    }
    ws.isAlive = false;
    ws.ping();
  }
}, 30_000);

wss.on('listening', () => console.log('웹소켓 서버 대기 중 (3000 포트)'));
