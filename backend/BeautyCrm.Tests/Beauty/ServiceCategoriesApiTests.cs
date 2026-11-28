using System.Net;
using System.Text.Json;
using BeautyCrm.Application.Features.BeautyAuth;
using BeautyCrm.Tests.Auth;
using BeautyCrm.Tests.Regression;
using static BeautyCrm.Tests.Auth.AuthApiFixture;

namespace BeautyCrm.Tests.Beauty;

/// <summary>Контракт §34: GET/PUT /api/beauty/service-categories (колір категорії послуг) на реальному PostgreSQL (RLS). Без БД пропускаються.</summary>
public sealed class ServiceCategoriesApiTests(AuthApiFixture fx) : IClassFixture<AuthApiFixture>
{
    private const string Url = "/api/beauty/service-categories";
    private readonly RegressionHarness _h = new(fx);

    private void NeedDb() => Skip.If(fx.SkipReason is not null, fx.SkipReason);
    private static async Task<JsonElement> J(HttpResponseMessage r) => await Read<JsonElement>(r);
    private Task<HttpResponseMessage> Put(string token, object body) => fx.Send(HttpMethod.Put, Url, body, token);

    [SkippableFact]
    public async Task upsert_creates_updates_is_case_insensitive_and_null_deletes()
    {
        NeedDb();
        var salon = await _h.CreateSalonAsync();
        var t = salon.OwnerToken;

        var created = await Put(t, new { name = "  Hair  ", color = "hair" });
        Assert.Equal(HttpStatusCode.OK, created.StatusCode);
        var c = await J(created);
        Assert.Equal("Hair", c.GetProperty("name").GetString());
        Assert.Equal("hair", c.GetProperty("color").GetString());

        // інший регістр = той самий запис; назва оновлюється до останньої заданої
        var upd = await J(await Put(t, new { name = "HAIR", color = "rose" }));
        Assert.Equal("HAIR", upd.GetProperty("name").GetString());
        var list = await J(await fx.Send(HttpMethod.Get, Url, null, t));
        var only = Assert.Single(list.EnumerateArray());
        Assert.Equal("HAIR", only.GetProperty("name").GetString());
        Assert.Equal("rose", only.GetProperty("color").GetString());

        await Put(t, new { name = "Nails", color = "nails" });
        Assert.Equal(2, (await J(await fx.Send(HttpMethod.Get, Url, null, t))).GetArrayLength());

        // null видаляє (регістр не важливий); повторне видалення ідемпотентне
        var del = await Put(t, new { name = "hair", color = (string?)null });
        Assert.Equal(HttpStatusCode.OK, del.StatusCode);
        var d = await J(del);
        Assert.Equal(JsonValueKind.Null, d.GetProperty("color").ValueKind);
        Assert.Equal(HttpStatusCode.OK, (await Put(t, new { name = "hair", color = (string?)null })).StatusCode);
        var left = Assert.Single((await J(await fx.Send(HttpMethod.Get, Url, null, t))).EnumerateArray());
        Assert.Equal("Nails", left.GetProperty("name").GetString());
    }

    [SkippableTheory]
    [InlineData("Hair", "purple")]
    [InlineData("Hair", "")]
    [InlineData("   ", "hair")]
    [InlineData(null, "hair")]
    public async Task invalid_name_or_color_is_422(string? name, string color)
    {
        NeedDb();
        var salon = await _h.CreateSalonAsync();
        var r = await Put(salon.OwnerToken, new { name, color });
        Assert.Equal(HttpStatusCode.UnprocessableEntity, r.StatusCode);
        Assert.Empty((await J(await fx.Send(HttpMethod.Get, Url, null, salon.OwnerToken))).EnumerateArray());
    }

    [SkippableFact]
    public async Task name_longer_than_100_is_422()
    {
        NeedDb();
        var salon = await _h.CreateSalonAsync();
        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await Put(salon.OwnerToken, new { name = new string('x', 101), color = "hair" })).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await Put(salon.OwnerToken, new { name = new string('x', 100), color = "hair" })).StatusCode);
    }

    [SkippableFact]
    public async Task categories_are_isolated_per_tenant()
    {
        NeedDb();
        var a = await _h.CreateSalonAsync();
        var b = await _h.CreateSalonAsync();
        await Put(a.OwnerToken, new { name = "Hair", color = "hair" });
        Assert.Empty((await J(await fx.Send(HttpMethod.Get, Url, null, b.OwnerToken))).EnumerateArray());
        // та сама назва в іншому tenant не конфліктує з унікальністю й не зачіпає чужий запис
        await Put(b.OwnerToken, new { name = "hair", color = "blue" });
        await Put(b.OwnerToken, new { name = "hair", color = (string?)null });
        var mine = Assert.Single((await J(await fx.Send(HttpMethod.Get, Url, null, a.OwnerToken))).EnumerateArray());
        Assert.Equal("hair", mine.GetProperty("color").GetString());
    }

    [SkippableFact]
    public async Task view_only_role_can_read_but_not_write()
    {
        NeedDb();
        var salon = await _h.CreateSalonAsync();
        await Put(salon.OwnerToken, new { name = "Hair", color = "hair" });
        var deputy = await fx.InviteAndLoginAsync(salon.Tenant, salon.OwnerToken, Roles.Deputy); // services.catalog = view
        Assert.Single((await J(await fx.Send(HttpMethod.Get, Url, null, deputy.AccessToken))).EnumerateArray());
        Assert.Equal(HttpStatusCode.Forbidden, (await Put(deputy.AccessToken, new { name = "Hair", color = "rose" })).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await fx.Send(HttpMethod.Get, Url)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await fx.Send(HttpMethod.Put, Url, new { name = "x", color = "hair" })).StatusCode);
    }
}
