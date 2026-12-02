# ADR-029: Підключення месенджерів для багатьох салонів: можливості каналу, спільний Meta-webhook, inbox для всіх каналів (етапи 1–2)

- **Статус:** accepted (2026-12-02, людина: межу безпеки webhook/RLS §5 п.1 затверджено; п.2 — «зайнятий» акаунт звільняє вручну оператор платформи з аудитом, самообслуговування немає)
- **Дата:** 2026-12-02
- **Автор:** project-architect
- **Deciders:** людина затвердила план (SaaS, один Meta-застосунок на платформу, порядок Instagram → WhatsApp → Viber, прямі офіційні API, дві реалізації відправлення). Деталі цього ADR чекають на підтвердження.
- **Пов'язані:** ADR-002 (RLS), ADR-003 (outbox + worker), ADR-004 (адаптери; доповнюється, не замінюється), ADR-011/012/013 (чат, inbox, кнопки), контракт **§36** (`.claude/docs/beauty-contracts.md`), план `prancy-wobbling-floyd`.

## 1. Контекст

- Повноцінно працює лише Telegram. Перевірки `Type == Telegram` у коді: `InboxService.cs:175` і `:359` (відповідь з inbox), `ConversationTurnProcessor.cs:230` (ШІ). Повідомлення не з Telegram і повідомлення, коли ШІ вимкнений, отримують статус `skipped` без `awaiting_staff_since`. Тому вони не потрапляють у «Потребує відповіді».
- Meta (Instagram, Messenger, WhatsApp) надсилає події **всіх** підписаних акаунтів одного застосунку на **один** callback URL і підписує їх **секретом застосунку**. У нас зараз URL окремий на кожен канал (`/webhooks/{type}/{channelId}`), а `appSecret`/`verifyToken` зберігаються в кожному каналі. Зовнішній id акаунта ніде не зберігається, тож знайти салон за подією Meta неможливо.
- UI надсилає `webhookSecret: null` (`http-client.ts:681`), а `setWebhook` для Telegram ніхто не викликає.
- Модель SaaS: салон підключається сам. Тому унікальний індекс на зовнішньому id **сам по собі не доводить володіння**: інший tenant може першим «зайняти» чужий id.
- Дві реалізації відправлення (.NET `InstagramAdapter`/`TelegramAdapter` і `worker/src/adapters/channel-sender.ts`) лишаються. Розбіжність між ними має ловитися тестами.

## 2. Рішення

### 2.1 Можливості каналу — одна статична таблиця в коді
`ChannelCapabilities.For(dbType)` (Application, `Features/BeautyChannels/ChannelCapabilities.cs`) замінює всі прямі перевірки `Type == Telegram` у логіці inbox і ШІ. Worker має дзеркальну таблицю `worker/src/adapters/channel-capabilities.ts`. Обидві реалізації звіряються з одним фікстуром `shared/channel-contracts/capabilities.json` (§2.8). Значення наведено в контракті §36.1. Значення `aiAssistant` і `inboxReply` змінюються **лише** через оновлення контракту в етапі, що відкриває канал (етап 4 — ШІ, етапи 3/5/6 — відповідь), а не локальною правкою коду.

### 2.2 Схема (адитивно, без backfill і без мережевих викликів у міграції)
`beauty_channels`: `external_account_id`, `external_account_label`, `external_account_verified_at`, `last_inbound_at`, `last_error`, `last_error_at`.
Унікальність: **глобальний** частковий індекс `(type, external_account_id) WHERE external_account_id IS NOT NULL`, без `tenant_id`. Один зовнішній акаунт може належати лише одному каналу на всій платформі, також неактивному. Для наявних рядків значення `NULL`, тому індекс не впаде. Нова RLS-політика `channel_external_lookup` (тільки SELECT) працює за двома транзакційними GUC, як наявна `channel_webhook_lookup`.
`beauty_conversations.contact_display_name` — очищене ім'я відправника.
Точний DDL — у §36.2.

### 2.3 Прив'язка акаунта: id **виводить сервер із токена**, а не вводить салон
- Салон надсилає лише токен доступу (у WhatsApp, з етапу 5, ще `phone_number_id`). Сервер робить «whoami»-виклик до провайдера з цим токеном (тайм-аут 5 с) і бере `external_account_id` з відповіді: Telegram — `getMe.id`, Instagram — `GET /me?fields=user_id,username`. Якщо клієнт передав `externalAccountId` і він не збігається з виведеним, повертається `422 external_account_mismatch`.
- Отже, володіння доводиться тим, що в салона є чинний токен саме цього акаунта. Без токена «зайняти» чужий id неможливо.
- Глобальна колізія повертає `409 external_account_in_use`. Відповідь однакова й не розкриває tenant. У лог пишеться Warning `channel_account_conflict` без id акаунта (лише хеш). Звільнення: власник прив'язки робить `POST /channels/{id}/disconnect`. Інакше — вручну оператор платформи (human gate, §5 Q2). Автоматичного «перехоплення» немає.
- Зміна акаунта на каналі з наявними розмовами повертає `409 external_account_change_forbidden`: потрібен новий канал. Так історія розмов не змішується між різними акаунтами.
- У `Channels:UseMocks=true` (лише Development) працює mock-верифікатор: токен `mock:{type}:{id}` дає `{id}`.
- Після збереження токена сервер вмикає доставку подій (best-effort, збій записується в `last_error`, канал зберігається): Telegram — `setWebhook` (`telegram_set_webhook_failed`), Instagram — `POST graph.instagram.com/{version}/me/subscribed_apps?subscribed_fields=messages` (`instagram_subscribe_failed`). Успішна відправка ці коди не стирає.

### 2.4 Спільний webhook `/api/beauty/webhooks/meta`
- **GET handshake:** порівняння `hub.verify_token` з `Channels:Meta:VerifyToken` за сталий час; `hub.challenge` відповідає `^[A-Za-z0-9_-]{1,128}$`. Тоді `200 text/plain`, інакше `403`. До БД запит не звертається.
- **POST** виконується строго в такому порядку:
  1. rate limit за IP;
  2. ліміт тіла 1 МБ;
  3. HMAC-SHA256 над **сирими байтами** тіла ключем `Channels:Meta:AppSecret` (під час ротації також `AppSecretPrevious`), порівняння за сталий час. Невдача — `401`: нічого не розбирається, у БД нічого не читається;
  4. розбір конверта (`object` → тип каналу);
  5. групування подій за ключем маршрутизації (`entry.id`; для WhatsApp — `metadata.phone_number_id`);
  6. для кожної групи — пошук каналу через `channel_external_lookup` на окремому з'єднанні, потім **новий DI scope** з `SetTenant(channel.tenant_id)` і далі наявний `InboundIngestCore`.
- Tenant ніколи не береться з payload напряму, лише з рядка каналу, знайденого за підписаним ключем. Різні tenant в одному POST обробляються в різних scope, бо `app.tenant_id` сесійний для з'єднання (ADR-002, §14.2 M4), і змішування неможливе.
- Невідомий або неактивний акаунт: група пропускається, лічильник і лог з хешем id, у відповіді `200`. Тимчасовий збій хоча б однієї групи дає `500`, і Meta доставить подію повторно. Повтор безпечний завдяки ключу дедуплікації (§14.2 L3).

### 2.5 Секрети
Платформні секрети задаються лише через env/secret store: `Channels__Meta__AppId`, `Channels__Meta__AppSecret`, `Channels__Meta__AppSecretPrevious`, `Channels__Meta__VerifyToken`, `Channels__Meta__GraphApiVersion`. Токени салонів, як і раніше, лежать у `credentials_encrypted` (AES-GCM, `Channels__EncryptionKey`). Для Meta-каналів поля каналу `appSecret`, `verifyToken` і `webhookSecret` **не приймаються** (`422 secret_not_applicable`). Telegram `webhookSecret` генерує лише сервер (32 випадкові байти) при першому збереженні токена і заново при зміні бота; значення від клієнта відхиляється (`422 secret_not_applicable`). Салон його не вводить і не бачить.

### 2.6 Доля URL на кожен канал
- `/webhooks/telegram/{id}` лишається без змін; Viber отримає такий самий URL на етапі 6.
- `/webhooks/{instagram|facebook|whatsapp}/{id}` (GET і POST) повертають `404 channel_not_found`. Виняток — `Channels:Meta:AllowLegacyPerChannelWebhook=true`, за замовчуванням `false`. Прапорець призначений лише для перехідного staging і видаляється на етапі 3.
- Rate limit із §2.4 діє на всі `/webhooks/*`.

### 2.7 Inbox для всіх каналів
- Відповідь дозволяє можливість `inboxReply`, а не тип каналу. На етапі 2 це Telegram і Instagram.
- Для каналів із `replyWindowHours` діє вікно від останнього вхідного (`sent_at`, час провайдера). Закрите вікно дає `409 reply_window_closed`. Відправники (.NET і worker) мають ту саму перевірку з кодом `reply_window_closed`.
- Ліміт тексту береться з `textLimit` каналу (`422 invalid_length`) на додачу до глобальних 3500 кодових точок.
- Якщо ШІ не обробить повідомлення (глобально вимкнений, канал без `aiAssistant`, асистент каналу вимкнений, канал неактивний), вхідне зберігається зі статусом `held` і з `awaiting_staff_since = coalesce(…, now)` у тій самій транзакції. Те саме робить гілка `ConversationTurnProcessor.cs:230` замість `skipped`, без повідомлення клієнту. `held` тепер означає «чекає людину, ШІ не відповідає»; `reply`, `resume-ai` і `resolve` переводять його в `processed`, як і раніше.
- Ім'я відправника, яке віддав адаптер, очищається (≤ 60 кодових точок) і пишеться в `contact_display_name`. `title` будується так: клієнт → `contact_display_name` → «Клієнт {канал}».
- Instagram-відправлення повертає `message_id` у `ChannelSendReceipt`, і id зберігається в `external_message_id`.

### 2.8 Дві реалізації відправлення — спільні контрактні фікстури
`shared/channel-contracts/send/*.json` містить вхід (канал, текст, `lastInboundAt` відносно «зараз»), очікуваний HTTP-запит (метод, URL з версією Graph, ключові заголовки, JSON), відповідь провайдера й очікуваний результат (`sent` + externalMessageId | `permanent` + код | `transient`). Обидві реалізації проганяють **усі** фікстури: .NET — xUnit з fake `HttpMessageHandler`, worker — vitest з fake `fetch`. Фікстура `capabilities.json` теж спільна. Розбіжність у будь-якій реалізації валить її CI.

### 2.9 Що лишається тільки для Telegram на етапах 1–2
- ШІ-асистент: `aiAssistant=true` лише в Telegram. Цей gate **не знімається** до етапу 4.
- Кнопки, reply-клавіатура, запит контакту й геолокації, callback ack/edit, `setMyCommands`.
- Керований запис кнопками (ADR-020), вибір мови (§35), службові чати власника (`StaffChatGate`, `StaffTelegramLink`), polling.
- Нагадування, підтвердження, кампанії, winback, маркетингова згода (CHECK `telegram|push`, `AudienceService`, `CampaignService`, `ReminderContactsService`, `MarketingConsentService`) — етап 7.
- Джерело запису `"telegram"` (`ChatBookingService.cs:168`) — етап 4.

## 3. Наслідки
Позитивні:
- один Meta-застосунок обслуговує всі салони;
- підпис перевіряється до будь-якого доступу до БД;
- обидва lookup-шляхи RLS відкривають лише один рядок, знайдений за точним ключем;
- володіння доводиться токеном;
- inbox бачить усі канали;
- розбіжність між двома відправниками ловлять тести.

Компроміси:
- збереження токена тепер робить мережевий виклик (5 с) і не працює без доступу до провайдера;
- глобальна унікальність потребує ручної процедури, якщо прив'язку «зайняли»;
- наявні Instagram-канали треба перепідключити (повторно ввести токен);
- `held` отримує ширшу семантику: у тестах конвеєра це треба врахувати.

## 4. Альтернативи
- **Салон вводить external id вручну** — відхилено: це не доводить володіння і дає змогу перехопити чужі повідомлення.
- **Унікальність у межах tenant** — відхилено: маршрутизація стає неоднозначною (дві прив'язки одного акаунта).
- **`SECURITY DEFINER` функція для пошуку** — відхилено. З FORCE RLS вона не обходить політики, а якщо надати їй BYPASSRLS, з'явиться ширший привілей, ніж вузька політика з GUC за вже перевіреним шаблоном.
- **Залишити URL на кожен канал для Meta** — неможливо: Meta має один callback на застосунок.
- **Розбирати й маршрутизувати до перевірки підпису** — відхилено: тоді неавтентифікований запит міг би змусити сервер звертатися до БД.
- **Одна реалізація відправлення** — відхилено рішенням людини. Розбіжність закривають контрактні фікстури.
- **Ставити `awaiting_staff_since` лише в конвеєрі** — відхилено: за `ChatAssistant:Enabled=false` конвеєр не запускається взагалі.

## 5. Human gate (до `accepted`)
1. Межа безпеки: глобальна політика `channel_external_lookup`, порядок «підпис → lookup», `200` для невідомого акаунта.
2. Q2: процедура звільнення «зайнятого» акаунта (рекомендація: вручну оператором платформи з аудитом; самообслуговування немає).
3. Q3: чи є на staging Instagram-канали, яким потрібен прапорець legacy-URL.
4. Q4: вікно `human_agent` (7 днів) для Instagram/Messenger: на етапах 1–2 не використовується; вимагає окремого App Review.

## 6. Звірити з офіційною документацією Meta (не перевірено)
- формат `entry[]` і `messaging[]` для Instagram API with Instagram Login;
- що `entry.id` дорівнює `user_id` з `GET /me`;
- хост відправлення (`graph.instagram.com` чи `graph.facebook.com`) і `message_id` у відповіді;
- ліміт тексту Instagram (1000 байт UTF-8?), Messenger (2000?), WhatsApp (4096?), Viber (7000?);
- 24-годинне вікно і `human_agent`;
- WhatsApp `metadata.phone_number_id`;
- допустимий час відповіді webhook і політика повторних доставок;
- чинна версія Graph API.

## 7. Scope of truth
Цей ADR авторитетний для:
- моделі можливостей каналу;
- зв'язку зовнішній акаунт → канал → tenant;
- маршрутизації Meta-webhook і порядку перевірок;
- імен платформних секретів;
- семантики `held`/`awaiting_staff_since` для повідомлень без ШІ;
- правила «обидва відправники проходять спільні фікстури».

Зміна будь-чого з цього — новий ADR.
