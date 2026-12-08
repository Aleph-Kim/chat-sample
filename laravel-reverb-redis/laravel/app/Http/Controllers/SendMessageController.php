<?php

namespace App\Http\Controllers;

use App\Events\ChatMessageSent;
use Illuminate\Broadcasting\BroadcastException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Validator;

class SendMessageController extends Controller
{
    public function __invoke(Request $request): JsonResponse
    {
        $input = Validator::make($request->all(), [
            'room' => ['required', 'string', 'regex:/^[A-Za-z0-9_-]{1,32}$/'],
            'clientId' => ['required', 'string', 'regex:/^[A-Za-z0-9-]{1,36}$/'],
            'nickname' => ['required', 'string', 'max:20'],
            'text' => ['required', 'string', 'max:500'],
        ], [
            'room' => '방 이름은 영문, 숫자, 밑줄(_), 하이픈(-)으로 32자까지 입력해 주세요',
            'clientId' => '보낸 화면 정보가 올바르지 않습니다',
            'nickname' => '닉네임은 1~20자로 입력해 주세요',
            'text' => '메시지는 1~500자로 입력해 주세요',
        ])->stopOnFirstFailure()->validate();

        $fpm = fpm_get_status();

        // 큐 없이 이 요청 안에서 reverb에 방송 요청 (웹소켓 전달은 reverb가 처리)
        try {
            broadcast(new ChatMessageSent(
                room: $input['room'],
                nickname: $input['nickname'],
                text: $input['text'],
                sentAt: now()->toAtomString(),
                // 보낸 화면이 돌아온 자기 메시지를 구분하는 값 (보낸 화면은 전송 즉시 먼저 표시)
                clientId: $input['clientId'],
                // 화면 연결도에 보여줄 처리 워커와 그 순간의 FPM 사용 현황 (busy는 이 요청 포함, ms는 방송 요청 전까지)
                php: [
                    'pid' => getmypid(),
                    'busy' => $fpm['active-processes'],
                    'total' => $fpm['total-processes'],
                    'ms' => round((microtime(true) - $request->server('REQUEST_TIME_FLOAT')) * 1000, 2),
                ],
            ));
        } catch (BroadcastException $e) {
            report($e);

            return response()->json(['message' => '실시간 서버에 연결할 수 없습니다'], 503);
        }

        return response()->json(['ok' => true]);
    }
}
