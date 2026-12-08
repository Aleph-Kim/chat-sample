# 화면 빌드 (결과만 php와 html 이미지에 복사)
FROM node:22-alpine AS assets

WORKDIR /app
COPY laravel/package.json laravel/package-lock.json laravel/.npmrc ./
RUN npm ci
COPY laravel/vite.config.js ./
COPY laravel/resources ./resources
RUN npm run build

# php와 reverb-1, reverb-2가 같이 쓰는 Laravel 이미지
FROM php:8.3-fpm-alpine AS app

# pcntl은 reverb:start의 종료 신호 처리에 필요 (없으면 시작 실패)
RUN apk add --no-cache --virtual .build-deps $PHPIZE_DEPS \
    && pecl install redis \
    && docker-php-ext-install pcntl \
    && docker-php-ext-enable redis opcache \
    && apk del .build-deps

RUN mv "$PHP_INI_DIR/php.ini-production" "$PHP_INI_DIR/php.ini"

# 기본 www.conf 설정 덮어쓰기 (zz 접두사로 나중에 로드)
COPY php/pool.conf /usr/local/etc/php-fpm.d/zz-pool.conf
COPY --from=composer:2 /usr/bin/composer /usr/bin/composer

WORKDIR /var/www/html
COPY laravel/composer.json laravel/composer.lock ./
RUN composer install --no-dev --no-scripts --no-autoloader --no-interaction
COPY laravel/ ./
COPY --from=assets /app/public/build ./public/build
RUN composer dump-autoload --optimize --no-dev \
    && chown -R www-data:www-data storage bootstrap/cache

# html은 화면 빌드 결과만 직접 응답하고 나머지는 php와 reverb로 전달
FROM nginx:1.28-alpine AS web

COPY html/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=assets /app/public/build /var/www/html/public/build
COPY laravel/public/favicon.ico /var/www/html/public/
