using System.Net;
using System.Text.Json;
using BeautyCrm.Application.Features.BeautyAuth;
using BeautyCrm.Infrastructure.Data.Entities;
using BeautyCrm.Tests.Auth;
using static BeautyCrm.Tests.Auth.AuthApiFixture;

namespace BeautyCrm.Tests.Beauty;

/// <summary>§19.7: GET /analytics/network/breakdown на реальному PostgreSQL (RLS).</summary>
public sealed class AnalyticsNetworkBreakdownTests(AuthApiFixture fx) : IClassFixture<AuthApiFixture>
{
    private static readonly string[] DayKeys = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
    private static readonly string AllDays =
        "{" + string.Join(",", DayKeys.Select(d => $"\"{d}\":[{{\"from\":\"09:00\",\"to\":\"18:00\"}}]")) + "}";

    private const string Range = "from=2026-06-01&to=2026-06-30";

    private void NeedDb() => Skip.If(fx.SkipReason is not null, fx.SkipReason);

    private sealed record Env(TenantSeed Tenant, string Owner, Guid Location, Guid S1, Guid S2);

    private static DateTimeOffset Utc(int m, int d) => new(2026, m, d, 10, 0, 0, TimeSpan.Zero);

    private async Task<Env> SeedAsync(bool withData)
    {
        var tenant = await fx.CreateTenantAsync();
        var owner = await fx.LoginAsync(tenant.Slug, tenant.OwnerEmail);
        await using var ctx = fx.Db.CreateContext(tenant.TenantId);
        var loc = new Location { Name = "A", Timezone = "UTC" };
        var s1 = new Specialist { FullName = "Alpha" };
        var s2 = new Specialist { FullName = "Beta" };
        ctx.AddRange(loc, s1, s2);
        await ctx.SaveChangesAsync();
        ctx.Add(new SpecialistLocation { SpecialistId = s1.Id, LocationId = loc.Id, WorkingHours = AllDays });
        await ctx.SaveChangesAsync();
        if (withData)
        {
            var hair = new Service { Name = "Cut", DurationMinutes = 60, Category = " Hair " };
            var nails = new Service { Name = "Manicure", DurationMinutes = 60, Category = "Nails" };
            var none = new Service { Name = "Other", DurationMinutes = 60, Category = "  " };
            var c1 = new Client { FullName = "C1", CreatedAt = Utc(1, 5) };
            var c2 = new Client { FullName = "C2", CreatedAt = Utc(6, 5) };
            var c3 = new Client { FullName = "C3", CreatedAt = Utc(5, 15) };
            ctx.AddRange(hair, nails, none, c1, c2, c3);
            await ctx.SaveChangesAsync();
            Appointment A(Client c, Specialist s, Service sv, DateTimeOffset at, AppointmentStatus st, decimal orig, decimal fin,
                PaymentMethod? pay, AppointmentSource src)
            {
                var a = new Appointment
                {
                    LocationId = loc.Id, SpecialistId = s.Id, ServiceId = sv.Id, ClientId = c.Id, StartsAt = at, DurationMinutes = 60,
                    Status = st, Source = src, PriceOriginal = orig, PriceFinal = fin, PaymentMethod = pay,
                };
                if (st == AppointmentStatus.Cancelled) { a.CancelledAt = at; a.CancelledByType = "system"; }
                return a;
            }
            const AppointmentStatus done = AppointmentStatus.Completed;
            ctx.AddRange(
                A(c1, s1, hair, Utc(5, 10), done, 100, 100, PaymentMethod.Cash, AppointmentSource.Admin), // попередній період
                A(c1, s1, hair, Utc(6, 10), done, 120, 100, PaymentMethod.Card, AppointmentSource.Online),
                A(c1, s1, hair, Utc(6, 11), done, 200, 200, PaymentMethod.Cash, AppointmentSource.Admin),
                A(c2, s1, nails, Utc(6, 12), done, 300, 250, PaymentMethod.Card, AppointmentSource.Telegram),
                A(c2, s2, none, Utc(6, 13), done, 400, 400, null, AppointmentSource.Admin),
                A(c3, s2, hair, Utc(6, 14), AppointmentStatus.Cancelled, 100, 100, null, AppointmentSource.Instagram),
                A(c3, s2, hair, Utc(6, 15), AppointmentStatus.NoShow, 100, 100, null, AppointmentSource.Admin));
            await ctx.SaveChangesAsync();
        }
        return new Env(tenant, owner.AccessToken, loc.Id, s1.Id, s2.Id);
    }

    private Task<HttpResponseMessage> Send(string? token, string query) =>
        fx.Send(HttpMethod.Get, "/api/beauty/analytics/network/breakdown?" + query, bearer: token);

    private async Task<JsonElement> Ok(string token, string query)
    {
        var r = await Send(token, query);
        Assert.True(r.StatusCode == HttpStatusCode.OK, $"{query} -> {(int)r.StatusCode}: {await r.Content.ReadAsStringAsync()}");
        return await Read<JsonElement>(r);
    }

    [SkippableFact]
    public async Task aggregates_on_seeded_data_with_previous()
    {
        NeedDb();
        var e = await SeedAsync(withData: true);
        var j = await Ok(e.Owner, Range + "&compare=1");

        Assert.Equal("2026-06-01", j.GetProperty("fromDate").GetString());
        Assert.Equal("UTC", j.GetProperty("timezone").GetString());
        Assert.Equal(70m, j.GetProperty("discountTotal").GetDecimal());
        Assert.Equal(1, j.GetProperty("newClients").GetInt32()); // C2 (C3 створений у травні)
        Assert.Equal(1, j.GetProperty("returningClients").GetInt32()); // C1: completed у травні

        var cats = j.GetProperty("categories").EnumerateArray().ToList();
        Assert.Equal(JsonValueKind.Null, cats[0].GetProperty("category").ValueKind); // порожня/пробільна категорія -> null, 400
        Assert.Equal(400m, cats[0].GetProperty("revenue").GetDecimal());
        Assert.Equal("Hair", cats[1].GetProperty("category").GetString()); // trim
        Assert.Equal(2, cats[1].GetProperty("completed").GetInt32());
        Assert.Equal(300m, cats[1].GetProperty("revenue").GetDecimal());
        Assert.Equal("Nails", cats[2].GetProperty("category").GetString());

        var sp = j.GetProperty("specialists").EnumerateArray().ToList();
        Assert.Equal(2, sp.Count);
        Assert.Equal(e.S1, sp[0].GetProperty("specialistId").GetGuid()); // 550 > 400
        Assert.Equal("Hair", sp[0].GetProperty("topCategory").GetString());
        Assert.Equal(3, sp[0].GetProperty("appointments").GetInt32());
        Assert.Equal(550m, sp[0].GetProperty("revenue").GetDecimal());
        Assert.Equal(0.5m, sp[0].GetProperty("rebookRate").GetDecimal()); // C1 x2, C2 x1
        Assert.Equal(Math.Round(180m / (540 * 30), 4), sp[0].GetProperty("load").GetDecimal());
        Assert.Equal(e.S2, sp[1].GetProperty("specialistId").GetGuid());
        Assert.Equal(JsonValueKind.Null, sp[1].GetProperty("topCategory").ValueKind);
        Assert.Equal((3, 1, 1, 1), (sp[1].GetProperty("appointments").GetInt32(), sp[1].GetProperty("completed").GetInt32(),
            sp[1].GetProperty("cancelled").GetInt32(), sp[1].GetProperty("noShow").GetInt32()));
        Assert.Equal(0m, sp[1].GetProperty("rebookRate").GetDecimal());
        Assert.Equal(JsonValueKind.Null, sp[1].GetProperty("load").ValueKind); // немає доступних хвилин

        var src = j.GetProperty("sources").EnumerateArray().Select(x => (x.GetProperty("source").GetString(), x.GetProperty("appointments").GetInt32(),
            x.GetProperty("revenue").GetDecimal())).ToList();
        Assert.Equal([("admin", 3, 600m), ("online", 1, 100m), ("telegram", 1, 250m), ("instagram", 1, 0m)], src);

        var pay = j.GetProperty("payments").EnumerateArray().Select(x => (x.GetProperty("method").GetString(), x.GetProperty("completed").GetInt32(),
            x.GetProperty("revenue").GetDecimal())).ToList();
        Assert.Equal([("card", 2, 350m), ("cash", 1, 200m)], pay); // запис без способу не включено

        var prev = j.GetProperty("previous");
        Assert.Equal(0m, prev.GetProperty("discountTotal").GetDecimal());
        Assert.Equal(1, prev.GetProperty("newClients").GetInt32()); // C3
        Assert.Equal(0, prev.GetProperty("returningClients").GetInt32());
    }

    [SkippableFact]
    public async Task previous_absent_without_compare_and_other_tenant_is_isolated()
    {
        NeedDb();
        var e = await SeedAsync(withData: false);
        await SeedAsync(withData: true); // чужі дані не потрапляють
        var j = await Ok(e.Owner, Range);
        Assert.True(!j.TryGetProperty("previous", out var p) || p.ValueKind == JsonValueKind.Null);
        Assert.Equal(0m, j.GetProperty("discountTotal").GetDecimal());
        Assert.Empty(j.GetProperty("categories").EnumerateArray());
        Assert.Empty(j.GetProperty("sources").EnumerateArray());
        Assert.Empty(j.GetProperty("payments").EnumerateArray());
        Assert.Empty(j.GetProperty("specialists").EnumerateArray().Where(s => s.GetProperty("appointments").GetInt32() > 0));
    }

    [SkippableFact]
    public async Task auth_and_range_validation()
    {
        NeedDb();
        var e = await SeedAsync(withData: false);
        var admin = await fx.InviteAndLoginAsync(e.Tenant, e.Owner, Roles.Admin);
        var specialist = await fx.InviteAndLoginAsync(e.Tenant, e.Owner, Roles.Specialist, e.S1);

        Assert.Equal(HttpStatusCode.OK, (await Send(admin.AccessToken, Range)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await Send(specialist.AccessToken, Range)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await Send(null, Range)).StatusCode);

        foreach (var bad in new[] { "from=2026-06-30&to=2026-06-01", "from=2026-02-30&to=2026-03-01", "from=2025-01-01&to=2026-06-30",
                                    "from=2026-06-01T00:00:00Z&to=2026-06-30T00:00:00Z", "from=x&to=y" })
        {
            var r = await Send(e.Owner, bad);
            Assert.Equal(HttpStatusCode.UnprocessableEntity, r.StatusCode);
            Assert.Equal("invalid_range", (await Read<JsonElement>(r)).GetProperty("code").GetString());
        }
    }
}
