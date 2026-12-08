# Chat Sample

PHP-FPM 워커를 오래 붙잡지 않는 웹소켓 채팅 샘플

오래 유지되는 웹소켓 연결은 Node.js가 맡고, PHP는 메시지 검증과 Redis 발행 후 바로 응답. 화면의 컨테이너 연결도에서 메시지가 거쳐 가는 길과 일하는 FPM 워커 확인 가능

## 메시지 흐름

| 단계 | 구간 | 방식 | 연결 |
| --- | --- | --- | --- |
| 1 | 브라우저에서 html (nginx) | HTTP `POST /api/send` | 보낼 때만 |
| 2 | html에서 php (FPM) | FastCGI | 보낼 때만 |
| 3 | php에서 redis | `chat` 채널 PUBLISH | 보낼 때만 |
| 4 | redis에서 nodejs | SUBSCRIBE | 계속 연결 |
| 5 | nodejs에서 html을 거쳐 브라우저 | 웹소켓 `/ws` | 계속 연결 |

- php 워커는 3단계까지 처리 후 반납 (요청당 약 1ms)
- 웹소켓은 받기 전용, 보내기는 항상 `/api/send`
- 보낸 사람에게도 5단계로 메시지 전달. 화면은 전송 즉시 흐리게 먼저 표시하고 도착 시 진하게 변경

## 구조

```
nodejs-redis-php/
├── docker-compose.yml      컨테이너 4개 정의 (html, php, nodejs, redis)
├── html/
│   ├── nginx.conf          /api/send는 php로, /ws는 nodejs로 전달
│   └── public/
│       ├── index.html      채팅 화면과 컨테이너 연결도 (SVG)
│       └── app.js          웹소켓 수신, 전송, 연결도 재생
├── php/
│   ├── Dockerfile          PHP 8.3 FPM, phpredis 설치
│   ├── pool.conf           워커 5개 고정
│   └── send.php            입력값 검증 후 Redis 발행
└── nodejs/
    ├── Dockerfile          Node.js 22
    └── server.js           Redis 구독, 방별 웹소켓 전달, 접속자 목록 알림
```

## 실행

```bash
docker compose up -d --build
```

- 접속 주소는 http://localhost:8080
- 탭을 여러 개 열어 같은 방에 입장하면 서로 대화 가능
- `html/nginx.conf` 수정 후에는 `docker compose restart html` 필요 (파일 하나만 마운트해 수정 내용이 자동 반영되지 않음)

## 화면의 연결도

| 표시 | 의미 |
| --- | --- |
| 보라 실선 | 계속 유지되는 연결 (웹소켓, Redis 구독) |
| 회색 점선 | 보낼 때만 잠깐 쓰는 연결 (HTTP, FastCGI, 발행) |
| 빨간 점 | 이동 중인 메시지 |
| php 칸의 네모 | FPM 워커 (빨강은 일하는 중) |

- 연결도는 실제 처리 시간(수 ms)을 단계당 0.7초로 늘려 재생
- 워커 번호(pid)와 처리 시간은 메시지에 실려 온 실제 값
- 채팅 목록은 연결도의 점이 브라우저 칸에 도착할 때 반영

## 장애 시 동작

| 상황 | 동작 |
| --- | --- |
| redis 중지 | 전송 시 503 응답 (연결 대기 1초 제한), 재시작 후 자동 복구 |
| nodejs 중지 | 전송 시 503 응답 (구독자 없음), 브라우저는 1초마다 재연결 |
| 컨테이너 재생성으로 IP 변경 | nginx가 10초마다 Docker DNS 재조회 |

## 제한

- 메시지 미저장 (나중에 입장한 사람은 이전 메시지 확인 불가)
- 인증 없음 (닉네임은 입력값 그대로 사용)
- nodejs 1대 기준
