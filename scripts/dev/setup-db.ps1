# Одноразове (ідемпотентне) налаштування: .env.dev.local, PostgreSQL 16 у Docker, ролі, міграції, GRANT.
. (Join-Path $PSScriptRoot '_common.ps1')

# 1. Секрети (лише відсутні ключі; значення не друкуються)
$kid = 'k1'   # id майстер-ключа ШІ; ім'я змінної складається нижче, значення генерується під час запуску
Add-DevEnvKeys @{
    DB_ADMIN_PASSWORD        = (New-RandomHex 24)
    DB_OWNER_PASSWORD        = (New-RandomHex 24)
    DB_APP_PASSWORD          = (New-RandomHex 24)
    DB_WORKER_PASSWORD       = (New-RandomHex 24)
    Auth__JwtSigningKey      = (New-RandomB64 48)
    Auth__PlatformKey        = (New-RandomB64 36)
    Channels__EncryptionKey  = (New-RandomB64 32)
    Ai__Secrets__ActiveKeyId = $kid
    ("Ai__Secrets__Keys__" + $kid) = (New-RandomB64 32)
    DEV_OWNER_EMAIL         = 'owner@beautylab-dev.test'
    DEV_OWNER_PASSWORD       = ('Bc-' + (New-RandomHex 12))
}
$e = Read-DevEnv
Write-Host 'Секрети: .env.dev.local готовий (значення не показуються).'

# 2. Контейнер
docker version --format '{{.Server.Version}}' *> $null
if ($LASTEXITCODE -ne 0) { throw 'Docker недоступний.' }
$exists = docker ps -a --filter "name=^/$($script:Container)$" --format '{{.Names}}'
if (-not $exists) {
    docker run -d --name $script:Container -e "POSTGRES_PASSWORD=$($e['DB_ADMIN_PASSWORD'])" -p 127.0.0.1:55432:5432 postgres:16-alpine | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'docker run не вдався (порт 55432 зайнятий?).' }
} else {
    $running = docker ps --filter "name=^/$($script:Container)$" --format '{{.Names}}'
    if (-not $running) { docker start $script:Container | Out-Null }
}
$ready = $false
for ($i = 0; $i -lt 60; $i++) {
    docker exec $script:Container pg_isready -U postgres -h 127.0.0.1 *> $null
    if ($LASTEXITCODE -eq 0) { $ready = $true; break }
    Start-Sleep -Seconds 1
}
if (-not $ready) { throw 'PostgreSQL не відповів за 60 с.' }
Start-Sleep -Seconds 3  # init-фаза образу перезапускає сервер один раз

# 3. Ролі й БД (ідемпотентно; паролі - hex, безпечні в SQL)
$own = $e['DB_OWNER_PASSWORD']; $app = $e['DB_APP_PASSWORD']; $wrk = $e['DB_WORKER_PASSWORD']
$sql = @"
DO `$`$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='beautycrm_owner') THEN CREATE ROLE beautycrm_owner LOGIN PASSWORD '$own'; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='beautycrm_app') THEN CREATE ROLE beautycrm_app LOGIN PASSWORD '$app' NOSUPERUSER NOBYPASSRLS; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='beautycrm_worker') THEN CREATE ROLE beautycrm_worker LOGIN PASSWORD '$wrk' NOSUPERUSER NOBYPASSRLS; END IF;
END `$`$;
DO `$`$ BEGIN
  -- ADR-023: власник purge_user_access_audit; членство owner INHERIT FALSE, SET TRUE (owner не має CREATEROLE)
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='beautycrm_audit_purge') THEN CREATE ROLE beautycrm_audit_purge NOLOGIN NOSUPERUSER NOBYPASSRLS NOINHERIT; END IF;
END `$`$;
GRANT beautycrm_audit_purge TO beautycrm_owner WITH INHERIT FALSE, SET TRUE;
DO `$`$ BEGIN
  -- ADR-024: власники SECURITY DEFINER-функцій глобальної ідентичності (identity - auth_*, identity_release - лише auth_identity_release)
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='beautycrm_identity') THEN CREATE ROLE beautycrm_identity NOLOGIN NOSUPERUSER NOBYPASSRLS NOINHERIT; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='beautycrm_identity_release') THEN CREATE ROLE beautycrm_identity_release NOLOGIN NOSUPERUSER NOBYPASSRLS NOINHERIT; END IF;
END `$`$;
GRANT beautycrm_identity TO beautycrm_owner WITH INHERIT FALSE, SET TRUE;
GRANT beautycrm_identity_release TO beautycrm_owner WITH INHERIT FALSE, SET TRUE;
ALTER ROLE beautycrm_owner PASSWORD '$own';
ALTER ROLE beautycrm_app PASSWORD '$app' NOSUPERUSER NOBYPASSRLS;
ALTER ROLE beautycrm_worker PASSWORD '$wrk' NOSUPERUSER NOBYPASSRLS;
"@
$sql | docker exec -i $script:Container psql -U postgres -v ON_ERROR_STOP=1 -q | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Створення ролей не вдалось.' }
$db = docker exec $script:Container psql -U postgres -tAc "SELECT 1 FROM pg_database WHERE datname='beautycrm'"
if ($db -ne '1') { docker exec $script:Container psql -U postgres -v ON_ERROR_STOP=1 -c "CREATE DATABASE beautycrm OWNER beautycrm_owner" | Out-Null }
docker exec $script:Container psql -U postgres -d beautycrm -v ON_ERROR_STOP=1 -q -c "GRANT CONNECT ON DATABASE beautycrm TO beautycrm_app, beautycrm_worker" | Out-Null

# 4. Міграції під owner
$env:ConnectionStrings__Migrator = "Host=localhost;Port=55432;Database=beautycrm;Username=beautycrm_owner;Password=$own"
Push-Location (Join-Path $script:Root 'backend')
try {
    dotnet ef database update --project BeautyCrm.Infrastructure --startup-project BeautyCrm.Infrastructure
    if ($LASTEXITCODE -ne 0) { throw 'dotnet ef database update не вдався.' }
} finally { Pop-Location; Remove-Item Env:\ConnectionStrings__Migrator -ErrorAction SilentlyContinue }

# 5. GRANT для app; журнал налаштувань ШІ append-only
$grants = @"
GRANT USAGE ON SCHEMA public TO beautycrm_app;
GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA public TO beautycrm_app;
GRANT USAGE,SELECT ON ALL SEQUENCES IN SCHEMA public TO beautycrm_app;
REVOKE UPDATE, DELETE ON beauty_ai_settings_audit FROM beautycrm_app;
-- Журнал згод (§26.3) append-only для app-ролі (TASK-791, M3): лише SELECT/INSERT
REVOKE UPDATE, DELETE ON beauty_marketing_consent_events FROM beautycrm_app;
-- Журнал platform-дій control plane (ADR-018, TASK-816) append-only для app-ролі: лише SELECT/INSERT
REVOKE UPDATE, DELETE ON platform_audit_log FROM beautycrm_app;
-- Права доступу користувачів (ADR-023, TASK-849): user_permissions - SELECT/INSERT/UPDATE/DELETE (ALL TABLES); журнал user_access_audit append-only: лише SELECT/INSERT
-- Воркер і control plane не мають доступу до user_permissions та user_access_audit
REVOKE UPDATE, DELETE ON user_access_audit FROM beautycrm_app;
-- Склад (ADR-025, TASK-876): журнал рухів і заголовки операцій append-only для app-ролі: лише SELECT/INSERT
REVOKE UPDATE, DELETE ON beauty_stock_movements FROM beautycrm_app;
REVOKE UPDATE, DELETE ON beauty_stock_operations FROM beautycrm_app;
-- Склад, етап 2b (ADR-025 §12, контракт §32.24.2, TASK-895): журнал подій прив'язки Telegram append-only для app-ролі: лише SELECT/INSERT (+ тригер у БД)
REVOKE UPDATE, DELETE, TRUNCATE ON beauty_staff_telegram_link_events FROM beautycrm_app;

-- Роль воркера: мінімальні права (runbook §6/§11; контракти §22.3, §22.5, §23)
GRANT USAGE ON SCHEMA public TO beautycrm_worker;
GRANT SELECT ON beauty_clients, beauty_client_contact_preferences, beauty_conversations, beauty_channels,
  beauty_appointments, beauty_locations, beauty_services, beauty_reminder_settings TO beautycrm_worker;
GRANT SELECT, UPDATE ON beauty_reminders TO beautycrm_worker;
GRANT SELECT, INSERT, UPDATE ON beauty_messages TO beautycrm_worker;
GRANT SELECT, INSERT ON beauty_call_tasks, beauty_chat_keyboards TO beautycrm_worker;
-- Канали (ADR-029, §36.2): воркер пише лише помилку каналу (token_invalid/token_missing) і очищає її після успішної відправки
GRANT UPDATE (last_error, last_error_at) ON beauty_channels TO beautycrm_worker;
-- ADR-020 (TASK-836): beauty_chat_booking_flows, beauty_chat_location_hints - лише app-роль (через ALL TABLES); воркер їх не читає
-- Маркетинг (§26.3, «Уточнення TASK-780», TASK-791): воркер НЕ пише згоди, акції, послуги акцій і журнал згод
GRANT SELECT ON tenants, beauty_marketing_consents, beauty_promotions, beauty_promotion_services TO beautycrm_worker;
GRANT SELECT, UPDATE ON beauty_campaigns, beauty_campaign_recipients TO beautycrm_worker;
GRANT SELECT, INSERT, UPDATE ON beauty_coupons TO beautycrm_worker;
-- Control plane (ADR-018, TASK-816): доставка заявок, очищення nonce; users - лише колонки для тіла заявки (без password_hash)
GRANT SELECT, UPDATE ON beauty_platform_feedback TO beautycrm_worker;
GRANT SELECT, DELETE ON control_plane_nonces TO beautycrm_worker;
GRANT SELECT (id, tenant_id, email, full_name, role) ON users TO beautycrm_worker;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO beautycrm_worker;

-- Мобільний запис (міграції 20261109*): відгуки про майстрів - лише app-роль (воркер не читає); явний GRANT на випадок, коли ALL TABLES виконано до міграції
GRANT SELECT, INSERT, UPDATE, DELETE ON beauty_specialist_reviews TO beautycrm_app;
-- Нові колонки (public_code, city, координати, reminder 24h, email-канал, умови скасування, профіль майстра) покриті табличними GRANT-ами вище
-- Воркер: підтвердження запису читає ім'я майстра; email-нагадування створює розмову на каналі email (INSERT beauty_conversations)
GRANT SELECT ON beauty_specialists TO beautycrm_worker;
GRANT INSERT ON beauty_conversations TO beautycrm_worker;
-- Склад, етап 2a (ADR-025 §11, контракт §32.20, TASK-883): воркер pollInventory читає залишки, партії, товари й налаштування закладів
-- і веде сповіщення персоналу (INSERT/UPDATE; без DELETE). Норми матеріалів і журнал рухів воркеру не потрібні. app-роль: нові таблиці - через ALL TABLES
GRANT SELECT ON beauty_stock_levels, beauty_stock_batches, beauty_product_location_settings TO beautycrm_worker;
GRANT SELECT (id, tenant_id, is_active, min_stock) ON beauty_products TO beautycrm_worker;
GRANT SELECT, INSERT ON beauty_staff_alerts TO beautycrm_worker;
GRANT UPDATE (status, resolved_at, updated_at) ON beauty_staff_alerts TO beautycrm_worker;
-- Склад, етап 2b (TASK-895): воркер pollInventoryTelegram. Прив'язки: колонковий SELECT (шифрований chat_id потрібен лише для відправки; без token_hash, chat_id_hash, згоди) і
-- колонковий UPDATE (відв'язка стирає дані чату, прибирання прострочених); без INSERT/DELETE. Журнал подій - лише INSERT (append-only). Черга - SELECT/INSERT/UPDATE/DELETE
-- (30-денне прибирання; рядки beauty_staff_notification_alerts видаляються каскадом). Зв'язок алертів - SELECT/INSERT. Нові колонкові SELECT: users (is_active, state - перевірка адресата),
-- beauty_products (name, unit - тексти; без purchase_price). beauty_locations, beauty_stock_batches (lot_number), beauty_staff_alerts, beauty_channels - вже є
GRANT SELECT (id, tenant_id, user_id, channel_id, status, chat_id_encrypted, token_expires_at, activated_at) ON beauty_staff_telegram_links TO beautycrm_worker;
GRANT UPDATE (status, token_hash, chat_id_encrypted, chat_id_hash, revoked_at, revoke_reason, last_delivery_at, updated_at) ON beauty_staff_telegram_links TO beautycrm_worker;
GRANT INSERT ON beauty_staff_telegram_link_events TO beautycrm_worker;
GRANT SELECT, INSERT, UPDATE, DELETE ON beauty_staff_notifications TO beautycrm_worker;
GRANT SELECT, INSERT ON beauty_staff_notification_alerts TO beautycrm_worker;
GRANT SELECT (is_active, state) ON users TO beautycrm_worker;
GRANT SELECT (name, unit) ON beauty_products TO beautycrm_worker;
-- Замовлення товарів (ADR-026, TASK-901): замовлення не видаляються; рядки замовлень append-only для app-ролі
REVOKE DELETE ON beauty_product_orders FROM beautycrm_app;
REVOKE UPDATE, DELETE ON beauty_product_order_lines FROM beautycrm_app;
-- Воркер: лише косметичне закриття прострочених неоплачених (TTL) і підрахунок зависих оплат; без рядків, платежів, клієнтів і складу
GRANT SELECT (id, tenant_id, status, reservation_expires_at, payment_started_at) ON beauty_product_orders TO beautycrm_worker;
GRANT UPDATE (status, closed_at, close_reason, updated_at) ON beauty_product_orders TO beautycrm_worker;
-- Фото товарів (ADR-027): рядок незмінний, крім порядку; воркер доступу не має
REVOKE UPDATE ON beauty_product_images FROM beautycrm_app;
GRANT SELECT, INSERT, DELETE ON beauty_product_images TO beautycrm_app;
GRANT UPDATE (sort_order) ON beauty_product_images TO beautycrm_app;
-- Публічний каталог закладів (ADR-022): функції належать beautycrm_catalog, EXECUTE лише для app-ролі, НЕ для PUBLIC і НЕ для воркера
REVOKE ALL ON FUNCTION public.beauty_public_resolve_location(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.beauty_public_nearby_locations(double precision, double precision, double precision, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.beauty_public_search_locations_by_city(text, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.beauty_public_resolve_location(text) TO beautycrm_app;
GRANT EXECUTE ON FUNCTION public.beauty_public_nearby_locations(double precision, double precision, double precision, integer) TO beautycrm_app;
GRANT EXECUTE ON FUNCTION public.beauty_public_search_locations_by_city(text, integer) TO beautycrm_app;
-- Retention журналу доступу (ADR-023, Q7): SECURITY DEFINER-функція (власник beautycrm_audit_purge), EXECUTE лише воркеру, не PUBLIC і не app
REVOKE ALL ON FUNCTION public.purge_user_access_audit(timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.purge_user_access_audit(timestamptz) TO beautycrm_worker;
-- Глобальна ідентичність (ADR-024, TASK-862; контракт §31.16, чекліст F-8). ПІСЛЯ масових GRANT вище: таблиці deny-all для app, воркера й PUBLIC
-- (захист двошаровий: права + FORCE RLS без політик для цих ролей). Повторний прогін скрипта прав НЕ повертає доступ.
REVOKE ALL ON identities, auth_login_tickets, auth_password_resets, auth_login_attempts FROM PUBLIC, beautycrm_app, beautycrm_worker;
-- Ніхто з app/воркера/PUBLIC не може створювати об'єкти в public (перехоплення функції попри search_path)
REVOKE CREATE ON SCHEMA public FROM PUBLIC, beautycrm_app, beautycrm_worker;
-- Матриця EXECUTE для auth_* (явно для кожної функції, без масових GRANT ON ALL FUNCTIONS): спершу REVOKE, потім лише дозволені ролі
-- app (beautycrm_app): вхід, квитки, видача/споживання скидання, створення ідентичностей
REVOKE ALL ON FUNCTION public.auth_identity_find(text) FROM PUBLIC, beautycrm_app, beautycrm_worker;
GRANT EXECUTE ON FUNCTION public.auth_identity_find(text) TO beautycrm_app;
REVOKE ALL ON FUNCTION public.auth_login_attempt_is_locked(bytea, timestamptz) FROM PUBLIC, beautycrm_app, beautycrm_worker;
GRANT EXECUTE ON FUNCTION public.auth_login_attempt_is_locked(bytea, timestamptz) TO beautycrm_app;
REVOKE ALL ON FUNCTION public.auth_login_attempt_failed(bytea, uuid, integer, integer, integer, timestamptz) FROM PUBLIC, beautycrm_app, beautycrm_worker;
GRANT EXECUTE ON FUNCTION public.auth_login_attempt_failed(bytea, uuid, integer, integer, integer, timestamptz) TO beautycrm_app;
REVOKE ALL ON FUNCTION public.auth_login_attempt_reset(bytea) FROM PUBLIC, beautycrm_app, beautycrm_worker;
GRANT EXECUTE ON FUNCTION public.auth_login_attempt_reset(bytea) TO beautycrm_app;
REVOKE ALL ON FUNCTION public.auth_identity_login_succeeded(uuid, timestamptz) FROM PUBLIC, beautycrm_app, beautycrm_worker;
GRANT EXECUTE ON FUNCTION public.auth_identity_login_succeeded(uuid, timestamptz) TO beautycrm_app;
REVOKE ALL ON FUNCTION public.auth_identity_memberships(uuid) FROM PUBLIC, beautycrm_app, beautycrm_worker;
GRANT EXECUTE ON FUNCTION public.auth_identity_memberships(uuid) TO beautycrm_app;
REVOKE ALL ON FUNCTION public.auth_identity_is_active(uuid) FROM PUBLIC, beautycrm_app, beautycrm_worker;
GRANT EXECUTE ON FUNCTION public.auth_identity_is_active(uuid) TO beautycrm_app;
REVOKE ALL ON FUNCTION public.auth_identity_email_in_use(text) FROM PUBLIC, beautycrm_app, beautycrm_worker;
GRANT EXECUTE ON FUNCTION public.auth_identity_email_in_use(text) TO beautycrm_app;
REVOKE ALL ON FUNCTION public.auth_identity_create(text, text, uuid, text, integer) FROM PUBLIC, beautycrm_app, beautycrm_worker;
GRANT EXECUTE ON FUNCTION public.auth_identity_create(text, text, uuid, text, integer) TO beautycrm_app;
REVOKE ALL ON FUNCTION public.auth_identity_create_pending(text, uuid, text) FROM PUBLIC, beautycrm_app, beautycrm_worker;
GRANT EXECUTE ON FUNCTION public.auth_identity_create_pending(text, uuid, text) TO beautycrm_app;
REVOKE ALL ON FUNCTION public.auth_identity_activate_pending(uuid, text) FROM PUBLIC, beautycrm_app, beautycrm_worker;
GRANT EXECUTE ON FUNCTION public.auth_identity_activate_pending(uuid, text) TO beautycrm_app;
REVOKE ALL ON FUNCTION public.auth_login_ticket_issue(uuid, bytea, timestamptz) FROM PUBLIC, beautycrm_app, beautycrm_worker;
GRANT EXECUTE ON FUNCTION public.auth_login_ticket_issue(uuid, bytea, timestamptz) TO beautycrm_app;
REVOKE ALL ON FUNCTION public.auth_login_ticket_consume(bytea, uuid, timestamptz) FROM PUBLIC, beautycrm_app, beautycrm_worker;
GRANT EXECUTE ON FUNCTION public.auth_login_ticket_consume(bytea, uuid, timestamptz) TO beautycrm_app;
REVOKE ALL ON FUNCTION public.auth_password_reset_issue(text, bytea, timestamptz) FROM PUBLIC, beautycrm_app, beautycrm_worker;
GRANT EXECUTE ON FUNCTION public.auth_password_reset_issue(text, bytea, timestamptz) TO beautycrm_app;
REVOKE ALL ON FUNCTION public.auth_password_reset_consume(bytea, text, timestamptz) FROM PUBLIC, beautycrm_app, beautycrm_worker;
GRANT EXECUTE ON FUNCTION public.auth_password_reset_consume(bytea, text, timestamptz) TO beautycrm_app;
-- воркер: лише доставка листів скидання й очищення
REVOKE ALL ON FUNCTION public.auth_password_reset_claim_delivery(timestamptz, integer, integer) FROM PUBLIC, beautycrm_app, beautycrm_worker;
GRANT EXECUTE ON FUNCTION public.auth_password_reset_claim_delivery(timestamptz, integer, integer) TO beautycrm_worker;
REVOKE ALL ON FUNCTION public.auth_password_reset_attach_token(uuid, bytea, timestamptz) FROM PUBLIC, beautycrm_app, beautycrm_worker;
GRANT EXECUTE ON FUNCTION public.auth_password_reset_attach_token(uuid, bytea, timestamptz) TO beautycrm_worker;
REVOKE ALL ON FUNCTION public.auth_password_reset_mark_delivery(uuid, text, text, text, timestamptz) FROM PUBLIC, beautycrm_app, beautycrm_worker;
GRANT EXECUTE ON FUNCTION public.auth_password_reset_mark_delivery(uuid, text, text, text, timestamptz) TO beautycrm_worker;
REVOKE ALL ON FUNCTION public.auth_identity_purge_expired(timestamptz) FROM PUBLIC, beautycrm_app, beautycrm_worker;
GRANT EXECUTE ON FUNCTION public.auth_identity_purge_expired(timestamptz) TO beautycrm_worker;
-- звільнення пошти (F-4, human gate за runbook): лише ops/мігратор (beautycrm_owner); у app і воркера EXECUTE немає
REVOKE ALL ON FUNCTION public.auth_identity_release(uuid, text) FROM PUBLIC, beautycrm_app, beautycrm_worker;
GRANT EXECUTE ON FUNCTION public.auth_identity_release(uuid, text) TO beautycrm_owner;
-- тригерна функція узгодженості пошти: EXECUTE не потрібен нікому
REVOKE ALL ON FUNCTION public.users_identity_email_guard() FROM PUBLIC, beautycrm_app, beautycrm_worker;
"@
$grants | docker exec -i $script:Container psql -U postgres -d beautycrm -v ON_ERROR_STOP=1 -q | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'GRANT не вдався.' }
Write-Host 'Готово: БД beautycrm, міграції застосовано, GRANT (app і worker) виконано.'
