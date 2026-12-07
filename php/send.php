<?php

header('Content-Type: application/json; charset=utf-8');

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    header('Allow: POST');
    respond(405, ['error' => 'POST 요청만 받습니다']);
}

$input = json_decode(file_get_contents('php://input'), true);
$room = field($input, 'room');
$nickname = field($input, 'nickname');
$text = field($input, 'text');
$clientId = field($input, 'clientId');

if (!preg_match('/^[A-Za-z0-9_-]{1,32}$/', $room)) {
    respond(422, ['error' => '방 이름은 영문, 숫자, 밑줄(_), 하이픈(-)으로 32자까지 입력해 주세요']);
}
if (!preg_match('/^[A-Za-z0-9-]{1,36}$/', $clientId)) {
    respond(422, ['error' => '보낸 화면 정보가 올바르지 않습니다']);
}
if ($nickname === '' || mb_strlen($nickname) > 20) {
    respond(422, ['error' => '닉네임은 1~20자로 입력해 주세요']);
}
if ($text === '' || mb_strlen($text) > 500) {
    respond(422, ['error' => '메시지는 1~500자로 입력해 주세요']);
}

$fpm = fpm_get_status();
$message = json_encode([
    'room' => $room,
    'nickname' => $nickname,
    'text' => $text,
    'sentAt' => gmdate(DATE_ATOM),
    // 보낸 화면이 돌아온 자기 메시지를 구분하는 값 (보낸 화면은 전송 즉시 먼저 표시)
    'clientId' => $clientId,
    // 화면 연결도에 보여줄 처리 워커와 그 순간의 FPM 사용 현황 (busy는 이 요청 포함)
    'php' => [
        'pid' => getmypid(),
        'busy' => $fpm['active-processes'],
        'total' => $fpm['total-processes'],
        'startedAt' => $_SERVER['REQUEST_TIME_FLOAT'] * 1000,
        'ms' => round((microtime(true) - $_SERVER['REQUEST_TIME_FLOAT']) * 1000, 2),
    ],
], JSON_UNESCAPED_UNICODE);

// 발행 후 바로 응답 (웹소켓 전달은 구독 중인 nodejs가 처리)
try {
    $redis = new Redis();
    // 대기 1초 제한 (Redis 장애 시 FPM 워커 장시간 점유 방지)
    $redis->connect('redis', 6379, timeout: 1, read_timeout: 1);
    $subscribers = $redis->publish('chat', $message);
} catch (RedisException $e) {
    error_log('Redis 발행 실패: ' . $e->getMessage());
    respond(503, ['error' => '메시지 서버에 연결할 수 없습니다']);
}

// 구독자(nodejs) 없음은 전달 실패로 처리 (저장소가 없어 메시지 유실)
if ($subscribers === 0) {
    respond(503, ['error' => '실시간 서버가 응답하지 않습니다']);
}

respond(200, ['ok' => true]);

function field(mixed $input, string $key): string
{
    return is_array($input) && is_string($input[$key] ?? null) ? trim($input[$key]) : '';
}

function respond(int $status, array $body): never
{
    http_response_code($status);
    echo json_encode($body, JSON_UNESCAPED_UNICODE);
    exit;
}
