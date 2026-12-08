# Chat Sample (Laravel Reverb)

Node.js 대신 Laravel Reverb가 웹소켓을 맡는 채팅 샘플 (Reverb 서버 수는 숫자 1개로 조절, 기본 1대)

오래 유지되는 웹소켓 연결은 Reverb가 맡고, Laravel(PHP-FPM)은 메시지 검증과 방송 요청 후 바로 응답. Reverb는 받은 메시지를 Redis를 거쳐 전달해서, 서버를 여러 대로 늘려도 어느 서버에 연결된 브라우저든 같은 메시지 수신. 화면은 `nodejs-redis-php` 샘플과 같고, 컨테이너 연결도는 이 구조에 맞게 새로 구성

## 메시지 흐름

| 단계 | 구간 | 방식 | 연결 |
| --- | --- | --- | --- |
| 1 | 브라우저에서 html (nginx) | HTTP `POST /api/send` | 보낼 때만 |
| 2 | html에서 php (FPM) | FastCGI | 보낼 때만 |
| 3 | php에서 reverb | HTTP 방송 요청 (`ShouldBroadcastNow`) | 보낼 때만 |
| 4 | 받은 reverb에서 redis | `reverb` 채널 PUBLISH | 계속 연결 |
| 5 | redis에서 모든 reverb | SUBSCRIBE | 계속 연결 |
| 6 | 각 reverb에서 html을 거쳐 브라우저 | 웹소켓 `/app` (Laravel Echo) | 계속 연결 |

- 큐 없이 요청 안에서 방송, php 워커는 3단계에서 reverb가 응답할 때까지 점유 (화면에 나오는 방송 요청 전까지의 처리 시간은 약 3~5ms)
- reverb가 여러 대면 3단계 요청은 그중 한 대가 받음
- 받은 reverb도 바로 보내지 않고 5단계에서 redis로 다시 받아 자기에게 연결된 브라우저에 전달. 1대일 때도 같은 길이라 서버 수를 바꿔도 다른 설정 변경 불필요
- 입장할 때 Echo가 `/broadcasting/auth`로 입장 허가 요청 (php가 서명과 접속자 정보 생성)
- 접속자 목록은 presence 채널로 모든 서버의 접속자를 합쳐서 전달
- 보낸 사람에게도 6단계로 메시지 전달. 화면은 전송할 때 흐리게 먼저 표시하고 도착 시 진하게 변경

## 구조

```
laravel-reverb-redis/
├── .env.example         reverb 서버 수 예시 (.env로 복사해서 사용, .env가 없으면 1대)
├── docker-compose.yml   컨테이너 정의 (html, php, reverb, redis), reverb는 .env의 수만큼 생성
├── Dockerfile           화면 빌드(node), php 이미지, nginx 이미지를 단계별로 생성
├── html/nginx.conf      /app은 reverb 전체에 번갈아, /build는 직접 응답, 나머지는 php로 전달
├── php/pool.conf        FPM 워커 5개 고정
└── laravel/             Laravel 13 앱 (php와 reverb가 같은 이미지 사용)
    ├── app/Events/ChatMessageSent.php                  방의 presence 채널로 방송하는 메시지
    ├── app/Http/Controllers/SendMessageController.php  입력값 검증 후 방송 요청
    ├── app/Providers/AppServiceProvider.php            로그인 없는 입장 허가, 브라우저별 연결 서버 기록
    ├── config/auth.php                                 입장 허가용 chat 가드
    ├── config/broadcasting.php                         방송 요청 대기 1초 제한, 연결도에 그릴 서버 수
    ├── routes/api.php                                  POST /api/send
    ├── routes/channels.php                             방 입장 허가와 접속자 정보 (닉네임, 연결 서버)
    ├── resources/views/chat.blade.php                  채팅 화면과 컨테이너 연결도 (SVG)
    ├── resources/js/echo.js                            Laravel Echo로 Reverb 연결
    └── resources/js/app.js                             수신, 전송, 연결도 재생
```

## 실행

```bash
docker compose up -d --build
```

- 접속 주소는 http://localhost:8081 (기존 샘플의 8080과 동시 실행 가능)
- 탭을 여러 개 열어 같은 방에 입장하면 서로 대화 가능, 브라우저 칸의 둘째 줄에 각 탭이 연결된 reverb 서버 표시
- `laravel/`나 `html/nginx.conf` 수정 후에는 `docker compose up -d --build` 다시 실행 필요 (이미지 안에 복사해 넣어 수정 내용이 자동 반영되지 않음)

## reverb 서버 수 바꾸기

1. `.env.example`을 `.env`로 복사 (`cp .env.example .env`)
2. `.env`의 `REVERB_SERVERS` 값 변경 (예: `REVERB_SERVERS=3`)
3. `docker compose up -d` 실행 (이미지 다시 빌드 불필요)
4. 페이지 새로고침

- 컨테이너 이름 끝 번호가 화면의 reverb 번호 (`laravel-reverb-redis-reverb-1`부터)
- nginx는 10초마다 reverb 주소를 다시 조회해서 재시작 없이 새 서버에도 접속 배정

## 화면의 연결도

| 표시 | 의미 |
| --- | --- |
| 보라 실선 | 계속 유지되는 연결 (웹소켓, Redis 발행과 구독) |
| 회색 점선 | 보낼 때만 잠깐 쓰는 연결 (HTTP 전송과 방송 요청, FastCGI) |
| 빨간 점 | 이동 중인 메시지 |
| php 칸의 네모 | FPM 워커 (빨강은 일하는 중) |
| reverb 묶음 안의 칸 | `REVERB_SERVERS` 수만큼 그린 reverb 서버, 칸의 인원은 이 방에서 그 서버에 연결된 사람 수 |
| 브라우저 칸의 둘째 줄 | 그 브라우저가 연결된 reverb 서버 |

- 연결도는 실제 처리 시간(수 ms)을 단계당 0.7초로 늘려 재생
- 워커 번호(pid)와 처리 시간은 메시지에 실려 온 실제 값, 내가 보낸 메시지는 보내고 받기까지 실제로 걸린 시간도 표시
- reverb 쪽 연결선은 묶음 상자에 연결 (방송 요청을 받은 서버가 메시지에 실려 오지 않아 서버 칸까지는 표시 안 함)
- 채팅 목록은 연결도의 점이 브라우저 칸에 도착할 때 반영

## 장애 시 동작

| 상황 | 동작 |
| --- | --- |
| reverb 중지 (1대 구성) | 전송은 바로 503 응답 (화면에 "실시간 서버에 연결할 수 없습니다" 표시). 탭은 재연결을 계속 시도하다 reverb가 다시 켜지면 몇 초 안에 재연결 |
| reverb 한 대 중지 (2대 이상) | 전송은 계속 성공. 그 서버에 연결된 탭은 1초 안에 남은 서버로 재연결 |
| reverb 재생성 (1대 구성) | 전송 503이 한 번 정도 나고, 탭은 1초 안에 재연결 |
| redis 중지 | 전송은 200 응답이지만 메시지 전달 안 됨. reverb가 한 번 꺼지고 Docker가 다시 시작, 탭은 1초마다 재연결 반복. redis가 돌아오면 1초 안에 복구 |
| php 중지 | 페이지 열기와 전송 실패 (502 또는 504 응답, 화면에 "서버에 연결할 수 없습니다" 표시) |
| 컨테이너 재생성으로 IP 변경 | nginx가 10초마다 Docker DNS 재조회 |

- 탭이 재연결되기 전에 보낸 메시지는 그 탭에 전달 안 됨
- redis 중지 중 탭이 계속 끊기는 원인은 샘플의 브라우저별 서버 기록 코드 (연결 직후 캐시(redis) 저장에 실패하면 reverb가 연결을 끊음)
- reverb는 5초마다 캐시(redis)에서 재시작 신호를 확인하고, 실패하면 오류 기록 없이 종료 코드 0으로 꺼짐. 그래서 `docker-compose.yml`에 `restart: unless-stopped` 설정

## 제한

- 메시지 미저장 (나중에 입장한 사람은 이전 메시지 확인 불가)
- 인증 없음 (닉네임과 화면 id를 입력값 그대로 사용)
- 화면 연결도는 reverb 4대까지 맞춰 그림 (그보다 많으면 서버 칸이 좁아짐)
- 브라우저별 연결 서버 표시는 연결도용 코드 (연결 직후 reverb가 Docker DNS에서 찾은 자기 컨테이너 번호를 캐시에 저장하고 입장 허가 때 php가 조회)
- APP_KEY와 Reverb 앱 키는 `docker-compose.yml`의 샘플 고정값
