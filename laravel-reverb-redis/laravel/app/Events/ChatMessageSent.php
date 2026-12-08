<?php

namespace App\Events;

use Illuminate\Broadcasting\PresenceChannel;
use Illuminate\Contracts\Broadcasting\ShouldBroadcastNow;

class ChatMessageSent implements ShouldBroadcastNow
{
    public function __construct(
        public string $room,
        public string $nickname,
        public string $text,
        public string $sentAt,
        public string $clientId,
        public array $php,
    ) {}

    public function broadcastOn(): PresenceChannel
    {
        return new PresenceChannel('chat.'.$this->room);
    }
}
