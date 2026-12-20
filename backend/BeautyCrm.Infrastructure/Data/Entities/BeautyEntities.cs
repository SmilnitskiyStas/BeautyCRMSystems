namespace BeautyCrm.Infrastructure.Data.Entities;

/// <summary>Every beauty_* row belongs to exactly one tenant; RLS filters by app.tenant_id.</summary>
public interface ITenantEntity
{
    Guid TenantId { get; set; }
}

public abstract class TenantEntity : ITenantEntity
{
    public Guid Id { get; set; }
    public Guid TenantId { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
    public DateTimeOffset UpdatedAt { get; set; }
}

// ---------- Catalog: locations, specialists, services ----------

public class Location : TenantEntity
{
    public string Name { get; set; } = null!;
    public string? Address { get; set; }
    public string? Phone { get; set; }
    /// <summary>IANA timezone id, e.g. "Europe/Kyiv".</summary>
    public string Timezone { get; set; } = null!;
    /// <summary>ADR-030 §2.4, §37: валюта закладу (ISO 4217, whitelist UAH/PLN); суми закладу означають цю валюту. Дефолт БД і моделі - UAH.</summary>
    public string Currency { get; set; } = "UAH";
    public bool IsActive { get; set; } = true;
    /// <summary>Щотижневі вихідні закладу (TASK-701, §17): підмножина mon..sun; порожньо = працює 7 днів.</summary>
    public string[] ClosedWeekdays { get; set; } = [];
    /// <summary>Години роботи закладу (TASK-703, §18.1; формат §9, нормалізований JSON). null = не задано, обмеження немає.</summary>
    public string? WorkingHours { get; set; }
    /// <summary>
    /// ADR-022: публічний код закладу (8 символів Crockford Base32 без I/L/O/U), глобально унікальний, незмінний.
    /// Якщо не задано, БД сама генерує значення (DEFAULT beauty_generate_public_code()).
    /// </summary>
    public string PublicCode { get; set; } = null!;
    /// <summary>TASK-836 (ADR-020): координати закладу (дані бізнесу, не ПД); обидва або жодного. Також основа публічного каталогу (ADR-011).</summary>
    public decimal? Latitude { get; set; }
    public decimal? Longitude { get; set; }
    /// <summary>ADR-022: місто (для пошуку за містом у публічному каталозі).</summary>
    public string? City { get; set; }
    /// <summary>ADR-022: заклад показується у публічному каталозі (nearby / за містом) лише якщо true (opt-in).</summary>
    public bool IsDiscoverable { get; set; }
    /// <summary>Логотип закладу (ADR-027 медіасховище): 32 hex-символи ключа файлів; null = немає. Глобально унікальний (partial index).</summary>
    public string? LogoStorageKey { get; set; }
}

/// <summary>Конкретні дати закриття закладу (повні дні в зоні закладу, включно; без автоповтору). TASK-701, §17.</summary>
public class LocationClosure : ITenantEntity
{
    public Guid Id { get; set; }
    public Guid TenantId { get; set; }
    public Guid LocationId { get; set; }
    public DateOnly DateFrom { get; set; }
    public DateOnly DateTo { get; set; }
    public string? Reason { get; set; }
    public Guid? CreatedByUserId { get; set; }
    public DateTimeOffset CreatedAt { get; set; }

    public Location? Location { get; set; }
}

public class Specialist : TenantEntity
{
    public string FullName { get; set; } = null!;
    public string? Title { get; set; }
    /// <summary>Посада (керування працівниками, TASK-691); для публічного запису пріоритетніша за Title.</summary>
    public string? Position { get; set; }
    public string? Phone { get; set; }
    public string? Email { get; set; }
    public string? PhotoUrl { get; set; }
    /// <summary>Рік початку практики (мобільний потік: стаж = поточний рік - це значення); null = не задано.</summary>
    public int? PracticeStartYear { get; set; }
    /// <summary>Короткий опис майстра (публічний профіль), до 500 символів.</summary>
    public string? Bio { get; set; }
    public bool IsActive { get; set; } = true;
}

/// <summary>
/// Відгук про майстра. AuthorName зберігається вже у публічному вигляді «Ім'я К.» (обчислюється при створенні):
/// телефон/повне прізвище в цій таблиці не потрібні. Публічно віддаються лише IsPublished.
/// </summary>
public class SpecialistReview : ITenantEntity
{
    public Guid Id { get; set; }
    public Guid TenantId { get; set; }
    public Guid SpecialistId { get; set; }
    /// <summary>Запис, після якого залишено відгук; унікальний, якщо задано (один відгук на запис).</summary>
    public Guid? AppointmentId { get; set; }
    public Guid? ClientId { get; set; }
    public string AuthorName { get; set; } = null!;
    public short Rating { get; set; }
    public string? Text { get; set; }
    public bool IsPublished { get; set; } = true;
    public DateTimeOffset CreatedAt { get; set; }

    public Specialist? Specialist { get; set; }
}

/// <summary>Послуга, призначена майстру. Майстер пропонує лише призначені послуги. PK (tenant_id, specialist_id, service_id).</summary>
public class SpecialistServiceLink : ITenantEntity
{
    public Guid TenantId { get; set; }
    public Guid SpecialistId { get; set; }
    public Guid ServiceId { get; set; }

    public Specialist? Specialist { get; set; }
    public Service? Service { get; set; }
}

/// <summary>
/// Відсутність майстра повними днями (включно, у часовій зоні закладу). Type: sick|vacation|day_off|other;
/// Status: requested|approved|rejected|cancelled. Note — ЧУТЛИВІ дані: не логувати, не віддавати без права.
/// </summary>
public class SpecialistAbsence : ITenantEntity
{
    public Guid Id { get; set; }
    public Guid TenantId { get; set; }
    public Guid SpecialistId { get; set; }
    public string Type { get; set; } = null!;
    public DateOnly DateFrom { get; set; }
    public DateOnly DateTo { get; set; }
    public string Status { get; set; } = null!;
    public string? Note { get; set; }
    public Guid RequestedByUserId { get; set; }
    public Guid? DecidedByUserId { get; set; }
    public DateTimeOffset? DecidedAt { get; set; }
    /// <summary>Хто й коли скасував (status = cancelled; TASK-696). null для відсутностей, скасованих до цієї міграції.</summary>
    public Guid? CancelledByUserId { get; set; }
    public DateTimeOffset? CancelledAt { get; set; }
    public DateTimeOffset CreatedAt { get; set; }

    public Specialist? Specialist { get; set; }
}

/// <summary>Specialist working at a location + weekly schedule there (jsonb).</summary>
public class SpecialistLocation : TenantEntity
{
    public Guid SpecialistId { get; set; }
    public Guid LocationId { get; set; }
    /// <summary>jsonb: weekly working hours at this location.</summary>
    public string? WorkingHours { get; set; }
    public bool IsActive { get; set; } = true;

    public Specialist? Specialist { get; set; }
    public Location? Location { get; set; }
}

public class Service : TenantEntity
{
    public string Name { get; set; } = null!;
    public string? Description { get; set; }
    public string? Category { get; set; }
    public int DurationMinutes { get; set; }
    public bool IsActive { get; set; } = true;
}

/// <summary>Колір категорії послуг: назва (без FK; послуги лишають текстову category) -> ключ палітри.</summary>
public class ServiceCategory : TenantEntity
{
    public string Name { get; set; } = null!;
    public string Color { get; set; } = null!;
}

/// <summary>LocationId == null: network-wide price; otherwise a per-location override.</summary>
public class ServicePrice : TenantEntity
{
    public Guid ServiceId { get; set; }
    public Guid? LocationId { get; set; }
    public decimal Price { get; set; }

    public Service? Service { get; set; }
    public Location? Location { get; set; }
}

// ---------- Clients ----------

public class Client : TenantEntity
{
    public string FullName { get; set; } = null!;
    public string? Phone { get; set; }
    public string? Email { get; set; }
    public DateOnly? BirthDate { get; set; }
    /// <summary>Згода на маркетингові розсилки (AI-аудиторії/кампанії працюють лише зі згодою).</summary>
    public bool MarketingConsent { get; set; }
    public bool Unsubscribed { get; set; }
    /// <summary>Soft delete marker (personal data: keep history, hide from lists).</summary>
    public DateTimeOffset? DeletedAt { get; set; }

    // TASK-767 (§25.3, ADR-014 ч. B): телефон, зібраний у чаті
    /// <summary>telegram_contact | manual_chat | web_form | staff; NULL = спадковий/невідомо. Лише разом із phone.</summary>
    public string? PhoneSource { get; set; }
    public DateTimeOffset? CallConsentAt { get; set; }
    /// <summary>Інший номер, наданий у чаті (E.164), очікує рішення адміністратора; phone не перезаписується. Усі три pending-поля разом або жодне.</summary>
    public string? PhonePending { get; set; }
    /// <summary>telegram_contact | manual_chat.</summary>
    public string? PhonePendingSource { get; set; }
    public DateTimeOffset? PhonePendingAt { get; set; }
    /// <summary>Останній показ питання про номер (основа cooldown).</summary>
    public DateTimeOffset? PhoneRequestedAt { get; set; }
    /// <summary>М'який зв'язок «можливий дубль» (без злиття); композитний FK на beauty_clients RESTRICT.</summary>
    public Guid? DuplicateOfClientId { get; set; }

    /// <summary>TASK-776 (§26.3): остання автоматична пропозиція маркетингової згоди (основа cooldown).</summary>
    public DateTimeOffset? MarketingOfferedAt { get; set; }

    public Client? DuplicateOfClient { get; set; }
}

public class ClientNote : TenantEntity
{
    public Guid ClientId { get; set; }
    /// <summary>Platform user id of the author (users live outside beauty_* schema).</summary>
    public Guid? AuthorUserId { get; set; }
    public string Body { get; set; } = null!;

    public Client? Client { get; set; }
}

// ---------- Promotions ----------

public class Promotion : TenantEntity
{
    public string Name { get; set; } = null!;
    public string? Description { get; set; }
    public DiscountType DiscountType { get; set; }
    public decimal DiscountValue { get; set; }
    public DateTimeOffset? StartsAt { get; set; }
    public DateTimeOffset? EndsAt { get; set; }
    public bool IsActive { get; set; } = true;
    /// <summary>TASK-776 (§26.3): public | code_only (діє лише через купон).</summary>
    public string Access { get; set; } = "public";
}

public class PromotionLocation : ITenantEntity
{
    public Guid TenantId { get; set; }
    public Guid PromotionId { get; set; }
    public Guid LocationId { get; set; }
    public DateTimeOffset CreatedAt { get; set; }

    public Promotion? Promotion { get; set; }
    public Location? Location { get; set; }
}

public class PromotionService : ITenantEntity
{
    public Guid TenantId { get; set; }
    public Guid PromotionId { get; set; }
    public Guid ServiceId { get; set; }
    public DateTimeOffset CreatedAt { get; set; }

    public Promotion? Promotion { get; set; }
    public Service? Service { get; set; }
}

// ---------- Appointments ----------

public class Appointment : TenantEntity
{
    public Guid LocationId { get; set; }
    public Guid SpecialistId { get; set; }
    public Guid ServiceId { get; set; }
    public Guid ClientId { get; set; }
    public DateTimeOffset StartsAt { get; set; }
    /// <summary>Copied from the service at booking time.</summary>
    public int DurationMinutes { get; set; }
    /// <summary>Set by DB trigger: starts_at + duration_minutes. Read-only for the app.</summary>
    public DateTimeOffset EndsAt { get; set; }
    public AppointmentStatus Status { get; set; } = AppointmentStatus.Pending;
    public AppointmentSource Source { get; set; }
    public decimal PriceOriginal { get; set; }
    public decimal PriceFinal { get; set; }
    public Guid? PromotionId { get; set; }
    /// <summary>TASK-776 (§26.3): погашений купон і кампанія-джерело (атрибуція); FK RESTRICT.</summary>
    public Guid? CouponId { get; set; }
    public Guid? CampaignId { get; set; }
    public ReminderOption ReminderOption { get; set; } = ReminderOption.None;
    /// <summary>TASK-736 (§22.3): none | auto | telegram | call. План нагадувань на записі (знімок).</summary>
    public string ReminderMethod { get; set; } = "none";
    /// <summary>Точки нагадування у хвилинах до візиту, підмножина {60,120,1440}; нормалізує застосунок (унікальні, за зростанням).</summary>
    public short[] ReminderOffsets { get; set; } = [];
    /// <summary>TASK-749 (§23.3): клієнт натиснув «Підтверджую візит» у чаті; null = ні.</summary>
    public DateTimeOffset? ClientConfirmedAt { get; set; }
    /// <summary>TASK-762 (§24.3): знімок собівартості при переході в completed; null = «собівартість не задана». Не віддається жодним DTO запису.</summary>
    public decimal? CostSnapshot { get; set; }
    public decimal? MasterPercentSnapshot { get; set; }
    public decimal? MasterPayoutSnapshot { get; set; }
    /// <summary>Момент знімка (заповнений для кожного completed, також коли собівартості немає).</summary>
    public DateTimeOffset? CostCapturedAt { get; set; }
    public PaymentMethod? PaymentMethod { get; set; }
    public DateTimeOffset? CancelledAt { get; set; }
    /// <summary>Хто скасував (TASK-697): client | staff | system; null лише для нескасованих.</summary>
    public string? CancelledByType { get; set; }
    /// <summary>Користувач-керівник/працівник, що скасував (лише для staff).</summary>
    public Guid? CancelledByUserId { get; set; }
    /// <summary>ADR-023 (§30.2, M3): співробітник, що створив запис; NULL для публічних/чат/старих записів. Заповнює TASK-852.</summary>
    public Guid? CreatedByUserId { get; set; }
    /// <summary>Необов'язкова причина скасування (до 300 символів); чутливе — лише керівникам.</summary>
    public string? CancelReason { get; set; }
    /// <summary>SHA-256 (hex) публічного токена перегляду/скасування запису (TASK-688); сам токен не зберігається.</summary>
    public string? PublicTokenHash { get; set; }
    /// <summary>SHA-256 (hex) заголовка Idempotency-Key публічного POST; унікальний у межах tenant.</summary>
    public string? IdempotencyKeyHash { get; set; }
    /// <summary>SHA-256 (hex) відбитка тіла запиту: повтор ключа з іншим тілом відхиляється.</summary>
    public string? IdempotencyRequestHash { get; set; }

    public Location? Location { get; set; }
    public Specialist? Specialist { get; set; }
    public Service? Service { get; set; }
    public Client? Client { get; set; }
    public Promotion? Promotion { get; set; }
    public Coupon? Coupon { get; set; }
    public Campaign? Campaign { get; set; }
}

// ---------- Channels & conversations ----------

public class Channel : TenantEntity
{
    public Guid? LocationId { get; set; }
    public ChannelType Type { get; set; }
    public string Name { get; set; } = null!;
    /// <summary>Ciphertext only — encryption/decryption happens in the channels integration layer.</summary>
    public string? CredentialsEncrypted { get; set; }
    /// <summary>Last 4 chars of the secret, for masked display in the API.</summary>
    public string? CredentialsLast4 { get; set; }
    /// <summary>jsonb: non-secret channel settings.</summary>
    public string? Settings { get; set; }
    public bool IsActive { get; set; } = true;
    /// <summary>§36.2: id акаунта у провайдера (виведений із токена); унікальний на всю платформу разом із <see cref="Type"/>.</summary>
    public string? ExternalAccountId { get; set; }
    /// <summary>§36.2: лише для показу (@username, назва бота), не для маршрутизації.</summary>
    public string? ExternalAccountLabel { get; set; }
    public DateTimeOffset? ExternalAccountVerifiedAt { get; set; }
    public DateTimeOffset? LastInboundAt { get; set; }
    /// <summary>§36.2: лише код (a-z, 0-9, _), без тексту провайдера; заповнюється разом з <see cref="LastErrorAt"/>.</summary>
    public string? LastError { get; set; }
    public DateTimeOffset? LastErrorAt { get; set; }

    public Location? Location { get; set; }
}

public class Conversation : TenantEntity
{
    public Guid ChannelId { get; set; }
    public Guid? ClientId { get; set; }
    /// <summary>Chat/thread id in the external channel.</summary>
    public string ExternalChatId { get; set; } = null!;
    public ConversationStatus Status { get; set; } = ConversationStatus.Open;
    public DateTimeOffset? LastMessageAt { get; set; }
    // TASK-736 (§22.3): inbox і стан розмови
    public DateTimeOffset? AwaitingStaffSince { get; set; }
    public DateTimeOffset? StaffLastReadAt { get; set; }
    public DateTimeOffset? StaffRepliedAt { get; set; }
    public DateTimeOffset? HandoffAt { get; set; }
    /// <summary>«Стоп» від клієнта, якого ще немає в beauty_clients.</summary>
    public DateTimeOffset? RemindersStopAt { get; set; }
    /// <summary>reminder_choice; усі три pending_prompt* заповнені разом або жодне.</summary>
    public string? PendingPrompt { get; set; }
    public Guid? PendingPromptAppointmentId { get; set; }
    public DateTimeOffset? PendingPromptExpiresAt { get; set; }
    /// <summary>TASK-767 (§25.3): у клієнта висить reply-keyboard (прибирається наступним вихідним без inline-кнопок).</summary>
    public DateTimeOffset? ReplyKeyboardOpenAt { get; set; }
    /// <summary>TASK-724 (§21.4): active | handoff.</summary>
    public string AiState { get; set; } = "active";
    public string? HandoffReason { get; set; }
    public DateTimeOffset? AiPausedUntil { get; set; }
    /// <summary>Lease ходу ШІ: умовний UPDATE (ai_lease_until &lt; now()) дає одного виконавця на розмову.</summary>
    public DateTimeOffset? AiLeaseUntil { get; set; }
    public Guid? AiLeaseOwner { get; set; }
    /// <summary>TASK-776 (§26.3): пропозиція розмови після кнопки кампанії / коду; усі три поля разом або жодне з offer_until.</summary>
    public Guid? OfferCampaignId { get; set; }
    public Guid? OfferCouponId { get; set; }
    public DateTimeOffset? OfferUntil { get; set; }
    /// <summary>Мова спілкування бота в цьому чаті: <c>en</c> | <c>uk</c>. NULL - клієнт ще не обирав, діє типова (англійська).</summary>
    public string? Language { get; set; }
    /// <summary>§36.2: очищене ім'я відправника з каналу (1-60 символів).</summary>
    public string? ContactDisplayName { get; set; }

    public Channel? Channel { get; set; }
    public Client? Client { get; set; }
    public Appointment? PendingPromptAppointment { get; set; }
    public Campaign? OfferCampaign { get; set; }
    public Coupon? OfferCoupon { get; set; }
}

public class Message : TenantEntity
{
    public Guid ConversationId { get; set; }
    public MessageDirection Direction { get; set; }
    public MessageSenderType SenderType { get; set; }
    public string Body { get; set; } = null!;
    public string? ExternalMessageId { get; set; }
    public DateTimeOffset SentAt { get; set; }
    /// <summary>received (inbound) | held (TASK-736: під час handoff) | draft | pending (outbox) | sent | failed. CHECK на status немає.</summary>
    public string Status { get; set; } = "received";
    /// <summary>TASK-724 (§21.4): text | command | unsupported; TASK-749 (§23.3): callback (натискання інлайн-кнопки).</summary>
    public string Kind { get; set; } = "text";
    /// <summary>TASK-749 (§23.3): нейтральна розкладка клавіатури вихідного (jsonb-об'єкт ≤ 4096 байт); null = без кнопок. Не віддається API.</summary>
    public string? Actions { get; set; }
    /// <summary>TASK-749: callback_data натискання (≤ 64); лише для kind=callback; null, якщо формат невалідний.</summary>
    public string? CallbackData { get; set; }
    /// <summary>TASK-749: Telegram message_id повідомлення, під яким натиснули (≤ 32); лише для kind=callback.</summary>
    public string? CallbackMessageRef { get; set; }
    /// <summary>TASK-767 (§25.3): тимчасовий E.164 власного контакту (лише kind=contact, verdict=own); обнуляється конвеєром у транзакції обробки і sweeper-ом ≤ 24 год. Не віддається API.</summary>
    public string? ContactPhone { get; set; }
    /// <summary>TASK-767: own | foreign | invalid; лише для kind=contact.</summary>
    public string? ContactVerdict { get; set; }
    /// <summary>TASK-736: автор відповіді менеджера; лише для sender_type = staff.</summary>
    public Guid? SenderUserId { get; set; }
    public int Attempts { get; set; }
    public string? LastError { get; set; }
    /// <summary>Dedup of webhook redeliveries, e.g. "telegram:12345"; unique per tenant when set.</summary>
    public string? IdempotencyKey { get; set; }

    public Conversation? Conversation { get; set; }
}

public class AiAction : TenantEntity
{
    public Guid? ConversationId { get; set; }
    public Guid? AppointmentId { get; set; }
    public string ToolName { get; set; } = null!;
    /// <summary>jsonb: tool arguments proposed by the AI.</summary>
    public string Payload { get; set; } = null!;
    public AiActionStatus Status { get; set; } = AiActionStatus.Proposed;
    /// <summary>jsonb: execution result.</summary>
    public string? Result { get; set; }
    public string? Error { get; set; }
    public Guid? ConfirmedByUserId { get; set; }
    public DateTimeOffset? ConfirmedAt { get; set; }
    public DateTimeOffset? ExecutedAt { get; set; }

    public Conversation? Conversation { get; set; }
    public Appointment? Appointment { get; set; }
}

// ---------- Reminders & payments ----------

public class Reminder : TenantEntity
{
    public Guid AppointmentId { get; set; }
    public DateTimeOffset ScheduledAt { get; set; }
    public ReminderStatus Status { get; set; } = ReminderStatus.Scheduled;
    public DateTimeOffset? SentAt { get; set; }
    public string? Error { get; set; }
    // TASK-736 (§22.3). NULL offset_minutes = спадковий рядок (offset беруть з reminder_option).
    public short? OffsetMinutes { get; set; }
    /// <summary>telegram | auto.</summary>
    public string? Method { get; set; }
    /// <summary>starts_at запису на момент планування; воркер порівнює з поточним (інакше skipped:replanned).</summary>
    public DateTimeOffset? PlannedStartsAt { get; set; }
    /// <summary>Лише код (§22.4), без тексту й ПД.</summary>
    public string? SkipReason { get; set; }
    public Guid? MessageId { get; set; }

    public Appointment? Appointment { get; set; }
}

public class Payment : TenantEntity
{
    /// <summary>Рівно одне з AppointmentId / ProductOrderId (ck_beauty_payments_subject, ADR-026 §2.7).</summary>
    public Guid? AppointmentId { get; set; }
    public Guid? ProductOrderId { get; set; }
    public decimal Amount { get; set; }
    public PaymentMethod Method { get; set; }
    public PaymentStatus Status { get; set; } = PaymentStatus.Pending;
    public string? Provider { get; set; }
    public string? ProviderPaymentId { get; set; }
    public DateTimeOffset? PaidAt { get; set; }

    public Appointment? Appointment { get; set; }
}

// ---------- Cancellation settings (TASK-685): один рядок на tenant, відсутній рядок = значення за замовчуванням ----------

public class CancellationSettingsRow : TenantEntity
{
    public int WindowHours { get; set; } = 12;
    public int RefundPercentInWindow { get; set; } = 50;
    public int RefundPercentOutside { get; set; } = 100;
    public bool DeductFee { get; set; }
    public int FeePercent { get; set; }
    public bool ShowTermsToClient { get; set; } = true;
    public string? CustomTermsText { get; set; }
}
