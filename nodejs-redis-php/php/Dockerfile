FROM php:8.3-fpm-alpine

RUN apk add --no-cache --virtual .build-deps $PHPIZE_DEPS \
    && pecl install redis \
    && docker-php-ext-enable redis \
    && apk del .build-deps

RUN mv "$PHP_INI_DIR/php.ini-production" "$PHP_INI_DIR/php.ini"

# 기본 www.conf 설정 덮어쓰기 (zz 접두사로 나중에 로드)
COPY pool.conf /usr/local/etc/php-fpm.d/zz-pool.conf
COPY send.php /var/www/html/send.php
