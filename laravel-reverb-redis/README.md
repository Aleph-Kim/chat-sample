# Chat Sample (Laravel Reverb)

Node.js 대신 Laravel Reverb가 웹소켓을 맡는 채팅 샘플 (Reverb 2대와 Redis로 확장)

오래 유지되는 웹소켓 연결은 Reverb 두 대가 나눠 맡고, Laravel(PHP-FPM)은 메시지 검증과 방송 요청 후 바로 응답. Reverb끼리 Redis로 메시지를 주고받아 어느 서버에 연결된 브라우저든 같은 메시지 수신. 화면은 `nodejs-redis-php` 샘플과 같고, 컨테이너 연결도는 이 구조에 맞게 새로 구성

## 메시지 흐름

| 단계 | 구간 | 방식 | 연결 |
| --- | --- | --- | --- |
| 1 | 브라우저에서 html (nginx) | HTTP `POST /api/send` | 보낼 때만 |
| 2 | html에서 php (FPM) | FastCGI | 보낼 때만 |
| 3 | php에서 html 내부 포트 8080 | HTTP 방송 요청 (`ShouldBroadcastNow`) | 보낼 때만 |
| 4 | html에서 reverb-1 또는 reverb-2 | 3단계 요청을 nginx가 번갈아 전달 | 보낼 때만 |
| 5 | 받은 reverb에서 redis | `reverb` 채널 PUBLISH | 계속 연결 |
| 6 | redis에서 reverb-1, reverb-2 | SUBSCRIBE | 계속 연결 |
| 7 | 각 reverb에서 html을 거쳐 브라우저 | 웹소켓 `/app` (Laravel Echo) | 계속 연결 |

- 큐 없이 요청 안에서 방송, php 워커는 4단계에서 reverb가 응답할 때까지 점유 (화면에 나오는 방송 요청 전까지의 처리 시간은 약 3~5ms)
- 받은 reverb도 바로 보내지 않고 6단계에서 redis로 다시 받아 자기에게 연결된 브라우저에 전달
- 입장할 때 Echo가 `/broadcasting/auth`로 입장 허가 요청 (php가 서명과 접속자 정보 생성)
- 접속자 목록은 presence 채널로 두 서버의 접속자를 합쳐서 전달
- 보낸 사람에게도 7단계로 메시지 전달. 화면은 전송할 때 흐리게 먼저 표시하고 도착 시 진하게 변경

## 구조

```
laravel-reverb-redis/
├── docker-compose.yml   컨테이너 5개 정의 (html, php, reverb-1, reverb-2, redis)
├── Dockerfile           화면 빌드(node), php 이미지, nginx 이미지를 단계별로 생성
├── html/nginx.conf      /app은 reverb 두 대에 번갈아, /build는 직접 응답, 나머지는 php로 전달, 내부 포트 8080은 방송 요청 전달
├── php/pool.conf        FPM 워커 5개 고정
└── laravel/             Laravel 13 앱 (php, reverb-1, reverb-2가 같은 이미지 사용)
    ├── app/Events/ChatMessageSent.php                  방의 presence 채널로 방송하는 메시지
    ├── app/Http/Controllers/SendMessageController.php  입력값 검증 후 방송 요청
    ├── app/Providers/AppServiceProvider.php            로그인 없는 입장 허가, 브라우저별 연결 서버 기록
    ├── config/auth.php                                 입장 허가용 chat 가드
    ├── config/broadcasting.php                         방송 요청 대기 1초 제한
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

## 화면의 연결도

| 표시 | 의미 |
| --- | --- |
| 보라 실선 | 계속 유지되는 연결 (웹소켓, Redis 발행과 구독) |
| 회색 점선 | 보낼 때만 잠깐 쓰는 연결 (HTTP 전송과 방송 요청, FastCGI) |
| 빨간 점 | 이동 중인 메시지 |
| 속이 빈 점 | reverb 두 대 중 한 대로만 가는 메시지 (어느 쪽인지는 화면에서 알 수 없음) |
| php 칸의 네모 | FPM 워커 (빨강은 일하는 중) |
| 브라우저 칸의 둘째 줄 | 그 브라우저가 연결된 reverb 서버 |
| reverb 칸의 인원 | 이 방에서 그 서버에 연결된 사람 수 |

- 연결도는 실제 처리 시간(수 ms)을 단계당 0.7초로 늘려 재생
- 워커 번호(pid)와 처리 시간은 메시지에 실려 온 실제 값, 내가 보낸 메시지는 보내고 받기까지 실제로 걸린 시간도 표시
- 방송 요청을 받은 reverb는 메시지에 실려 오지 않아 4, 5단계는 두 길을 속이 빈 점으로 함께 표시
- 채팅 목록은 연결도의 점이 브라우저 칸에 도착할 때 반영

## 장애 시 동작

| 상황 | 동작 |
| --- | --- |
| reverb 한 대 중지 | 전송은 계속 성공 (꺼진 서버로 간 요청만 0.5초 늦게 남은 서버로 전달). 그 서버에 연결된 브라우저는 약 2초 안에 남은 서버로 재연결 |
| redis 중지 | reverb 두 대가 약 5초 안에 종료되고 Docker가 다시 시작. redis가 돌아오면 몇 초 안에 자동 복구 |
| php 중지 | 페이지 열기와 전송은 2초 뒤 504 응답 (화면에 "서버에 연결할 수 없습니다" 표시) |
| 컨테이너 재생성으로 IP 변경 | nginx가 10초마다 Docker DNS 재조회 |

- reverb 재연결 사이에 보낸 메시지는 그 브라우저에 전달 안 됨
- redis 중지 중에는 입장 500, 전송 503 응답. 200 응답을 받고도 전달 안 되는 메시지 있음 (php는 reverb가 요청을 받은 것까지 확인)
- reverb는 5초마다 캐시(redis)에서 재시작 신호를 확인하고, 실패하면 오류 기록 없이 종료 코드 0으로 꺼짐. 그래서 `docker-compose.yml`에 `restart: unless-stopped` 설정

## 제한

- 메시지 미저장 (나중에 입장한 사람은 이전 메시지 확인 불가)
- 인증 없음 (닉네임과 화면 id를 입력값 그대로 사용)
- reverb 2대 기준 (nginx 설정과 화면 연결도가 두 대에 맞춰져 있음)
- 브라우저별 연결 서버 표시는 연결도용 코드 (연결 직후 reverb가 서버 이름을 캐시에 저장하고 입장 허가 때 php가 조회)
- APP_KEY와 Reverb 앱 키는 `docker-compose.yml`의 샘플 고정값
