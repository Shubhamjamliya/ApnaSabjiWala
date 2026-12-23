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
 * Price for tomorrow's delivery. Falls back to today's price when the seller has
 * not set one, and never exceeds today's price.
 */
export const getTomorrowPrice = (product: any, variation?: any): number => {
  const today = getTodayPrice(product, variation);
  // nextDay.price is product-wide, so it is only meaningful without multiple variations
  const productWide =
    (product.variations?.length || 0) <= 1 ? product.nextDay?.price : undefined;
  const tomorrow = Number(variation?.nextDayPrice || productWide || 0);
  return tomorrow > 0 ? Math.min(tomorrow, today) : today;
};

/** Struck-through price: today's price when tomorrow is cheaper, otherwise the MRP. */
export const getTomorrowComparePrice = (product: any, variation?: any): number => {
  const today = getTodayPrice(product, variation);
  if (getTomorrowPrice(product, variation) < today) return today;
  return Number(variation?.price || product.compareAtPrice || product.price || today);
};

/** Returns an error message if any variation has an unusable tomorrow price. */
export const validateTomorrowPrices = (variations: any[] = []): string | null => {
  for (const v of variations) {
    if (v.nextDayPrice === undefined || v.nextDayPrice === null || v.nextDayPrice === "") continue;
    const tomorrow = Number(v.nextDayPrice);
    const today = Number(v.discPrice) || Number(v.price);
    if (!Number.isFinite(tomorrow) || tomorrow <= 0 || tomorrow >= today) {
      return `Tomorrow price for ${v.title || v.value || "variation"} must be greater than 0 and less than today's price (${today})`;
    }
  }
  return null;
};
