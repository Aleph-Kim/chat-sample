const $ = (id) => document.getElementById(id);
const SVG_NS = 'http://www.w3.org/2000/svg';
const STEP_MS = 700;
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
let room;
let nickname;
let flowId = 0;
// pool.conf의 워커 수 (메시지를 받으면 실제 값으로 갱신)
let workerTotal = 5;
// 돌아온 내 메시지를 구분하는 값 (내 메시지는 전송 즉시 먼저 표시)
const clientId = crypto.randomUUID();
const MAX_BROWSERS = 7;
const browserSlots = [];
let shownNames = [];
const activeCount = new Map();
const pidSlots = [];
const working = new Map();
const sending = [];

$('join').addEventListener('submit', (event) => {
  event.preventDefault();
  room = $('room').value;
  nickname = $('nickname').value;
  $('join').hidden = true;
  $('send').hidden = false;
  $('text').focus();
  connect();
});

/**
 * 입장한 방의 메시지를 받는 웹소켓 연결, 끊기면 1초 뒤 재연결
 * 받기 전용 (보내기는 /api/send로 PHP를 거쳐 Redis에 발행)
 */
function connect() {
  const scheme = location.protocol === 'https:' ? 'wss' : 'ws';
  const ws = new WebSocket(`${scheme}://${location.host}/ws?room=${encodeURIComponent(room)}&nickname=${encodeURIComponent(nickname)}`);
  ws.onopen = () => setStatus(`${room} 방에 연결됨`);
  ws.onmessage = (event) => receive(JSON.parse(event.data));
  ws.onclose = () => {
    setStatus('연결이 끊겨 다시 연결하는 중');
    showBrowsers(['연결 끊김']);
    $('nodejs-info').textContent = '연결 확인 중';
    setTimeout(connect, 1000);
  };
}

function receive(data) {
  if (data.type === 'presence') {
    const others = data.members.filter((_, index) => index !== data.you);
    showBrowsers([data.members[data.you], ...others], true);
    $('nodejs-info').textContent = `웹소켓 ${data.connections}개 유지`;
    return;
  }
  playFlow(data, data.clientId === clientId ? sending.shift() : null);
}

$('send').addEventListener('submit', async (event) => {
  event.preventDefault();
  const text = $('text').value;
  $('text').value = '';
  $('error').textContent = '';

  // 내 메시지는 흐리게 먼저 표시, 연결도의 점이 내 칸에 도착하면 진하게 변경
  const item = addMessage({ nickname, text, sentAt: new Date().toISOString() });
  item.classList.add('pending');
  sending.push(item);
  const error = await send(text);
  // 전송 실패한 메시지는 실패로 표시하고 입력창에 복원 (그사이 새로 입력한 내용은 유지)
  if (error) {
    sending.splice(sending.indexOf(item), 1);
    item.classList.replace('pending', 'failed');
    item.append(' (전송 실패)');
    if (!$('text').value) $('text').value = text;
    $('error').textContent = error;
  }
});

async function send(text) {
  try {
    const response = await fetch('/api/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ room, nickname, text, clientId }),
    });
    if (response.ok) return null;
    return (await response.json()).error;
  } catch {
    return '서버에 연결할 수 없습니다';
  }
}

/**
 * 받은 메시지를 목록에 추가 (닉네임과 메시지는 텍스트 노드로 넣어 HTML 해석 방지)
 */
function addMessage({ nickname, text, sentAt }) {
  const item = document.createElement('p');
  const name = document.createElement('strong');
  const time = document.createElement('time');
  name.textContent = nickname;
  time.dateTime = sentAt;
  time.textContent = new Date(sentAt).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' });
  item.append(name, time, document.createElement('br'), text);
  $('messages').append(item);
  $('messages').scrollTop = $('messages').scrollHeight;
  return item;
}

function setStatus(message) {
  $('status').textContent = message;
}

/**
 * 받은 메시지가 실제로 거쳐 온 길을 연결도에서 천천히 재생
 * 여러 메시지는 각자 점으로 동시에 재생, 설명은 가장 최근 메시지 기준
 */
async function playFlow(message, sentItem) {
  const id = ++flowId;
  const { php } = message;
  const say = (where, text) => {
    if (id === flowId) setCaption(where, text);
  };
  // 내 메시지면 첫 칸, 아니면 닉네임으로 보낸 사람의 칸 찾기 (같은 닉네임이면 앞쪽 칸)
  const mine = message.clientId === clientId;
  const sender = browserSlots[mine ? 0 : shownNames.indexOf(message.nickname, 1)];

  say(`① ${message.nickname}의 브라우저 → html`, 'HTTP로 메시지를 보내요 (POST /api/send)');
  if (sender) await travel(sender.http);
  say('② html → php', 'FastCGI로 넘겨요. 쉬고 있던 php 워커 하나가 이 일을 맡아요');
  await travel($('edge-fastcgi'));
  setWorking(php, 1);
  say('③ php → redis', `워커(pid ${php.pid})가 내용을 검사하고 chat 채널에 PUBLISH 해요`);
  await travel($('edge-publish'));
  setWorking(php, -1);
  say('④ redis → nodejs', `php는 바로 응답하고 워커를 돌려줘요 (${php.ms}ms 사용). redis는 구독 중인 nodejs에 바로 전달해요`);
  await travel($('edge-subscribe'));
  say('⑤ nodejs → html → 브라우저', `웹소켓으로 이 방 ${message.recipients}명 모두에게 보내요. html은 중계만 해요`);
  await travel($('edge-ws-up'));
  await Promise.all(browserSlots.slice(0, shownNames.length).map((slot) => travel(slot.ws)));
  // 점이 브라우저 칸에 도착한 때에 맞춰 채팅 목록에 반영
  if (mine) sentItem?.classList.remove('pending');
  else addMessage(message);
  say('도착', `실제로는 서버 안에서 ${message.serverMs}ms 만에 끝났어요. 그림은 보기 쉽게 천천히 보여준 거예요`);
}

/**
 * 연결선을 따라 메시지 점 이동 (움직임 줄이기 설정이면 점 없이 선 색만 바꿈)
 */
function travel(edge) {
  const length = edge.getTotalLength();
  const dot = svg('circle', { class: 'dot', r: 8 });
  activeCount.set(edge, (activeCount.get(edge) ?? 0) + 1);
  edge.classList.add('active');
  if (!reduceMotion) $('dots').append(dot);

  return new Promise((resolve) => {
    const started = performance.now();
    const frame = (now) => {
      const progress = Math.min((now - started) / STEP_MS, 1);
      const point = edge.getPointAtLength(length * progress);
      dot.setAttribute('cx', point.x);
      dot.setAttribute('cy', point.y);
      if (progress < 1) {
        requestAnimationFrame(frame);
        return;
      }
      dot.remove();
      // 같은 선을 지나는 다른 메시지가 없을 때 강조 해제
      activeCount.set(edge, activeCount.get(edge) - 1);
      if (activeCount.get(edge) === 0) edge.classList.remove('active');
      resolve();
    };
    requestAnimationFrame(frame);
  });
}

/**
 * 방 접속자마다 브라우저 칸 하나씩 표시 (첫 칸은 나, 칸이 모자라면 나머지는 인원 수로 표시)
 * 칸과 선은 한 번 만들어 재사용 (이동 중인 점이 지나는 선 유지)
 */
function showBrowsers(names, joined = false) {
  const hiddenCount = names.length > MAX_BROWSERS ? names.length - (MAX_BROWSERS - 1) : 0;
  shownNames = hiddenCount ? names.slice(0, MAX_BROWSERS - 1) : names;

  for (let index = 0; index < MAX_BROWSERS; index++) {
    const y = 78 + index * 48;
    if (!browserSlots[index]) {
      const slot = {
        http: svg('path', { class: 'edge short', 'marker-end': 'url(#arrow-short)' }),
        ws: svg('path', { class: 'edge live', 'marker-end': 'url(#arrow-live)' }),
        box: svg('g', { class: 'node' }),
        name: svg('text', { class: 'name', x: 90, y: y + 5 }),
      };
      slot.box.append(svg('rect', { x: 20, y: y - 20, width: 140, height: 40, rx: 10 }), slot.name);
      $('browser-edges').append(slot.http, slot.ws);
      $('browsers').append(slot.box);
      browserSlots[index] = slot;
    }

    const slot = browserSlots[index];
    const name = shownNames[index];
    const display = name === undefined ? 'none' : '';
    for (const element of [slot.http, slot.ws, slot.box]) element.style.display = display;
    if (name === undefined) continue;
    // html 쪽 끝점을 브라우저 칸과 같은 위아래 순서로 배치 (선끼리 교차 방지)
    const htmlY = 90 + (2 * index - (2 * shownNames.length - 1) / 2) * 8;
    slot.http.setAttribute('d', `M160,${y - 6} L278,${htmlY}`);
    slot.ws.setAttribute('d', `M280,${htmlY + 8} L162,${y + 6}`);
    const short = name.length > 7 ? `${name.slice(0, 6)}…` : name;
    slot.name.textContent = joined && index === 0 ? `${short} (나)` : short;
  }

  $('browser-more').textContent = hiddenCount ? `외 ${hiddenCount}명` : '';
  $('browser-more').setAttribute('y', 78 + (MAX_BROWSERS - 1) * 48 + 5);
}

/**
 * 점이 php에 머무는 동안 그 요청을 맡은 워커 칸을 일하는 중으로 표시
 */
function setWorking(php, change) {
  workerTotal = php.total;
  if (!pidSlots.includes(php.pid)) {
    if (pidSlots.length >= workerTotal) pidSlots.shift();
    pidSlots.push(php.pid);
  }
  working.set(php.pid, (working.get(php.pid) ?? 0) + change);
  showWorkers();
}

function showWorkers() {
  const left = 610 - (workerTotal * 22 - 6) / 2;
  const busy = pidSlots.filter((pid) => working.get(pid) > 0);
  const slots = Array.from({ length: workerTotal }, (_, index) => {
    const state = busy.includes(pidSlots[index]) ? ' current' : '';
    return svg('rect', { class: `worker${state}`, x: left + index * 22, y: 80, width: 16, height: 16, rx: 3 });
  });
  $('php-workers').replaceChildren(...slots);

  let info = `${workerTotal}개 모두 쉬는 중`;
  if (busy.length === 1) info = `pid ${busy[0]} 일하는 중`;
  if (busy.length > 1) info = `${busy.length}개 일하는 중`;
  $('php-info').textContent = info;
}

function setCaption(where, text) {
  $('caption-where').textContent = where;
  $('caption-text').textContent = text;
}

function svg(tag, attributes) {
  const element = document.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  return element;
}

showBrowsers(['입장 전']);
showWorkers();
