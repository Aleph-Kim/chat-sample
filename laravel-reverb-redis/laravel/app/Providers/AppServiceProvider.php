<?php

namespace App\Providers;

use Illuminate\Auth\GenericUser;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Validator;
use Illuminate\Support\ServiceProvider;
use Laravel\Reverb\Events\MessageSent;

class AppServiceProvider extends ServiceProvider
{
    /**
     * Register any application services.
     */
    public function register(): void
    {
        //
    }

    /**
     * Bootstrap any application services.
     */
    public function boot(): void
    {
        // presence 채널 입장용 접속자 생성, 로그인 없이 화면이 보낸 닉네임과 화면 id 사용
        Auth::viaRequest('chat', function (Request $request) {
            $valid = Validator::make($request->all(), [
                'nickname' => ['required', 'string', 'max:20'],
                'clientId' => ['required', 'string', 'regex:/^[A-Za-z0-9-]{1,36}$/'],
            ])->passes();

            return $valid
                ? new GenericUser(['id' => $request->input('clientId'), 'name' => $request->input('nickname')])
                : null;
        });

        // 연결 직후 socket_id와 reverb 서버 이름 저장 (화면 연결도의 브라우저별 서버 표시용, 입장 허가 때 php가 조회)
        Event::listen(function (MessageSent $event) {
            if (str_starts_with($event->message, '{"event":"pusher:connection_established"')) {
                Cache::put('reverb-server:'.$event->connection->id(), gethostname(), now()->addMinutes(10));
            }
        });
    }
}
