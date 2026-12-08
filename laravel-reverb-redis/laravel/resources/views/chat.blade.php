<!doctype html>
<html lang="ko">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    {{-- Echo가 쓰는 Reverb 앱 키와 연결도에 그릴 서버 수 (빌드 시점이 아닌 실행 환경의 값 사용) --}}
    <meta name="reverb-key" content="{{ config('broadcasting.connections.reverb.key') }}">
    <meta name="reverb-servers" content="{{ config('broadcasting.connections.reverb.servers') }}">
    <title>채팅 샘플 (Laravel Reverb)</title>
    @vite(['resources/css/app.css', 'resources/js/app.js'])
</head>
<body>
    <h1>채팅 샘플 (Laravel Reverb)</h1>
    <main>
        <section aria-labelledby="chat-title">
            <h2 id="chat-title">채팅</h2>
            <form id="join">
                <input id="nickname" aria-label="닉네임" placeholder="닉네임" maxlength="20" required>
                <input id="room" aria-label="방 이름" placeholder="방 이름" value="lobby" pattern="[A-Za-z0-9_\-]{1,32}" title="영문, 숫자, 밑줄(_), 하이픈(-) 32자까지" required>
                <button>입장</button>
            </form>

            <p id="status" role="status"></p>
            <div id="messages" role="log"></div>

            <form id="send" hidden>
                <input id="text" aria-label="메시지" placeholder="메시지 입력" maxlength="500" autocomplete="off" required>
                <button>전송</button>
            </form>
            <p id="error" role="alert"></p>
        </section>

        <section aria-labelledby="diagram-title">
            <h2 id="diagram-title">컨테이너 연결도</h2>
            <p class="note">메시지를 보내면 실제로 거쳐 가는 길을 빨간 점으로 천천히 보여줘요. php 워커는 보낼 때만 잠깐 쓰이고, 웹소켓 연결은 reverb가 붙잡고 있어요.</p>

            <svg id="diagram" viewBox="0 0 700 500" role="img" aria-labelledby="diagram-title diagram-desc">
                <desc id="diagram-desc">브라우저가 html(nginx)에 HTTP로 메시지를 보내면 html은 FastCGI로 php에 넘깁니다. php는 reverb에 방송 요청을 보내고, 받은 reverb는 redis에 PUBLISH합니다. redis는 구독 중인 모든 reverb에 전달하고, 각 reverb는 자기에게 연결된 브라우저에 웹소켓으로 보냅니다.</desc>
                <defs>
                    <marker id="arrow-short" viewBox="0 0 10 10" refX="10" refY="5" markerUnits="userSpaceOnUse" markerWidth="11" markerHeight="11" orient="auto">
                        <path d="M0,0 L10,5 L0,10 z" fill="#a0a4ab"/>
                    </marker>
                    <marker id="arrow-live" viewBox="0 0 10 10" refX="10" refY="5" markerUnits="userSpaceOnUse" markerWidth="12" markerHeight="12" orient="auto">
                        <path d="M0,0 L10,5 L0,10 z" fill="#6b4eff"/>
                    </marker>
                    <marker id="arrow-active" viewBox="0 0 10 10" refX="10" refY="5" markerUnits="userSpaceOnUse" markerWidth="12" markerHeight="12" orient="auto">
                        <path d="M0,0 L10,5 L0,10 z" fill="#ff5a36"/>
                    </marker>
                </defs>

                <g id="browser-edges"></g>
                <path id="edge-fastcgi" class="edge short" d="M420,72 H538" marker-end="url(#arrow-short)"/>
                <path id="edge-broadcast" class="edge short" d="M660,152 V218" marker-end="url(#arrow-short)"/>
                <path id="edge-ws" class="edge live" d="M300,220 V152" marker-end="url(#arrow-live)"/>
                <path id="edge-publish" class="edge live" d="M660,342 V445 H552" marker-end="url(#arrow-live)"/>
                <path id="edge-subscribe" class="edge live" d="M408,445 H300 V342" marker-end="url(#arrow-live)"/>

                <text class="hint" x="220" y="14">점선은 HTTP (보낼 때만)</text>
                <text class="hint" x="220" y="28">실선은 웹소켓 (계속 연결)</text>
                <text class="label" x="480" y="62">FastCGI</text>
                <text class="hint" x="480" y="90">보낼 때만</text>
                <text class="label start" x="310" y="184">웹소켓</text>
                <text class="hint start" x="310" y="198">계속 연결</text>
                <text class="label end" x="650" y="184">방송 요청</text>
                <text class="hint end" x="650" y="198">보낼 때만</text>
                <text class="label end" x="650" y="382">PUBLISH</text>
                <text class="hint end" x="650" y="396">받은 서버가 발행</text>
                <text class="label start" x="310" y="382">SUBSCRIBE</text>
                <text class="hint start" x="310" y="396">모든 서버가 구독</text>

                <text class="title" x="90" y="40">브라우저</text>
                <g id="browsers"></g>
                <text id="browser-more" class="small" x="90"></text>
                <g class="node">
                    <rect x="280" y="30" width="140" height="120" rx="14"/>
                    <text class="title" x="350" y="62">html (nginx)</text>
                    <text class="small" x="350" y="92">/api/send → php</text>
                    <text class="small" x="350" y="116">/app → reverb</text>
                </g>
                <g class="node">
                    <rect x="540" y="30" width="140" height="120" rx="14"/>
                    <text class="title" x="610" y="66">php (FPM)</text>
                    <g id="php-workers"></g>
                    <text id="php-info" class="small" x="610" y="124"></text>
                </g>
                <g class="group">
                    <rect x="270" y="220" width="420" height="120" rx="14"/>
                    <text id="reverb-title" class="title" x="480" y="244">reverb</text>
                    <g id="reverb-servers"></g>
                </g>
                <g class="node">
                    <rect x="410" y="400" width="140" height="90" rx="14"/>
                    <text class="title" x="480" y="432">redis</text>
                    <text class="small" x="480" y="458">reverb 채널</text>
                    <text class="small" x="480" y="478">모든 reverb에 전달</text>
                </g>

                <g id="dots"></g>
            </svg>

            <p id="caption" aria-live="polite"><b id="caption-where">대기 중</b><span id="caption-text">메시지를 보내면 여기에 단계별 설명이 나와요</span></p>

            <ul class="legend">
                <li><svg width="34" height="10" aria-hidden="true"><line class="edge live" x1="0" y1="5" x2="34" y2="5"/></svg>계속 연결되어 있음</li>
                <li><svg width="34" height="10" aria-hidden="true"><line class="edge short" x1="0" y1="5" x2="34" y2="5"/></svg>보낼 때만 잠깐 연결</li>
                <li><svg width="16" height="16" aria-hidden="true"><circle class="dot" cx="8" cy="8" r="6"/></svg>이동 중인 메시지</li>
                <li><svg width="14" height="14" aria-hidden="true"><rect class="worker current" width="14" height="14" rx="3"/></svg>일하는 php 워커</li>
            </ul>
        </section>
    </main>
</body>
</html>
