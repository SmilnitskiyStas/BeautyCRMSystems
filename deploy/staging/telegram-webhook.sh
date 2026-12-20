#!/usr/bin/env bash
# Підключає Telegram-вебхук на staging. Секрет вебхука генерує лише сервер (клієнтський webhookSecret = 422), тож скрипт:
# 1) входить власником, 2) повторно зберігає токен у каналі Telegram (PUT /api/beauty/channels/{id}) - сервер генерує секрет
# і сам викликає setWebhook, 3) показує стан getWebhookInfo (без токена).
# Потрібно в api.env: Channels__Telegram__WebhookBaseUrl=https://beauty.<DOMAIN> (без нього сервер setWebhook не викликає).
# Запуск людиною на сервері: cd /opt/beauty_staging/deploy && ./telegram-webhook.sh
# Токен бота й пароль власника не друкуються і не потрапляють в аргументи процесів.
set -euo pipefail
umask 077

API="http://127.0.0.1:${BEAUTY_API_PORT:-5200}"
PUBLIC="${PUBLIC_ORIGIN:-https://beauty.agrusystems.pp.ua}"
command -v python3 >/dev/null || { echo "Потрібен python3"; exit 1; }

read -r -p "Код бізнесу (slug) [beauty-staging]: " T_SLUG; T_SLUG="${T_SLUG:-beauty-staging}"
read -r -p "Пошта власника: " T_EMAIL
read -rs -p "Пароль власника: " T_PW; echo
read -rs -p "Токен Telegram-бота (з BotFather): " TG_TOKEN; echo

TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
export T_SLUG T_EMAIL T_PW TMP

# 1. Вхід
python3 -c 'import json,os;e=os.environ;print(json.dumps({"tenant":e["T_SLUG"],"email":e["T_EMAIL"],"password":e["T_PW"]}))' > "$TMP/login.json"
unset T_PW
CODE="$(curl -sS -o "$TMP/login.out" -w '%{http_code}' -X POST "$API/api/auth/login" -H 'Content-Type: application/json' --data-binary @"$TMP/login.json")"
rm -f "$TMP/login.json"
[ "$CODE" = 200 ] || { echo "Вхід не вдався (HTTP $CODE)"; exit 1; }
ACCESS="$(python3 -c "import json;print(json.load(open('$TMP/login.out'))['accessToken'])")"
rm -f "$TMP/login.out"
AUTH() { printf 'header = "Authorization: Bearer %s"\n' "$ACCESS"; }

# 2. Знайти канал Telegram
curl -sS -o "$TMP/channels.json" -K <(AUTH) "$API/api/beauty/channels"
CHANNEL_ID="$(python3 - <<'PY'
import json, os
rows = json.load(open(os.environ["TMP"] + "/channels.json"))
r = next((x for x in rows if x.get("type") == "telegram"), None)
print(r["id"] if r else "")
PY
)"
[ -n "$CHANNEL_ID" ] || { echo "Канал Telegram не знайдено: спершу натисніть «Підключити Telegram» у застосунку."; exit 1; }

# 3. Токен -> канал: секрет і setWebhook на боці сервера
export TG_TOKEN CHANNEL_ID
python3 - <<'PY' > "$TMP/put.json"
import json, os
rows = json.load(open(os.environ["TMP"] + "/channels.json"))
r = next(x for x in rows if x.get("id") == os.environ["CHANNEL_ID"])
print(json.dumps({
    "type": "telegram", "name": r.get("name"), "locationId": r.get("locationId"),
    "isActive": True, "token": os.environ["TG_TOKEN"], "settingsJson": r.get("settingsJson"),
}))
PY
CODE="$(curl -sS -o "$TMP/put.out" -w '%{http_code}' -X PUT "$API/api/beauty/channels/${CHANNEL_ID}" -K <(AUTH) -H 'Content-Type: application/json' --data-binary @"$TMP/put.json")"
rm -f "$TMP/put.json" "$TMP/channels.json"
[ "$CODE" = 200 ] || { echo "Не вдалося зберегти токен (HTTP $CODE)"; exit 1; }
LAST_ERROR="$(python3 -c "import json;print(json.load(open('$TMP/put.out')).get('lastError') or '')")"
[ -z "$LAST_ERROR" ] || { echo "Токен збережено, але канал має помилку: $LAST_ERROR"; exit 1; }
echo "Токен збережено (HTTP $CODE)."
unset ACCESS

# 4. Стан вебхука (токен через stdin curl-конфіга; у виводі його немає)
INFO="$(curl -sS -K - <<EOF
url = "https://api.telegram.org/bot${TG_TOKEN}/getWebhookInfo"
EOF
)"
unset TG_TOKEN
URL="$(python3 -c 'import json,sys;r=json.loads(sys.argv[1]).get("result",{});print({k:r.get(k) for k in ("url","pending_update_count","last_error_date","last_error_message")},file=sys.stderr);print(r.get("url",""))' "$INFO")"
[ "$URL" = "${PUBLIC}/api/beauty/webhooks/telegram/${CHANNEL_ID}" ] || {
  echo "Вебхук не встановлено: задайте Channels__Telegram__WebhookBaseUrl в api.env, перезапустіть api і повторіть."; exit 1; }
echo "Тепер напишіть боту повідомлення і перевірте Inbox."
