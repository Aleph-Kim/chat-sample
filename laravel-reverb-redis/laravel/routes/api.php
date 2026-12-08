<?php

use App\Http\Controllers\SendMessageController;
use Illuminate\Support\Facades\Route;

Route::post('/send', SendMessageController::class);
