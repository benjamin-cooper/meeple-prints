/**
 * Etsy lists in each seller's own currency, so a price is shown with that
 * currency and only converted to compare one listing against another.
 */

// Units per US dollar, 2026-12-24. Only used for sorting and the rough "≈"
// figure, so drifting a few percent doesn't matter.
const PER_USD: Record<string, number> = {
  USD: 1, AUD: 1.53, BRL: 5.65, CAD: 1.44, CHF: 0.86, CNY: 6.68, CZK: 22.9, DKK: 6.99, EUR: 0.935,
  GBP: 0.783, HKD: 7.84, HUF: 342, IDR: 18429, ILS: 3.3, INR: 92.9, ISK: 127, JPY: 162, KRW: 1335,
  MXN: 19.9, MYR: 4.16, NOK: 9.97, NZD: 1.86, PHP: 64.1, PLN: 4.14, RON: 5, SEK: 10.5, SGD: 1.3,
  THB: 33.9, TRY: 51.6, ZAR: 17.75,
};

export function formatPrice(price: number, currency: string | null): string {
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency: currency || "USD" }).format(price);
  } catch {
    return `${price.toFixed(2)} ${currency}`;
  }
}

export function usdValue(price: number, currency: string | null): number | null {
  const rate = PER_USD[currency || "USD"];
  return rate ? price / rate : null;
}

/** "≈ $17" beside a foreign price; nothing for dollars or an unlisted currency. */
export function approxUsd(price: number, currency: string | null): string | null {
  if (!currency || currency === "USD") return null;
  const usd = usdValue(price, currency);
  return usd == null ? null : `≈ $${usd < 10 ? usd.toFixed(2) : Math.round(usd)}`;
}

/** Sorts by dollar value; listings with no comparable price go last either way. */
export function comparePrices(
  a: { isFree: boolean; price: number | null; currency: string | null },
  b: { isFree: boolean; price: number | null; currency: string | null },
  direction: "low" | "high"
): number {
  const value = (x: typeof a) => (x.isFree ? 0 : x.price == null ? null : usdValue(x.price, x.currency));
  const va = value(a);
  const vb = value(b);
  if (va == null || vb == null) return va == null ? (vb == null ? 0 : 1) : -1;
  return direction === "low" ? va - vb : vb - va;
}
