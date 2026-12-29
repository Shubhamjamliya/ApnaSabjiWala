import { Product } from '../types/domain';

export interface CalculatedPrice {
  displayPrice: number;
  mrp: number;
  discount: number;
  hasDiscount: boolean;
}

export const calculateProductPrice = (product: any, variationSelector?: number | string): CalculatedPrice => {
  if (!product) {
    return {
      displayPrice: 0,
      mrp: 0,
      discount: 0,
      hasDiscount: false
    };
  }

  let variation;
  if (typeof variationSelector === 'number') {
    variation = product.variations?.[variationSelector];
  } else if (typeof variationSelector === 'string') {
    variation = product.variations?.find((v: any) =>
      v._id === variationSelector ||
      v.id === variationSelector ||
      v.name === variationSelector ||
      v.value === variationSelector ||
      v.title === variationSelector ||
      v.pack === variationSelector
    );

    // Fallback for 'Standard' to first variation if no exact match
    if (!variation && variationSelector === 'Standard' && product.variations?.length > 0) {
      variation = product.variations[0];
    }
  }

  // Fallback to first variation if no specific one selected/found but variations exist
  // Only if variationSelector was NOT provided (undefined). If it was provided but not found, we probably shouldn't default to 0?
  // Current behavior was: if index undefined, use index 0.
  if (!variation && product.variations?.length > 0 && variationSelector === undefined) {
    variation = product.variations[0];
  }

  const displayPrice = (variation?.discPrice && variation.discPrice > 0)
    ? variation.discPrice
    : (product.discPrice && product.discPrice > 0)
      ? product.discPrice
      : (variation?.price || product.price || 0);

  const mrp = variation?.price || product.mrp || product.compareAtPrice || product.price || 0;

  const hasDiscount = mrp > displayPrice;
  const discount = hasDiscount ? Math.round(((mrp - displayPrice) / mrp) * 100) : 0;

  return {
    displayPrice,
    mrp,
    discount,
    hasDiscount
  };
};

/**
 * Price for tomorrow's delivery, or null when the product is not sold for tomorrow.
 * Keep in step with getTomorrowPrice in backend/src/utils/nextDayPricing.ts.
 */
export const getTomorrowPrice = (product: any, variationIndex = 0): number | null => {
  if (!product?.nextDay?.enabled) return null;
  const variation = product.variations?.[variationIndex];
  const productWide = (product.variations?.length || 0) <= 1 ? product.nextDay.price : undefined;
  return Number(variation?.nextDayPrice || productWide) || calculateProductPrice(product, variationIndex).displayPrice;
};

/** The other day's price to show beside the main one, or null when it is sold on one day only. */
export const getOtherDayPrice = (
  product: any,
  forTomorrow: boolean,
  variationIndex = 0
): { label: string; price: number } | null => {
  const price = forTomorrow
    ? product?.variations?.[variationIndex]?.todayPrice
    : getTomorrowPrice(product, variationIndex);
  return price ? { label: forTomorrow ? 'Today' : 'Tomorrow', price } : null;
};
