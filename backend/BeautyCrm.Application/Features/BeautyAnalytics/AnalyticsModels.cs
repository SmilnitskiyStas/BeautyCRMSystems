using System.Text.Json.Serialization;

namespace BeautyCrm.Application.Features.BeautyAnalytics;

// ---- відповіді датного режиму (§19). Legacy-записи (NetworkAnalytics/LocationAnalytics/PromotionAnalytics) не змінюються. ----

/// <summary>
/// Мережа за локальні дні [FromDate..ToDate] (§19.1). From/To — еталонні миттєвості (to виключно). Previous — лише при compare=true.
/// </summary>
public sealed record NetworkReport(
    string FromDate, string ToDate, string Timezone, DateTimeOffset From, DateTimeOffset To,
    int Appointments, int Completed, int Cancelled, int NoShow, decimal Revenue, decimal AverageCheck, decimal CancellationRate,
    int NewClients,
    decimal Cost, decimal MasterPayout, decimal NetIncome, decimal? MarginPercent, int WithoutCost, decimal RevenueWithoutCost,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] NetworkPrevious? Previous = null);

public sealed record NetworkPrevious(
    string FromDate, string ToDate, int Appointments, int Completed, int Cancelled, int NoShow, decimal Revenue,
    decimal AverageCheck, decimal CancellationRate, int NewClients,
    decimal Cost, decimal MasterPayout, decimal NetIncome, decimal? MarginPercent, int WithoutCost, decimal RevenueWithoutCost);

/// <summary>Load = busy / available (0..1, 4 знаки) або null, якщо доступних хвилин немає (§19.4).</summary>
public sealed record LocationReport(
    Guid LocationId, string Name, int Appointments, int Completed, int Cancelled, decimal Revenue,
    int NoShow, string Timezone, bool IsActive, int BusyMinutes, int AvailableMinutes, decimal? Load,
    decimal Cost, decimal MasterPayout, decimal NetIncome, decimal? MarginPercent, int WithoutCost,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] LocationPrevious? Previous = null);

public sealed record LocationPrevious(
    int Appointments, int Completed, int Cancelled, int NoShow, decimal Revenue, int BusyMinutes, int AvailableMinutes, decimal? Load,
    decimal Cost, decimal MasterPayout, decimal NetIncome, decimal? MarginPercent, int WithoutCost);

public sealed record PromotionReport(
    Guid PromotionId, string Name, int Uses, decimal DiscountTotal, decimal Revenue,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] PromotionPrevious? Previous = null);

public sealed record PromotionPrevious(int Uses, decimal DiscountTotal, decimal Revenue);

/// <summary>Фінансові поля (§24.6.2): cost/masterPayout - Σ знімків, netIncome = revenue - cost - masterPayout, withoutCost - completed без собівартості.</summary>
public sealed record SeriesPoint(string From, string To, int Appointments, int Completed, int Cancelled, int NoShow, decimal Revenue,
    decimal Cost, decimal MasterPayout, decimal NetIncome, int WithoutCost);

/// <summary>Granularity: day | week | month (§19.2).</summary>
public sealed record SeriesReport(string FromDate, string ToDate, string Timezone, string Granularity, IReadOnlyList<SeriesPoint> Points);

public sealed record BreakdownSpecialist(
    Guid SpecialistId, string Name, bool IsActive, int Appointments, int Completed, int Cancelled, int NoShow, decimal Revenue,
    int BusyMinutes, int AvailableMinutes, decimal? Load);

public sealed record BreakdownService(Guid ServiceId, string Name, int Completed, decimal Revenue);

public sealed record BreakdownReport(
    Guid LocationId, string Name, string Timezone, string FromDate, string ToDate, int BusyMinutes, int AvailableMinutes, decimal? Load,
    IReadOnlyList<BreakdownSpecialist> Specialists, IReadOnlyList<BreakdownService> Services);

// ---- розріз мережі (§19.7) ----

public sealed record BreakdownCategory(string? Category, int Completed, decimal Revenue);
public sealed record NetworkSpecialist(
    Guid SpecialistId, string Name, bool IsActive, string? TopCategory, int Appointments, int Completed, int Cancelled, int NoShow,
    decimal Revenue, decimal? RebookRate, decimal? Load);
public sealed record BreakdownSource(string Source, int Appointments, decimal Revenue);
public sealed record BreakdownPayment(string Method, int Completed, decimal Revenue);
public sealed record NetworkMixPrevious(decimal DiscountTotal, int NewClients, int ReturningClients);
public sealed record NetworkBreakdownReport(
    string FromDate, string ToDate, string Timezone, decimal DiscountTotal, int NewClients, int ReturningClients,
    IReadOnlyList<BreakdownCategory> Categories, IReadOnlyList<NetworkSpecialist> Specialists, IReadOnlyList<BreakdownSource> Sources,
    IReadOnlyList<BreakdownPayment> Payments, NetworkMixPrevious? Previous);

// ---- рядки порту даних (Infrastructure -> Application) ----

/// <summary>Σ знижок completed і клієнти completed-записів періоду, що мали completed до його початку.</summary>
public sealed record ClientMixRow(decimal DiscountTotal, int ReturningClients);
public sealed record CategoryRow(string? Category, int Completed, decimal Revenue);
/// <summary>Виручка completed: майстер × категорія (Category = null: без категорії).</summary>
public sealed record SpecialistCategoryRow(Guid SpecialistId, string? Category, decimal Revenue);
/// <summary>Клієнти майстра з ≥1 completed у періоді й з них ≥2.</summary>
public sealed record SpecialistRebookRow(Guid SpecialistId, int Clients, int Rebooked);
public sealed record SourceRow(string Source, int Appointments, decimal Revenue);
public sealed record PaymentRow(string Method, int Completed, decimal Revenue);
public sealed record NetworkBreakdownRows(
    IReadOnlyList<CategoryRow> Categories, IReadOnlyList<SpecialistStatRow> Specialists, IReadOnlyList<SpecialistCategoryRow> SpecialistCategories,
    IReadOnlyList<SpecialistRebookRow> Rebook, IReadOnlyList<SourceRow> Sources, IReadOnlyList<PaymentRow> Payments);

public sealed record AnalyticsLocation(
    Guid Id, string Name, string Timezone, bool IsActive, IReadOnlyList<string> ClosedWeekdays, string? WorkingHoursJson);

/// <summary>Зв'язок майстер-заклад з графіком (активність зв'язку й профілю потрібна для майбутніх днів, §19.4).</summary>
public sealed record AnalyticsLink(
    Guid SpecialistId, string SpecialistName, bool SpecialistActive, Guid LocationId, bool LinkActive, string? WorkingHoursJson);

/// <summary>Діапазон повних локальних дат: закриття закладу (OwnerId = заклад) або затверджена відсутність (OwnerId = майстер).</summary>
public sealed record AnalyticsSpan(Guid OwnerId, DateOnly From, DateOnly To);

/// <summary>Агрегат записів: заклад × локальна дата (зона закладу) × статус. Revenue/Cost/MasterPayout/WithoutCost - лише для completed (§24.5).</summary>
public sealed record DailyRow(Guid LocationId, DateOnly Date, string Status, int Count, decimal Revenue,
    decimal Cost = 0m, decimal MasterPayout = 0m, int WithoutCost = 0, decimal RevenueWithoutCost = 0m);

/// <summary>Σ тривалості записів pending/confirmed/completed майстра в закладі.</summary>
public sealed record BusyRow(Guid LocationId, Guid SpecialistId, int Minutes);

public sealed record SpecialistStatRow(Guid SpecialistId, string Name, bool IsActive, string Status, int Count, decimal Revenue);
public sealed record ServiceStatRow(Guid ServiceId, string Name, int Completed, decimal Revenue);
public sealed record PromotionStatRow(Guid PromotionId, string Name, int Uses, decimal Discount, decimal Revenue);
