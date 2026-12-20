using BeautyCrm.Application.Features.BeautyBooking;

namespace BeautyCrm.Application.Features.BeautyCatalog;

// ---- послуги й ціни ----
public sealed record ServiceDto(Guid Id, string Name, string? Description, string? Category, int DurationMinutes, bool IsActive, decimal? NetworkPrice);
public sealed record UpsertServiceRequest(string Name, string? Description, string? Category, int DurationMinutes, bool IsActive = true);
// ---- кольори категорій послуг (§34) ----
public sealed record ServiceCategoryDto(string Name, string? Color);
public sealed record SetServiceCategoryColorRequest(string? Name, string? Color);
/// <summary>LocationId == null: мережева ціна; інакше override закладу.</summary>
public sealed record ServicePriceDto(Guid ServiceId, Guid? LocationId, decimal Price);
public sealed record SetPriceRequest(Guid? LocationId, decimal Price);

// ---- акції ----
public sealed record PromotionDto(
    Guid Id, string Name, string? Description, string DiscountType, decimal DiscountValue,
    DateTimeOffset? StartsAt, DateTimeOffset? EndsAt, bool IsActive, IReadOnlyList<Guid> LocationIds, IReadOnlyList<Guid> ServiceIds,
    string Access = "public", int ActiveCampaigns = 0);
public sealed record UpsertPromotionRequest(
    string Name, string? Description, string DiscountType, decimal DiscountValue,
    DateTimeOffset? StartsAt, DateTimeOffset? EndsAt, bool IsActive, IReadOnlyList<Guid>? LocationIds, IReadOnlyList<Guid>? ServiceIds,
    string? Access = null); // null: при створенні public, при оновленні без змін (§26.6)
public sealed record PricePreviewItem(
    Guid ServiceId, string ServiceName, decimal PriceOriginal, decimal PriceFinal, Guid? PromotionId, string? PromotionName);
public sealed record PricedService(Guid ServiceId, string Name, decimal Price);

public interface ICatalogStore
{
    Task<IReadOnlyList<ServiceDto>> ListServicesAsync(bool includeInactive, CancellationToken ct);
    Task<ServiceDto?> GetServiceAsync(Guid id, CancellationToken ct);
    Task<ServiceDto> CreateServiceAsync(UpsertServiceRequest req, CancellationToken ct);
    Task<ServiceDto?> UpdateServiceAsync(Guid id, UpsertServiceRequest req, CancellationToken ct);
    Task<IReadOnlyList<ServiceCategoryDto>> ListServiceCategoriesAsync(CancellationToken ct);
    /// <summary>Upsert за lower(name); color == null видаляє запис. Назва оновлюється до останньої заданої.</summary>
    Task<ServiceCategoryDto> SetServiceCategoryColorAsync(string name, string? color, CancellationToken ct);
    Task<IReadOnlyList<ServicePriceDto>> ListPricesAsync(Guid serviceId, CancellationToken ct);
    Task<bool> LocationExistsAsync(Guid locationId, CancellationToken ct);
    Task<ServicePriceDto> UpsertPriceAsync(Guid serviceId, Guid? locationId, decimal price, CancellationToken ct);
    /// <summary>Активні послуги з ціною для закладу (override або мережева); без ціни — пропускаються.</summary>
    Task<IReadOnlyList<PricedService>> ListPricedServicesAsync(Guid locationId, CancellationToken ct);

    Task<IReadOnlyList<PromotionDto>> ListPromotionsAsync(CancellationToken ct);
    Task<PromotionDto?> GetPromotionAsync(Guid id, CancellationToken ct);
    Task<bool> ReferencesExistAsync(IReadOnlyCollection<Guid> locationIds, IReadOnlyCollection<Guid> serviceIds, CancellationToken ct);
    Task<PromotionDto> CreatePromotionAsync(UpsertPromotionRequest req, CancellationToken ct);
    Task<PromotionDto?> UpdatePromotionAsync(Guid id, UpsertPromotionRequest req, CancellationToken ct);
    /// <summary>Чи є в акції кампанії у статусі scheduled|sending (§26.6 promotion_in_campaign).</summary>
    Task<bool> HasActiveCampaignAsync(Guid promotionId, CancellationToken ct) => Task.FromResult(false);
    /// <summary>
    /// TASK-790 (L6): виконати <paramref name="work"/> під замком акції (той самий, що бере підтвердження кампанії): перевірка «акція в кампанії»
    /// і зміна не розходяться з паралельним confirm. Типово - без замка.
    /// </summary>
    Task<T> UnderPromotionLockAsync<T>(Guid promotionId, Func<Task<T>> work, CancellationToken ct) => work();
}
