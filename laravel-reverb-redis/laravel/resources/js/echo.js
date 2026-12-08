import Echo from 'laravel-echo';
import Pusher from 'pusher-js';

/**
 * 입장할 때 Reverb에 웹소켓 연결 (주소는 현재 페이지 기준, reverb가 여러 대면 html의 nginx가 번갈아 배정)
 */
export function connectEcho(params) {
    return new Echo({
        broadcaster: 'reverb',
        Pusher,
        key: document.querySelector('meta[name="reverb-key"]').content,
        wsHost: location.hostname,
        wsPort: location.port || 80,
        wssPort: location.port || 443,
        forceTLS: location.protocol === 'https:',
        enabledTransports: ['ws', 'wss'],
        // presence 채널 입장 허가 요청(/broadcasting/auth)에 함께 보낼 닉네임과 화면 id (로그인 없는 샘플)
        auth: { params },
    });
}
