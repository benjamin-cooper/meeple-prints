"use client";

import { PriceTag } from "@/components/price-tag";
import { useState } from "react";
import { PrintImage } from "@/components/print-image";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { RatingRow } from "@/components/rating-row";
import { typeLabel } from "@/lib/constants";
import type { ProviderResult } from "@/lib/providers/types";
import type { Product } from "@/lib/types";

interface Props {
  result: ProviderResult & { alreadySaved: boolean };
  domain: string;
  siteName: string;
  type: string;
  gameId: number;
  onSaved: (product: Product) => void;
  hideIfImageFails?: boolean;
}

export function SearchResultCard({ result, domain, siteName, type, gameId, onSaved, hideIfImageFails }: Props) {
  const [saving, setSaving] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);
  const [saved, setSaved] = useState(result.alreadySaved);

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await fetch("/api/products", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: result.url,
          title: result.title,
          thumbnailUrl: result.thumbnailUrl,
          domain,
          siteName,
          creator: result.creator,
          price: result.price,
          currency: result.currency,
          isFree: result.isFree,
          siteRating: result.rating,
          siteRatingCount: result.ratingCount,
          siteLikesCount: result.likesCount,
          type,
          status: "wishlist",
          gameIds: [gameId],
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Couldn't save that.");
      toast.success("Added to your catalog.");
      setSaved(true);
      onSaved(data);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't save that.");
    } finally {
      setSaving(false);
    }
  };

  if (imageFailed && hideIfImageFails) return null;

  return (
    <div className="flex flex-col rounded-lg border border-border bg-card overflow-hidden">
      <a href={result.url} target="_blank" rel="noopener noreferrer" className="relative aspect-[4/3] bg-muted block">
        {result.thumbnailUrl ? (
          <PrintImage src={result.thumbnailUrl} onFailed={() => setImageFailed(true)} />
        ) : (
          <div className="w-full h-full bed-grid" />
        )}
        <span className="absolute top-2 left-2 rounded-sm bg-popover/90 backdrop-blur px-1.5 py-0.5 text-[10px] font-mono uppercase tracking-wide text-popover-foreground ring-1 ring-foreground/10">
          {siteName}
        </span>
      </a>
      <div className="p-2.5 flex flex-col gap-1.5 flex-1">
        <a href={result.url} target="_blank" rel="noopener noreferrer" className="text-sm font-medium leading-snug line-clamp-2 hover:text-primary">
          {result.title}
        </a>
        {result.creator && <p className="text-xs text-muted-foreground truncate">by {result.creator}</p>}
        <RatingRow rating={result.rating} ratingCount={result.ratingCount} likesCount={result.likesCount} />
        <div className="mt-auto pt-1.5 flex items-center justify-between gap-2">
          <span className="font-mono text-xs font-medium text-status-printed">
            <PriceTag price={result.price} currency={result.currency} isFree={result.isFree} />
          </span>
          <Button size="sm" variant={saved ? "secondary" : "default"} disabled={saved || saving} onClick={handleSave}>
            {saved ? "Saved" : saving ? "Saving…" : "Save"}
          </Button>
        </div>
        <span className="text-[11px] text-muted-foreground font-mono">{typeLabel(type)}</span>
      </div>
    </div>
  );
}
