import { formatPrice, approxUsd } from "@/lib/price";

export function PriceTag({ price, currency, isFree }: { price: number | null; currency: string | null; isFree: boolean }) {
  if (isFree) return <>Free</>;
  if (price == null) return <>—</>;
  const approx = approxUsd(price, currency);
  return (
    <>
      {formatPrice(price, currency)}
      {approx && <span className="ml-1 font-normal text-muted-foreground">{approx}</span>}
    </>
  );
}
