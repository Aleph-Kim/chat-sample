<?php

use Illuminate\Auth\GenericUser;
use Illuminate\Support\Facades\Broadcast;
use Illuminate\Support\Facades\Cache;

Broadcast::channel('chat.{room}', function (GenericUser $user, string $room) {
    if (! preg_match('/^[A-Za-z0-9_-]{1,32}$/', $room)) {
        return false;
    }

    return [
        'id' => $user->id,
        'name' => $user->name,
        // 화면 연결도에 표시할 이 브라우저의 연결 서버 (연결 시 reverb가 저장한 값)
        'server' => Cache::get('reverb-server:'.request('socket_id')),
    ];
}, ['guards' => ['chat']]);
