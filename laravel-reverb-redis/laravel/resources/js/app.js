import { connectEcho } from './echo';

const $ = (id) => document.getElementById(id);
const SVG_NS = 'http://www.w3.org/2000/svg';
const STEP_MS = 700;
const SERVERS = ['reverb-1', 'reverb-2'];
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
let room;
let nickname;
let flowId = 0;
// pool.conf의 워커 수 (메시지를 받으면 실제 값으로 갱신)
let workerTotal = 5;
// 돌아온 내 메시지를 구분하는 값이자 presence 채널의 내 접속자 id (내 메시지는 전송 즉시 먼저 표시)
const clientId = crypto.randomUUID();
const MAX_BROWSERS = 7;
const browserSlots = [];
let members = [];
let shownMembers = [];
const highlightCount = { active: new Map(), maybe: new Map() };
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
 * 입장한 방의 presence 채널 구독, 끊기면 pusher-js가 다시 연결하고 다시 입장
 * 받기 전용 (보내기는 /api/send로 PHP를 거쳐 Reverb에 방송 요청)
 */
function connect() {
    const echo = connectEcho({ nickname, clientId });
    let connected = false;
    echo.connector.onConnectionChange((status) => {
        if (status === 'connected') {
            connected = true;
            setStatus(`${room} 방에 연결됨`);
            return;
        }
        if (!connected) return;
        connected = false;
        setStatus('연결이 끊겨 다시 연결하는 중');
        showBrowsers([{ name: '연결 끊김' }]);
        for (const server of SERVERS) $(`${server}-info`).textContent = '연결 확인 중';
    });

    echo.join(`chat.${room}`)
        .here((list) => setMembers(list))
        .joining((member) => setMembers([...members.filter(({ id }) => id !== member.id), member]))
        .leaving((member) => setMembers(members.filter(({ id }) => id !== member.id)))
        .listen('ChatMessageSent', (message) => {
            playFlow(message, message.clientId === clientId ? sending.shift() : null);
        })
        .error(() => setStatus('입장하지 못했어요. 닉네임과 방 이름을 확인해 주세요'));
}

/**
 * presence 채널 접속자 목록 반영 (첫 칸은 나, reverb 칸에는 서버별 이 방 접속자 수)
 */
function setMembers(list) {
    members = list;
    const me = members.find(({ id }) => id === clientId);
    showBrowsers([me, ...members.filter((member) => member !== me)].filter(Boolean), true);
    for (const server of SERVERS) {
        const count = members.filter((member) => member.server === server).length;
        $(`${server}-info`).textContent = `이 방 ${count}명 연결`;
    }
}

$('send').addEventListener('submit', async (event) => {
    event.preventDefault();
    const text = $('text').value;
    $('text').value = '';
    $('error').textContent = '';

    // 내 메시지는 흐리게 먼저 표시, 연결도의 점이 내 칸에 도착하면 진하게 변경
    const item = addMessage({ nickname, text, sentAt: new Date().toISOString() });
    item.classList.add('pending');
    const sent = { item, startedAt: performance.now() };
    sending.push(sent);
    const error = await send(text);
    // 전송 실패한 메시지는 실패로 표시하고 입력창에 복원 (그사이 새로 입력한 내용은 유지)
    if (error) {
        sending.splice(sending.indexOf(sent), 1);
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
        return (await response.json()).message;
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
async function playFlow(message, sent) {
    const id = ++flowId;
    const { php } = message;
    const say = (where, text) => {
        if (id === flowId) setCaption(where, text);
    };
    // 내 메시지는 보내고 받기까지 실제로 걸린 시간 표시 (같은 브라우저 시계로 측정)
    const roundTrip = sent ? Math.round(performance.now() - sent.startedAt) : null;
    const sender = browserSlots[shownMembers.findIndex((member) => member.id === message.clientId)];

    say(`① ${message.nickname}의 브라우저 → html`, 'HTTP로 메시지를 보내요 (POST /api/send)');
    if (sender) await travel(sender.http);
    say('② html → php', 'FastCGI로 넘겨요. 쉬고 있던 php 워커 하나가 이 일을 맡아요');
    await travel($('edge-fastcgi'));
    setWorking(php, 1);
    say('③ php → html', `워커(pid ${php.pid})가 내용을 검사하고 방송 요청을 보내요 (여기까지 ${php.ms}ms). 요청은 html의 내부 포트로 가요`);
    await travel($('edge-broadcast'));
    say('④ html → reverb-1 또는 reverb-2', 'nginx가 두 대에 번갈아 넘겨요. 이번에 어느 쪽으로 갔는지는 화면에서 알 수 없어서 속이 빈 점으로 보여줘요');
    await Promise.all([travel($('edge-api-1'), true), travel($('edge-api-2'), true)]);
    setWorking(php, -1);
    say('⑤ 받은 reverb → redis', '받은 reverb가 reverb 채널에 PUBLISH 하고 바로 응답해요. php는 응답을 받으면 워커를 돌려줘요');
    await Promise.all([travel($('edge-publish-1'), true), travel($('edge-publish-2'), true)]);
    say('⑥ redis → reverb-1, reverb-2', 'redis는 구독 중인 reverb 두 대 모두에 바로 전달해요 (받은 reverb 자신도 포함)');
    await Promise.all([travel($('edge-subscribe-1')), travel($('edge-subscribe-2'))]);
    const counts = SERVERS.map((server) => `${server} ${members.filter((member) => member.server === server).length}명`);
    say('⑦ reverb → html → 브라우저', `각 reverb가 자기에게 연결된 브라우저에만 웹소켓으로 보내요 (${counts.join(', ')}). html은 중계만 해요`);
    await Promise.all(SERVERS.map(async (server, index) => {
        const slots = browserSlots.filter((_, slotIndex) => shownMembers[slotIndex]?.server === server);
        if (slots.length === 0) return;
        await travel($(`edge-ws-${index + 1}`));
        await Promise.all(slots.map((slot) => travel(slot.ws)));
    }));
    // 점이 브라우저 칸에 도착한 때에 맞춰 채팅 목록에 반영
    if (message.clientId === clientId) sent?.item.classList.remove('pending');
    else addMessage(message);
    say('도착', roundTrip === null
        ? '그림은 보기 쉽게 천천히 보여준 거예요. 내가 보낸 메시지는 실제로 걸린 시간이 나와요'
        : `보내고 다시 받기까지 실제로는 ${roundTrip}ms 걸렸어요. 그림은 보기 쉽게 천천히 보여준 거예요`);
}

/**
 * 연결선을 따라 메시지 점 이동 (움직임 줄이기 설정이면 점 없이 선 색만 바꿈)
 * maybe는 둘 중 한 곳으로만 가지만 어느 쪽인지 모르는 구간 (속이 빈 점과 점선 강조)
 */
function travel(edge, maybe = false) {
    const length = edge.getTotalLength();
    const state = maybe ? 'maybe' : 'active';
    const count = highlightCount[state];
    const dot = svg('circle', { class: maybe ? 'dot maybe' : 'dot', r: 8 });
    count.set(edge, (count.get(edge) ?? 0) + 1);
    edge.classList.add(state);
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
            count.set(edge, count.get(edge) - 1);
            if (count.get(edge) === 0) edge.classList.remove(state);
            resolve();
        };
        requestAnimationFrame(frame);
    });
}

/**
 * 방 접속자마다 브라우저 칸 하나씩 표시 (첫 칸은 나, 칸이 모자라면 나머지는 인원 수로 표시)
 * 칸과 선은 한 번 만들어 재사용 (이동 중인 점이 지나는 선 유지)
 */
function showBrowsers(list, joined = false) {
    const hiddenCount = list.length > MAX_BROWSERS ? list.length - (MAX_BROWSERS - 1) : 0;
    shownMembers = hiddenCount ? list.slice(0, MAX_BROWSERS - 1) : list;

    for (let index = 0; index < MAX_BROWSERS; index++) {
        const y = 78 + index * 52;
        if (!browserSlots[index]) {
            const slot = {
                http: svg('path', { class: 'edge short', 'marker-end': 'url(#arrow-short)' }),
                ws: svg('path', { class: 'edge live', 'marker-end': 'url(#arrow-live)' }),
                box: svg('g', { class: 'node' }),
                name: svg('text', { class: 'name', x: 90, y: y - 2 }),
                server: svg('text', { class: 'hint', x: 90, y: y + 14 }),
            };
            slot.box.append(svg('rect', { x: 20, y: y - 22, width: 140, height: 44, rx: 10 }), slot.name, slot.server);
            $('browser-edges').append(slot.http, slot.ws);
            $('browsers').append(slot.box);
            browserSlots[index] = slot;
        }

        const slot = browserSlots[index];
        const member = shownMembers[index];
        const display = member === undefined ? 'none' : '';
        for (const element of [slot.http, slot.ws, slot.box]) element.style.display = display;
        if (member === undefined) continue;
        // html 쪽 끝점을 브라우저 칸과 같은 위아래 순서로 배치 (선끼리 교차 방지)
        const htmlY = 90 + (2 * index - (2 * shownMembers.length - 1) / 2) * 8;
        slot.http.setAttribute('d', `M160,${y - 6} L278,${htmlY}`);
        slot.ws.setAttribute('d', `M280,${htmlY + 8} L162,${y + 6}`);
        const short = member.name.length > 7 ? `${member.name.slice(0, 6)}…` : member.name;
        slot.name.textContent = joined && index === 0 ? `${short} (나)` : short;
        slot.server.textContent = member.server ?? '';
    }

    $('browser-more').textContent = hiddenCount ? `외 ${hiddenCount}명` : '';
    $('browser-more').setAttribute('y', 78 + (MAX_BROWSERS - 1) * 52 + 5);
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

showBrowsers([{ name: '입장 전' }]);
showWorkers();
