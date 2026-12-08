# Chat Sample

같은 채팅 화면을 웹소켓 구조만 바꿔 만든 샘플 모음. 화면의 컨테이너 연결도로 메시지가 거쳐 가는 길 비교 가능

| 폴더 | 구조 | 접속 주소 |
| --- | --- | --- |
| [nodejs-redis-php](nodejs-redis-php/README.md) | nginx, PHP-FPM, Redis, Node.js 1대 | http://localhost:8080 |
| [laravel-reverb-redis](laravel-reverb-redis/README.md) | nginx, Laravel(PHP-FPM), Reverb (기본 1대, 숫자 1개로 조절), Redis, Laravel Echo | http://localhost:8081 |

## 실행

각 폴더에서 실행 (포트가 달라 두 샘플 동시 실행 가능)

```bash
cd laravel-reverb-redis
docker compose up -d --build
```

## 비교

| 항목 | nodejs-redis-php | laravel-reverb-redis |
| --- | --- | --- |
| 웹소켓 서버 | Node.js로 직접 작성 (`server.js`) | Laravel Reverb (Pusher 프로토콜) |
| 서버에서 실행하는 언어 | PHP, Node.js | PHP (Node.js는 화면 빌드에만 사용) |
| 화면의 받는 코드 | 브라우저 기본 WebSocket | Laravel Echo (pusher-js) |
| PHP가 메시지를 넘기는 곳 | Redis에 PUBLISH | Reverb에 HTTP 방송 요청 |
| Redis 역할 | PHP와 Node.js 사이 전달 | Reverb끼리 전달 (1대여도 같은 길), Laravel 캐시 |
| 웹소켓 서버 여러 대 | 1대 기준 (접속자 목록을 서버 메모리에 보관) | `.env`의 숫자 1개로 조절 (접속자 목록도 서버끼리 합침) |
| 방 입장 허가 | 없음 (방 이름 형식만 검사) | Laravel이 `/broadcasting/auth`에서 허가 (샘플은 닉네임과 방 이름 형식만 검사) |
| 전송 요청 시간 | 약 3ms | 약 6ms (Laravel 부팅 포함) |
| redis 장애 | 전송 503 응답, 복구 후 자동 정상화 | 전송은 200 응답이지만 메시지 유실, 복구 후 자동 정상화 |

- 전송 요청 시간은 이 컴퓨터에서 curl로 30번 보낸 중간값 (php 워커가 일하는 시간 포함)
- 자세한 흐름과 장애 시 동작은 각 폴더의 README 참고
