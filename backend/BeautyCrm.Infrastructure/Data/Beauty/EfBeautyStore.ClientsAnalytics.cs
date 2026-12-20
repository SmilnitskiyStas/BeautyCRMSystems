using BeautyCrm.Application.Features.BeautyAnalytics;
using BeautyCrm.Application.Features.BeautyBooking;
using BeautyCrm.Application.Features.BeautyClients;
using BeautyCrm.Application.Features.BeautyStaff;
using BeautyCrm.Infrastructure.Data.Entities;
using Microsoft.EntityFrameworkCore;

namespace BeautyCrm.Infrastructure.Data.Beauty;

public sealed partial class EfBeautyStore : IAnalyticsDetailsStore
{
    // ---------- клієнти ----------

    public async Task<IReadOnlyList<ClientDto>> ListAsync(string? search, int skip, int take, ClientScopeFilter? own, bool searchContacts, CancellationToken ct)
    {
        var q = db.Clients.AsNoTracking().Where(c => c.DeletedAt == null);
        if (own is { } o)
        {
            var sp = o.SpecialistId;
            var me = o.ActorUserId;
            q = q.Where(c => db.Appointments.Any(a => a.ClientId == c.Id && a.SpecialistId == sp
                && !(a.Status == AppointmentStatus.Cancelled && a.CreatedByUserId == me)));
        }
        if (!string.IsNullOrEmpty(search))
        {
            var pattern = $"%{search.Replace("\\", "\\\\").Replace("%", "\\%").Replace("_", "\\_")}%";
            q = q.Where(c => EF.Functions.ILike(c.FullName, pattern) || (searchContacts && c.Phone != null && EF.Functions.ILike(c.Phone, pattern)));
        }
        Guid? ownSp = own?.SpecialistId;
        var rows = await q.OrderBy(c => c.FullName).Skip(skip).Take(take).Select(c => new
        {
            Client = c,
            Visits = db.Appointments.Count(a => a.ClientId == c.Id && a.Status == AppointmentStatus.Completed && (ownSp == null || a.SpecialistId == ownSp)),
            LastVisit = db.Appointments.Where(a => a.ClientId == c.Id && a.Status == AppointmentStatus.Completed && (ownSp == null || a.SpecialistId == ownSp))
                .Max(a => (DateTimeOffset?)a.StartsAt),
            Cancelled = db.Appointments.Count(a => a.ClientId == c.Id && a.Status == AppointmentStatus.Cancelled && (ownSp == null || a.SpecialistId == ownSp)),
            CancelledByClient = db.Appointments.Count(a => a.ClientId == c.Id && a.Status == AppointmentStatus.Cancelled
                && a.CancelledByType == CancelledByTypes.Client && (ownSp == null || a.SpecialistId == ownSp)),
        }).ToListAsync(ct);
        return rows.Select(r => ToDto(r.Client, r.Visits, r.LastVisit, r.Cancelled, r.CancelledByClient)).ToList();
    }

    public async Task<ClientDetailDto?> GetDetailAsync(Guid id, ClientScopeFilter? own, CancellationToken ct)
    {
        var c = await db.Clients.AsNoTracking().FirstOrDefaultAsync(x => x.Id == id && x.DeletedAt == null, ct);
        if (c is null) return null;
        var historyQuery = db.Appointments.Where(a => a.ClientId == id);
        if (own is { } o) { var sp = o.SpecialistId; historyQuery = historyQuery.Where(a => a.SpecialistId == sp); } // own: лише записи власного профілю
        var history = await ProjectAsync(historyQuery.OrderByDescending(a => a.StartsAt), ct);
        var completed = history.Where(h => h.Status == "completed").ToList();
        var cancelled = history.Where(h => h.Status == "cancelled").ToList(); // історія містить і скасовані (§16), дані не видаляються
        var notes = await db.ClientNotes.AsNoTracking().Where(n => n.ClientId == id).OrderByDescending(n => n.CreatedAt)
            .Select(n => new ClientNoteDto(n.Id, n.AuthorUserId, n.Body, n.CreatedAt)).ToListAsync(ct);
        // TASK-769 (§25.7): статус телефону, джерело, згода, pending, можливий дубль (видалений не віддається)
        ClientDuplicateDto? duplicate = null;
        if (c.DuplicateOfClientId is { } dupId)
        {
            var dups = db.Clients.AsNoTracking().Where(x => x.Id == dupId && x.DeletedAt == null);
            if (own is { } oo) // clients.view = own: дублікат поза scope не розкривається (id/ім'я)
            {
                var osp = oo.SpecialistId;
                var me = oo.ActorUserId;
                dups = dups.Where(x => db.Appointments.Any(a => a.ClientId == x.Id && a.SpecialistId == osp
                    && !(a.Status == AppointmentStatus.Cancelled && a.CreatedByUserId == me)));
            }
            duplicate = await dups.Select(x => new ClientDuplicateDto(x.Id, x.FullName)).FirstOrDefaultAsync(ct);
        }
        var pending = c.PhonePending is not null && c.PhonePendingSource is not null && c.PhonePendingAt is not null
            ? new ClientPhonePendingDto(c.PhonePending, c.PhonePendingSource, c.PhonePendingAt.Value) : null;
        var consent = await db.MarketingConsents.AsNoTracking().Where(m => m.ClientId == id && m.Channel == "telegram")
            .Select(m => new ClientMarketingDto(m.Level, m.UpdatedAt)).FirstOrDefaultAsync(ct);
        var dto = ToDto(c, completed.Count, completed.Count == 0 ? null : completed.Max(h => h.StartsAt),
                cancelled.Count, cancelled.Count(h => h.CancelledBy?.Type == CancelledByTypes.Client))
            with { HasPhone = !string.IsNullOrWhiteSpace(c.Phone), PhoneSource = c.PhoneSource, CallConsentAt = c.CallConsentAt,
                   PhonePending = pending, PossibleDuplicate = duplicate, Marketing = consent ?? new ClientMarketingDto("none", null) };
        return new ClientDetailDto(dto, notes, history);
    }

    /// <summary>Порівняння за цифрами (§25.5.3/§25.7): сумісність зі спадковими ненормалізованими номерами.</summary>
    public async Task<bool> PhoneExistsAsync(string phone, CancellationToken ct) =>
        (await FindClientIdsByPhoneAsync(phone, null, 1, ct)).Count > 0;

    public async Task<ClientDto> CreateAsync(CreateClientRequest r, CancellationToken ct)
    {
        var c = new Client
        {
            Id = Guid.NewGuid(), FullName = r.FullName, Phone = r.Phone, Email = r.Email, BirthDate = r.BirthDate,
            MarketingConsent = false, // §26.4: згода лише кнопкою клієнта в чаті (таблиця згод); прапорець похідний, з staff-створення не береться
            PhoneSource = string.IsNullOrWhiteSpace(r.Phone) ? null : PhoneSources.Staff, // §25.7: staff-створення
        };
        db.Clients.Add(c);
        await db.SaveChangesAsync(ct);
        return ToDto(c, 0, null);
    }

    public async Task<ClientNoteDto?> AddNoteAsync(Guid clientId, Guid? authorUserId, string body, CancellationToken ct)
    {
        if (!await db.Clients.AnyAsync(c => c.Id == clientId && c.DeletedAt == null, ct)) return null;
        var n = new ClientNote { Id = Guid.NewGuid(), ClientId = clientId, AuthorUserId = authorUserId, Body = body };
        db.ClientNotes.Add(n);
        await db.SaveChangesAsync(ct);
        return new ClientNoteDto(n.Id, n.AuthorUserId, n.Body, n.CreatedAt);
    }

    private static ClientDto ToDto(Client c, int visits, DateTimeOffset? last, int cancelled = 0, int cancelledByClient = 0) =>
        new(c.Id, c.FullName, c.Phone, c.Email, c.BirthDate, c.MarketingConsent, c.Unsubscribed, visits, last, cancelled, cancelledByClient);

    // ---------- аналітика ----------

    public async Task<NetworkAnalytics> NetworkAsync(DateTimeOffset from, DateTimeOffset to, CancellationToken ct)
    {
        var groups = await db.Appointments.AsNoTracking().Where(a => a.StartsAt >= from && a.StartsAt < to)
            .GroupBy(a => a.Status)
            .Select(g => new { Status = g.Key, Count = g.Count(), Revenue = g.Sum(a => a.PriceFinal) }).ToListAsync(ct);
        int Count(AppointmentStatus s) => groups.FirstOrDefault(g => g.Status == s)?.Count ?? 0;
        var total = groups.Sum(g => g.Count);
        var completed = Count(AppointmentStatus.Completed);
        var revenue = groups.FirstOrDefault(g => g.Status == AppointmentStatus.Completed)?.Revenue ?? 0m;
        var newClients = await db.Clients.CountAsync(c => c.CreatedAt >= from && c.CreatedAt < to && c.DeletedAt == null, ct);
        return new NetworkAnalytics(from, to, total, completed, Count(AppointmentStatus.Cancelled), Count(AppointmentStatus.NoShow),
            revenue, completed == 0 ? 0m : Math.Round(revenue / completed, 2),
            total == 0 ? 0m : Math.Round((decimal)Count(AppointmentStatus.Cancelled) / total, 4), newClients);
    }

    public async Task<IReadOnlyList<LocationAnalytics>> LocationsAsync(DateTimeOffset from, DateTimeOffset to, CancellationToken ct)
    {
        var rows = await db.Appointments.AsNoTracking().Where(a => a.StartsAt >= from && a.StartsAt < to)
            .GroupBy(a => a.LocationId)
            .Select(g => new
            {
                LocationId = g.Key, Total = g.Count(),
                Completed = g.Count(a => a.Status == AppointmentStatus.Completed),
                Cancelled = g.Count(a => a.Status == AppointmentStatus.Cancelled),
                Revenue = g.Sum(a => a.Status == AppointmentStatus.Completed ? a.PriceFinal : 0m),
            }).ToListAsync(ct);
        var names = await db.Locations.AsNoTracking().ToDictionaryAsync(l => l.Id, l => l.Name, ct);
        return rows.Select(r => new LocationAnalytics(r.LocationId, names.GetValueOrDefault(r.LocationId, "?"), r.Total, r.Completed, r.Cancelled, r.Revenue))
            .OrderByDescending(r => r.Revenue).ToList();
    }

    public async Task<IReadOnlyList<PromotionAnalytics>> PromotionsAsync(DateTimeOffset from, DateTimeOffset to, CancellationToken ct)
    {
        var rows = await db.Appointments.AsNoTracking()
            .Where(a => a.StartsAt >= from && a.StartsAt < to && a.PromotionId != null && a.Status != AppointmentStatus.Cancelled)
            .GroupBy(a => a.PromotionId!.Value)
            .Select(g => new
            {
                PromotionId = g.Key, Uses = g.Count(), Discount = g.Sum(a => a.PriceOriginal - a.PriceFinal),
                Revenue = g.Sum(a => a.Status == AppointmentStatus.Completed ? a.PriceFinal : 0m),
            }).ToListAsync(ct);
        var names = await db.Promotions.AsNoTracking().ToDictionaryAsync(p => p.Id, p => p.Name, ct);
        return rows.Select(r => new PromotionAnalytics(r.PromotionId, names.GetValueOrDefault(r.PromotionId, "?"), r.Uses, r.Discount, r.Revenue))
            .OrderByDescending(r => r.Uses).ToList();
    }

    // ---------- аналітика: датний режим (§19) ----------
    //
    // Запис належить локальному дню СВОГО закладу: (starts_at AT TIME ZONE locations.timezone)::date. Попередній фільтр за UTC-вікном
    // [from 00:00 - 14 год, to+1 00:00 + 14 год) покриває будь-яку зону й дозволяє використати індекси (tenant_id, location_id, starts_at).
    // Tenant ізольовано RLS (сесійний app.tenant_id), тож явного фільтра за tenant_id немає.

    internal sealed class DailyRowEntity
    {
        public Guid LocationId { get; set; }
        public DateOnly Date { get; set; }
        public string Status { get; set; } = "";
        public int Count { get; set; }
        public decimal Revenue { get; set; }
        public decimal Cost { get; set; }
        public decimal MasterPayout { get; set; }
        public int WithoutCost { get; set; }
        public decimal RevenueWithoutCost { get; set; }
    }

    internal sealed class BusyRowEntity
    {
        public Guid LocationId { get; set; }
        public Guid SpecialistId { get; set; }
        public int Minutes { get; set; }
    }

    internal sealed class SpecialistStatEntity
    {
        public Guid SpecialistId { get; set; }
        public string Name { get; set; } = "";
        public bool IsActive { get; set; }
        public string Status { get; set; } = "";
        public int Count { get; set; }
        public decimal Revenue { get; set; }
    }

    internal sealed class ServiceStatEntity
    {
        public Guid ServiceId { get; set; }
        public string Name { get; set; } = "";
        public int Completed { get; set; }
        public decimal Revenue { get; set; }
    }

    internal sealed class PromotionStatEntity
    {
        public Guid PromotionId { get; set; }
        public string Name { get; set; } = "";
        public int Uses { get; set; }
        public decimal Discount { get; set; }
        public decimal Revenue { get; set; }
    }

    private static (DateTimeOffset From, DateTimeOffset To) UtcWindow(DateOnly from, DateOnly to) =>
        (new DateTimeOffset(from.ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc)).AddHours(-14),
         new DateTimeOffset(to.AddDays(1).ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc)).AddHours(14));

    public async Task<IReadOnlyList<AnalyticsLocation>> AnalyticsLocationsAsync(CancellationToken ct) =>
        await db.Locations.AsNoTracking().OrderBy(l => l.Name).ThenBy(l => l.Id)
            .Select(l => new AnalyticsLocation(l.Id, l.Name, l.Timezone, l.IsActive, l.ClosedWeekdays, l.WorkingHours)).ToListAsync(ct);

    public async Task<IReadOnlyList<DailyRow>> DailyAsync(DateOnly from, DateOnly to, Guid? locationId, CancellationToken ct)
    {
        var (wf, wt) = UtcWindow(from, to);
        var hasLocation = locationId is not null;
        var location = locationId ?? Guid.Empty;
        var rows = await db.Database.SqlQuery<DailyRowEntity>($"""
            SELECT a.location_id AS "location_id",
                   (a.starts_at AT TIME ZONE l.timezone)::date AS "date",
                   a.status AS "status",
                   count(*)::int AS "count",
                   COALESCE(sum(CASE WHEN a.status = 'completed' THEN a.price_final ELSE 0 END), 0) AS "revenue",
                   COALESCE(sum(CASE WHEN a.status = 'completed' THEN COALESCE(a.cost_snapshot, 0) ELSE 0 END), 0) AS "cost",
                   COALESCE(sum(CASE WHEN a.status = 'completed' THEN COALESCE(a.master_payout_snapshot, 0) ELSE 0 END), 0) AS "master_payout",
                   (count(*) FILTER (WHERE a.status = 'completed' AND a.cost_snapshot IS NULL))::int AS "without_cost",
                   COALESCE(sum(CASE WHEN a.status = 'completed' AND a.cost_snapshot IS NULL THEN a.price_final ELSE 0 END), 0) AS "revenue_without_cost"
            FROM beauty_appointments a
            JOIN beauty_locations l ON l.tenant_id = a.tenant_id AND l.id = a.location_id
            WHERE a.starts_at >= {wf} AND a.starts_at < {wt}
              AND ({hasLocation} = false OR a.location_id = {location})
              AND (a.starts_at AT TIME ZONE l.timezone)::date BETWEEN {from} AND {to}
            GROUP BY a.location_id, (a.starts_at AT TIME ZONE l.timezone)::date, a.status
            """).ToListAsync(ct);
        return rows.Select(r => new DailyRow(r.LocationId, r.Date, r.Status, r.Count, r.Revenue, r.Cost, r.MasterPayout, r.WithoutCost, r.RevenueWithoutCost)).ToList();
    }

    public async Task<IReadOnlyList<BusyRow>> BusyAsync(DateOnly from, DateOnly to, Guid? locationId, CancellationToken ct)
    {
        var (wf, wt) = UtcWindow(from, to);
        var hasLocation = locationId is not null;
        var location = locationId ?? Guid.Empty;
        var rows = await db.Database.SqlQuery<BusyRowEntity>($"""
            SELECT a.location_id AS "location_id", a.specialist_id AS "specialist_id", COALESCE(sum(a.duration_minutes), 0)::int AS "minutes"
            FROM beauty_appointments a
            JOIN beauty_locations l ON l.tenant_id = a.tenant_id AND l.id = a.location_id
            WHERE a.starts_at >= {wf} AND a.starts_at < {wt}
              AND a.status IN ('pending', 'confirmed', 'completed')
              AND ({hasLocation} = false OR a.location_id = {location})
              AND (a.starts_at AT TIME ZONE l.timezone)::date BETWEEN {from} AND {to}
            GROUP BY a.location_id, a.specialist_id
            """).ToListAsync(ct);
        return rows.Select(r => new BusyRow(r.LocationId, r.SpecialistId, r.Minutes)).ToList();
    }

    public async Task<IReadOnlyList<AnalyticsLink>> LinksAsync(Guid? locationId, CancellationToken ct) =>
        await db.SpecialistLocations.AsNoTracking().Where(sl => locationId == null || sl.LocationId == locationId)
            .Select(sl => new AnalyticsLink(sl.SpecialistId, sl.Specialist!.FullName, sl.Specialist!.IsActive, sl.LocationId, sl.IsActive, sl.WorkingHours))
            .ToListAsync(ct);

    public async Task<IReadOnlyList<AnalyticsSpan>> ClosuresAsync(DateOnly from, DateOnly to, Guid? locationId, CancellationToken ct) =>
        await db.LocationClosures.AsNoTracking()
            .Where(c => c.DateTo >= from && c.DateFrom <= to && (locationId == null || c.LocationId == locationId))
            .Select(c => new AnalyticsSpan(c.LocationId, c.DateFrom, c.DateTo)).ToListAsync(ct);

    public async Task<IReadOnlyList<AnalyticsSpan>> ApprovedAbsencesAsync(DateOnly from, DateOnly to, CancellationToken ct) =>
        await db.SpecialistAbsences.AsNoTracking()
            .Where(a => a.Status == AbsenceValues.Approved && a.DateTo >= from && a.DateFrom <= to)
            .Select(a => new AnalyticsSpan(a.SpecialistId, a.DateFrom, a.DateTo)).ToListAsync(ct);

    public Task<int> NewClientsAsync(DateTimeOffset fromUtc, DateTimeOffset toUtc, CancellationToken ct)
    {
        var from = fromUtc.ToUniversalTime();
        var to = toUtc.ToUniversalTime();
        return db.Clients.AsNoTracking().CountAsync(c => c.DeletedAt == null && c.CreatedAt >= from && c.CreatedAt < to, ct);
    }

    public async Task<IReadOnlyList<PromotionStatRow>> PromotionStatsAsync(DateOnly from, DateOnly to, CancellationToken ct)
    {
        var (wf, wt) = UtcWindow(from, to);
        var rows = await db.Database.SqlQuery<PromotionStatEntity>($"""
            SELECT a.promotion_id AS "promotion_id", p.name AS "name", count(*)::int AS "uses",
                   COALESCE(sum(a.price_original - a.price_final), 0) AS "discount",
                   COALESCE(sum(CASE WHEN a.status = 'completed' THEN a.price_final ELSE 0 END), 0) AS "revenue"
            FROM beauty_appointments a
            JOIN beauty_locations l ON l.tenant_id = a.tenant_id AND l.id = a.location_id
            JOIN beauty_promotions p ON p.tenant_id = a.tenant_id AND p.id = a.promotion_id
            WHERE a.starts_at >= {wf} AND a.starts_at < {wt}
              AND a.promotion_id IS NOT NULL AND a.status <> 'cancelled'
              AND (a.starts_at AT TIME ZONE l.timezone)::date BETWEEN {from} AND {to}
            GROUP BY a.promotion_id, p.name
            """).ToListAsync(ct);
        return rows.Select(r => new PromotionStatRow(r.PromotionId, r.Name, r.Uses, r.Discount, r.Revenue)).ToList();
    }

    public async Task<IReadOnlyList<SpecialistStatRow>> SpecialistStatsAsync(DateOnly from, DateOnly to, Guid locationId, CancellationToken ct)
    {
        var (wf, wt) = UtcWindow(from, to);
        var rows = await db.Database.SqlQuery<SpecialistStatEntity>($"""
            SELECT a.specialist_id AS "specialist_id", s.full_name AS "name", s.is_active AS "is_active", a.status AS "status",
                   count(*)::int AS "count",
                   COALESCE(sum(CASE WHEN a.status = 'completed' THEN a.price_final ELSE 0 END), 0) AS "revenue"
            FROM beauty_appointments a
            JOIN beauty_locations l ON l.tenant_id = a.tenant_id AND l.id = a.location_id
            JOIN beauty_specialists s ON s.tenant_id = a.tenant_id AND s.id = a.specialist_id
            WHERE a.starts_at >= {wf} AND a.starts_at < {wt} AND a.location_id = {locationId}
              AND (a.starts_at AT TIME ZONE l.timezone)::date BETWEEN {from} AND {to}
            GROUP BY a.specialist_id, s.full_name, s.is_active, a.status
            """).ToListAsync(ct);
        return rows.Select(r => new SpecialistStatRow(r.SpecialistId, r.Name, r.IsActive, r.Status, r.Count, r.Revenue)).ToList();
    }

    public async Task<IReadOnlyList<ServiceStatRow>> TopServicesAsync(DateOnly from, DateOnly to, Guid locationId, int take, CancellationToken ct)
    {
        var (wf, wt) = UtcWindow(from, to);
        var rows = await db.Database.SqlQuery<ServiceStatEntity>($"""
            SELECT a.service_id AS "service_id", sv.name AS "name", count(*)::int AS "completed", COALESCE(sum(a.price_final), 0) AS "revenue"
            FROM beauty_appointments a
            JOIN beauty_locations l ON l.tenant_id = a.tenant_id AND l.id = a.location_id
            JOIN beauty_services sv ON sv.tenant_id = a.tenant_id AND sv.id = a.service_id
            WHERE a.starts_at >= {wf} AND a.starts_at < {wt} AND a.location_id = {locationId} AND a.status = 'completed'
              AND (a.starts_at AT TIME ZONE l.timezone)::date BETWEEN {from} AND {to}
            GROUP BY a.service_id, sv.name


            """).ToListAsync(ct);
        return rows.Select(r => new ServiceStatRow(r.ServiceId, r.Name, r.Completed, r.Revenue))
            .OrderByDescending(r => r.Revenue).ThenBy(r => r.Name, StringComparer.Ordinal).ThenBy(r => r.ServiceId).Take(take).ToList();
    }

    // ---------- розріз мережі (§19.7) ----------

    internal sealed class ClientMixEntity
    {
        public decimal DiscountTotal { get; set; }
        public int ReturningClients { get; set; }
    }

    internal sealed class CategoryEntity
    {
        public string? Category { get; set; }
        public int Completed { get; set; }
        public decimal Revenue { get; set; }
    }

    internal sealed class SpecialistCategoryEntity
    {
        public Guid SpecialistId { get; set; }
        public string? Category { get; set; }
        public decimal Revenue { get; set; }
    }

    internal sealed class RebookEntity
    {
        public Guid SpecialistId { get; set; }
        public int Clients { get; set; }
        public int Rebooked { get; set; }
    }

    internal sealed class SourceEntity
    {
        public string Source { get; set; } = "";
        public int Appointments { get; set; }
        public decimal Revenue { get; set; }
    }

    internal sealed class PaymentEntity
    {
        public string Method { get; set; } = "";
        public int Completed { get; set; }
        public decimal Revenue { get; set; }
    }

    public async Task<ClientMixRow> ClientMixAsync(DateOnly from, DateOnly to, CancellationToken ct)
    {
        var (wf, wt) = UtcWindow(from, to);
        // «до початку періоду»: локальна дата попереднього completed (зона його закладу) < from; UTC-межа from+14 год покриває будь-яку зону
        var priorBefore = new DateTimeOffset(from.ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc)).AddHours(14);
        var row = (await db.Database.SqlQuery<ClientMixEntity>($"""
            WITH cur AS (
                SELECT a.client_id, a.price_original, a.price_final
                FROM beauty_appointments a
                JOIN beauty_locations l ON l.tenant_id = a.tenant_id AND l.id = a.location_id
                WHERE a.starts_at >= {wf} AND a.starts_at < {wt} AND a.status = 'completed'
                  AND (a.starts_at AT TIME ZONE l.timezone)::date BETWEEN {from} AND {to})
            SELECT COALESCE(sum(c.price_original - c.price_final), 0) AS "discount_total",
                   (SELECT count(DISTINCT c2.client_id) FROM cur c2
                    WHERE EXISTS (SELECT 1 FROM beauty_appointments p
                                  JOIN beauty_locations pl ON pl.tenant_id = p.tenant_id AND pl.id = p.location_id
                                  WHERE p.client_id = c2.client_id AND p.status = 'completed' AND p.starts_at < {priorBefore}
                                    AND (p.starts_at AT TIME ZONE pl.timezone)::date < {from}))::int AS "returning_clients"
            FROM cur c
            """).ToListAsync(ct)).Single();
        return new ClientMixRow(row.DiscountTotal, row.ReturningClients);
    }

    public async Task<NetworkBreakdownRows> NetworkBreakdownAsync(DateOnly from, DateOnly to, CancellationToken ct)
    {
        var (wf, wt) = UtcWindow(from, to);
        var categories = await db.Database.SqlQuery<CategoryEntity>($"""
            SELECT NULLIF(btrim(sv.category), '') AS "category", count(*)::int AS "completed", COALESCE(sum(a.price_final), 0) AS "revenue"
            FROM beauty_appointments a
            JOIN beauty_locations l ON l.tenant_id = a.tenant_id AND l.id = a.location_id
            JOIN beauty_services sv ON sv.tenant_id = a.tenant_id AND sv.id = a.service_id
            WHERE a.starts_at >= {wf} AND a.starts_at < {wt} AND a.status = 'completed'
              AND (a.starts_at AT TIME ZONE l.timezone)::date BETWEEN {from} AND {to}
            GROUP BY NULLIF(btrim(sv.category), '')
            """).ToListAsync(ct);
        var specialists = await db.Database.SqlQuery<SpecialistStatEntity>($"""
            SELECT a.specialist_id AS "specialist_id", s.full_name AS "name", s.is_active AS "is_active", a.status AS "status",
                   count(*)::int AS "count",
                   COALESCE(sum(CASE WHEN a.status = 'completed' THEN a.price_final ELSE 0 END), 0) AS "revenue"
            FROM beauty_appointments a
            JOIN beauty_locations l ON l.tenant_id = a.tenant_id AND l.id = a.location_id
            JOIN beauty_specialists s ON s.tenant_id = a.tenant_id AND s.id = a.specialist_id
            WHERE a.starts_at >= {wf} AND a.starts_at < {wt}
              AND (a.starts_at AT TIME ZONE l.timezone)::date BETWEEN {from} AND {to}
            GROUP BY a.specialist_id, s.full_name, s.is_active, a.status
            """).ToListAsync(ct);
        var specCategories = await db.Database.SqlQuery<SpecialistCategoryEntity>($"""
            SELECT a.specialist_id AS "specialist_id", NULLIF(btrim(sv.category), '') AS "category", COALESCE(sum(a.price_final), 0) AS "revenue"
            FROM beauty_appointments a
            JOIN beauty_locations l ON l.tenant_id = a.tenant_id AND l.id = a.location_id
            JOIN beauty_services sv ON sv.tenant_id = a.tenant_id AND sv.id = a.service_id
            WHERE a.starts_at >= {wf} AND a.starts_at < {wt} AND a.status = 'completed'
              AND (a.starts_at AT TIME ZONE l.timezone)::date BETWEEN {from} AND {to}
            GROUP BY a.specialist_id, NULLIF(btrim(sv.category), '')
            """).ToListAsync(ct);
        var rebook = await db.Database.SqlQuery<RebookEntity>($"""
            SELECT x.specialist_id AS "specialist_id", count(*)::int AS "clients", (count(*) FILTER (WHERE x.n >= 2))::int AS "rebooked"
            FROM (SELECT a.specialist_id, a.client_id, count(*) AS n
                  FROM beauty_appointments a
                  JOIN beauty_locations l ON l.tenant_id = a.tenant_id AND l.id = a.location_id
                  WHERE a.starts_at >= {wf} AND a.starts_at < {wt} AND a.status = 'completed'
                    AND (a.starts_at AT TIME ZONE l.timezone)::date BETWEEN {from} AND {to}
                  GROUP BY a.specialist_id, a.client_id) x
            GROUP BY x.specialist_id
            """).ToListAsync(ct);
        var sources = await db.Database.SqlQuery<SourceEntity>($"""
            SELECT a.source AS "source", count(*)::int AS "appointments",
                   COALESCE(sum(CASE WHEN a.status = 'completed' THEN a.price_final ELSE 0 END), 0) AS "revenue"
            FROM beauty_appointments a
            JOIN beauty_locations l ON l.tenant_id = a.tenant_id AND l.id = a.location_id
            WHERE a.starts_at >= {wf} AND a.starts_at < {wt}
              AND (a.starts_at AT TIME ZONE l.timezone)::date BETWEEN {from} AND {to}
            GROUP BY a.source
            """).ToListAsync(ct);
        var payments = await db.Database.SqlQuery<PaymentEntity>($"""
            SELECT a.payment_method AS "method", count(*)::int AS "completed", COALESCE(sum(a.price_final), 0) AS "revenue"
            FROM beauty_appointments a
            JOIN beauty_locations l ON l.tenant_id = a.tenant_id AND l.id = a.location_id
            WHERE a.starts_at >= {wf} AND a.starts_at < {wt} AND a.status = 'completed' AND a.payment_method IS NOT NULL
              AND (a.starts_at AT TIME ZONE l.timezone)::date BETWEEN {from} AND {to}
            GROUP BY a.payment_method
            """).ToListAsync(ct);
        return new NetworkBreakdownRows(
            categories.Select(r => new CategoryRow(r.Category, r.Completed, r.Revenue)).ToList(),
            specialists.Select(r => new SpecialistStatRow(r.SpecialistId, r.Name, r.IsActive, r.Status, r.Count, r.Revenue)).ToList(),
            specCategories.Select(r => new SpecialistCategoryRow(r.SpecialistId, r.Category, r.Revenue)).ToList(),
            rebook.Select(r => new SpecialistRebookRow(r.SpecialistId, r.Clients, r.Rebooked)).ToList(),
            sources.Select(r => new SourceRow(r.Source, r.Appointments, r.Revenue)).ToList(),
            payments.Select(r => new PaymentRow(r.Method, r.Completed, r.Revenue)).ToList());
    }

    // ---------- деталі періоду (§24.6.3) ----------

    internal sealed class DetailsLocationEntity
    {
        public Guid LocationId { get; set; }
        public string Name { get; set; } = "";
        public string Timezone { get; set; } = "";
        public int Appointments { get; set; }
        public int Completed { get; set; }
        public int Cancelled { get; set; }
        public int NoShow { get; set; }
        public decimal Revenue { get; set; }
        public decimal DiscountTotal { get; set; }
        public decimal Cost { get; set; }
        public decimal MasterPayout { get; set; }
        public int WithoutCost { get; set; }
        public decimal RevenueWithoutCost { get; set; }
    }

    internal sealed class DetailsItemEntity
    {
        public Guid AppointmentId { get; set; }
        public DateTimeOffset StartsAt { get; set; }
        public string LocalDate { get; set; } = "";
        public string LocalTime { get; set; } = "";
        public Guid LocationId { get; set; }
        public string LocationName { get; set; } = "";
        public Guid ServiceId { get; set; }
        public string ServiceName { get; set; } = "";
        public Guid SpecialistId { get; set; }
        public string SpecialistName { get; set; } = "";
        public Guid? PromotionId { get; set; }
        public string? PromotionName { get; set; }
        public decimal PriceOriginal { get; set; }
        public decimal PriceFinal { get; set; }
        public decimal? CostSnapshot { get; set; }
        public decimal? MasterPercentSnapshot { get; set; }
        public decimal? MasterPayoutSnapshot { get; set; }
    }

    public async Task<IReadOnlyList<DetailsLocationRow>> DetailsByLocationAsync(DateOnly from, DateOnly to, Guid? locationId, CancellationToken ct)
    {
        var (wf, wt) = UtcWindow(from, to);
        var hasLocation = locationId is not null;
        var location = locationId ?? Guid.Empty;
        var rows = await db.Database.SqlQuery<DetailsLocationEntity>($"""
            SELECT a.location_id AS "location_id", l.name AS "name", l.timezone AS "timezone",
                   count(*)::int AS "appointments",
                   (count(*) FILTER (WHERE a.status = 'completed'))::int AS "completed",
                   (count(*) FILTER (WHERE a.status = 'cancelled'))::int AS "cancelled",
                   (count(*) FILTER (WHERE a.status = 'no_show'))::int AS "no_show",
                   COALESCE(sum(a.price_final) FILTER (WHERE a.status = 'completed'), 0) AS "revenue",
                   COALESCE(sum(a.price_original - a.price_final) FILTER (WHERE a.status = 'completed'), 0) AS "discount_total",
                   COALESCE(sum(COALESCE(a.cost_snapshot, 0)) FILTER (WHERE a.status = 'completed'), 0) AS "cost",
                   COALESCE(sum(COALESCE(a.master_payout_snapshot, 0)) FILTER (WHERE a.status = 'completed'), 0) AS "master_payout",
                   (count(*) FILTER (WHERE a.status = 'completed' AND a.cost_snapshot IS NULL))::int AS "without_cost",
                   COALESCE(sum(a.price_final) FILTER (WHERE a.status = 'completed' AND a.cost_snapshot IS NULL), 0) AS "revenue_without_cost"
            FROM beauty_appointments a
            JOIN beauty_locations l ON l.tenant_id = a.tenant_id AND l.id = a.location_id
            WHERE a.starts_at >= {wf} AND a.starts_at < {wt}
              AND ({hasLocation} = false OR a.location_id = {location})
              AND (a.starts_at AT TIME ZONE l.timezone)::date BETWEEN {from} AND {to}
            GROUP BY a.location_id, l.name, l.timezone
            """).ToListAsync(ct);
        return rows.Select(r => new DetailsLocationRow(r.LocationId, r.Name, r.Timezone, r.Appointments, r.Completed, r.Cancelled, r.NoShow,
            r.Revenue, r.DiscountTotal, r.Cost, r.MasterPayout, r.WithoutCost, r.RevenueWithoutCost)).ToList();
    }

    public async Task<IReadOnlyList<DetailsItemRow>> DetailsPageAsync(
        DateOnly from, DateOnly to, Guid? locationId, DateTimeOffset? afterStartsAt, Guid? afterId, int take, CancellationToken ct)
    {
        var (wf, wt) = UtcWindow(from, to);
        var hasLocation = locationId is not null;
        var location = locationId ?? Guid.Empty;
        var hasCursor = afterStartsAt is not null && afterId is not null;
        var cursorAt = (afterStartsAt ?? DateTimeOffset.UnixEpoch).ToUniversalTime();
        var cursorId = afterId ?? Guid.Empty;
        var rows = await db.Database.SqlQuery<DetailsItemEntity>($"""
            SELECT a.id AS "appointment_id", a.starts_at AS "starts_at",
                   to_char(a.starts_at AT TIME ZONE l.timezone, 'YYYY-MM-DD') AS "local_date",
                   to_char(a.starts_at AT TIME ZONE l.timezone, 'HH24:MI') AS "local_time",
                   l.id AS "location_id", l.name AS "location_name",
                   sv.id AS "service_id", sv.name AS "service_name",
                   sp.id AS "specialist_id", sp.full_name AS "specialist_name",
                   a.promotion_id AS "promotion_id", pr.name AS "promotion_name",
                   a.price_original AS "price_original", a.price_final AS "price_final",
                   a.cost_snapshot AS "cost_snapshot", a.master_percent_snapshot AS "master_percent_snapshot",
                   a.master_payout_snapshot AS "master_payout_snapshot"
            FROM beauty_appointments a
            JOIN beauty_locations l ON l.tenant_id = a.tenant_id AND l.id = a.location_id
            JOIN beauty_services sv ON sv.tenant_id = a.tenant_id AND sv.id = a.service_id
            JOIN beauty_specialists sp ON sp.tenant_id = a.tenant_id AND sp.id = a.specialist_id
            LEFT JOIN beauty_promotions pr ON pr.tenant_id = a.tenant_id AND pr.id = a.promotion_id
            WHERE a.starts_at >= {wf} AND a.starts_at < {wt} AND a.status = 'completed'
              AND ({hasLocation} = false OR a.location_id = {location})
              AND (a.starts_at AT TIME ZONE l.timezone)::date BETWEEN {from} AND {to}
              AND ({hasCursor} = false OR (a.starts_at, a.id) > ({cursorAt}, {cursorId}))
            ORDER BY a.starts_at, a.id
            LIMIT {take}
            """).ToListAsync(ct);
        return rows.Select(r => new DetailsItemRow(r.AppointmentId, r.StartsAt, r.LocalDate, r.LocalTime, r.LocationId, r.LocationName,
            r.ServiceId, r.ServiceName, r.SpecialistId, r.SpecialistName, r.PromotionId, r.PromotionName, r.PriceOriginal, r.PriceFinal,
            r.CostSnapshot, r.MasterPercentSnapshot, r.MasterPayoutSnapshot)).ToList();
    }
}
