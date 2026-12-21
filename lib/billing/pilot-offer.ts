import { packPrice } from '../smarttags';

export const businessOffer = {
  business_v2_monthly: { name: 'Business monthly', price: 299 },
  business_v2_annual: { name: 'Business annual', price: 2990 },
} as const;
export const packSize = 50;
export const businessCapacity = 1000;

export function offerFor(id: string | null | undefined) {
  if (id === 'complimentary_250') return { name: 'Complimentary · 250 customers', price: 0 };
  if (id === 'complimentary_1000') return { name: 'Complimentary · 1,000 customers', price: 0 };
  if (id === 'business_v2_annual' || id === 'business_v2_monthly') return businessOffer[id];
  return null;
}

// For comparison only. A real order always checks entitlement and payment on the server.
export function compareYear(packs: number, firstYear: boolean) {
  if (!Number.isSafeInteger(packs) || packs < 0 || packs > 20) throw Error('Invalid number of packs');
  const monthly = businessOffer.business_v2_monthly.price * 12 + packs * packPrice;
  const extra = Math.max(0, packs - Number(firstYear));
  const annual = businessOffer.business_v2_annual.price + extra * packPrice;
  return { monthly, extra, annual, difference: monthly - annual };
}
