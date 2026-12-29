/** Mongo filter for anything a customer can buy today. Older products have no flag and count as available. */
export const AVAILABLE_TODAY = { availableToday: { $ne: false } } as const;

export const TOMORROW_ONLY_MESSAGE =
  "This product is only available for tomorrow's delivery. Please order it from Book for Tomorrow.";

export const isAvailableToday = (product: any): boolean => product?.availableToday !== false;

/** Price a customer pays for the product/variation today. */
export const getTodayPrice = (product: any, variation?: any): number =>
  Number(
    variation?.discPrice ||
      product.discPrice ||
      variation?.price ||
      product.price ||
      0
  );

/**
 * Price for tomorrow's delivery. It may be lower or higher than today's price, and
 * falls back to today's price when the seller has not set one.
 */
export const getTomorrowPrice = (product: any, variation?: any): number => {
  // nextDay.price is product-wide, so it is only meaningful without multiple variations
  const productWide =
    (product.variations?.length || 0) <= 1 ? product.nextDay?.price : undefined;
  const tomorrow = Number(variation?.nextDayPrice || productWide || 0);
  return tomorrow > 0 ? tomorrow : getTodayPrice(product, variation);
};

/** Struck-through MRP. Equals tomorrow's price (nothing struck through) when that is higher. */
export const getTomorrowComparePrice = (product: any, variation?: any): number =>
  Math.max(
    Number(variation?.price || product.compareAtPrice || product.price || 0),
    getTomorrowPrice(product, variation)
  );

/** Returns an error message if any variation has an unusable tomorrow price. */
export const validateTomorrowPrices = (variations: any[] = []): string | null => {
  for (const v of variations) {
    if (v.nextDayPrice === undefined || v.nextDayPrice === null || v.nextDayPrice === "") continue;
    const tomorrow = Number(v.nextDayPrice);
    if (!Number.isFinite(tomorrow) || tomorrow <= 0) {
      return `Tomorrow price for ${v.title || v.value || "variation"} must be greater than 0`;
    }
  }
  return null;
};

/** A product has to be sold on at least one of the two days. */
export const validateAvailability = (product: any): string | null =>
  isAvailableToday(product) || product.nextDay?.enabled
    ? null
    : "Product must be available today, tomorrow or both";
