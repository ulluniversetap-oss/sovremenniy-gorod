#!/bin/bash
# Настройка входа в админку по логину и паролю (запускать на сервере под root):
#   bash /var/www/site/server/admin-login.sh          — задать логин/пароль
#   bash /var/www/site/server/admin-login.sh --key    — ещё и заменить ключ GitHub
set -e
CONF=/etc/nginx/sites-enabled/site
KEY=/etc/nginx/admin-key.json
read -rp 'Логин: ' U
read -rsp 'Пароль: ' P; echo
[ -n "$U" ] && [ -n "$P" ] || { echo 'Логин и пароль не должны быть пустыми'; exit 1; }
if [ ! -s "$KEY" ] || [ "$1" = "--key" ]; then
  read -rsp 'Ключ GitHub (github_pat_…): ' T; echo
  [ -n "$T" ] || { echo 'Ключ пустой'; exit 1; }
  printf '{"token":"%s"}' "$T" > "$KEY"; unset T
fi
chmod 640 "$KEY"; chgrp www-data "$KEY"
B=$(printf '%s:%s' "$U" "$P" | base64 -w0); unset P
cp "$CONF" "/root/site.bak.$(date +%s)"
# убрать старые правила (браузерное окно пароля и прошлые варианты)
sed -i '/location = \/admin\.html {/d; /location = \/admin-key\.json {/d; /location \^~ \/server\//d' "$CONF"
sed -i -e "/listen 443/a\\    location = /admin-key.json { if (\$http_x_admin_auth != \"Basic $B\") { return 401; } alias $KEY; default_type application/json; add_header Cache-Control \"no-store\" always; }" -e "/listen 443/a\\    location ^~ /server/ { return 404; }" "$CONF"
nginx -t && systemctl reload nginx && echo LOGIN_OK
