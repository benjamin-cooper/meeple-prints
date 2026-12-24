"use client";

import { PriceTag } from "@/components/price-tag";
import { useState } from "react";
import { PrintImage } from "@/components/print-image";
import { toast } from "sonner";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import { RatingRow } from "@/components/rating-row";
import { typeLabel, HIDE_REASONS } from "@/lib/constants";
import { HIDE_REASON_ICONS } from "@/lib/hide-reason-icons";
import { timeAgo, cn } from "@/lib/utils";
import type { DiscoveredPrint, Product } from "@/lib/types";

/** A cached, not-yet-saved search hit shown in Catalog. Saving promotes it into a real Product. */
export function DiscoveredPrintCard({
  item,
  now,
  hideIfImageFails,
  onSaved,
  onHidden,
  animationDelayMs,
  selectMode,
  selected,
  onToggleSelect,
}: {
  item: DiscoveredPrint;
  now: number | null;
  hideIfImageFails?: boolean;
  onSaved: (product: Product) => void;
  onHidden: (ids: number[]) => void;
  /** Staggers this card's entrance animation relative to its grid siblings. */
  animationDelayMs?: number;
  selectMode?: boolean;
  selected?: boolean;
  onToggleSelect?: () => void;
}) {
  const [saving, setSaving] = useState(false);
  const [hiding, setHiding] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);

  // By default every game's copy goes; "Not for X" passes just that one.
  const handleHide = async (reason: string, ids = item.copies.map((c) => c.id)) => {
    setHiding(true);
    try {
      const res = await fetch("/api/catalog/hide", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids, reason }),
      });
      if (!res.ok) throw new Error("Couldn't hide that.");
      onHidden(ids);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't hide that.");
    } finally {
      setHiding(false);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await fetch("/api/products", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: item.url,
          title: item.title,
          thumbnailUrl: item.thumbnailUrl,
          domain: item.domain,
          siteName: item.siteName,
          creator: item.creator,
          price: item.price,
          currency: item.currency,
          isFree: item.isFree,
          siteRating: item.rating,
          siteRatingCount: item.ratingCount,
          siteLikesCount: item.likesCount,
          type: item.type,
          status: "wishlist",
          gameIds: item.copies.map((c) => c.game.id),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Couldn't save that.");
      toast.success("Added to your catalog.");
      onSaved(data);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't save that.");
    } finally {
      setSaving(false);
    }
  };

  // With the "Has Image" filter on, an image that won't load counts as none.
  if (imageFailed && hideIfImageFails) return null;

  return (
    <div
      className={cn(
        "card-enter tick-corners relative flex flex-col rounded-lg border border-dashed bg-card overflow-hidden",
        selected ? "border-primary ring-1 ring-primary" : "border-border"
      )}
      style={animationDelayMs ? { animationDelay: `${animationDelayMs}ms` } : undefined}
    >
      <a href={item.url} target="_blank" rel="noopener noreferrer" className="relative aspect-[4/3] bg-muted block">
        {item.thumbnailUrl ? (
          <PrintImage src={item.thumbnailUrl} onFailed={() => setImageFailed(true)} />
        ) : (
          <div className="w-full h-full flex items-center justify-center text-muted-foreground text-xs bed-grid">
            No image
          </div>
        )}
        <span className="absolute top-2 left-2 rounded-sm bg-popover/90 backdrop-blur px-1.5 py-0.5 text-[10px] font-mono uppercase tracking-wide text-popover-foreground ring-1 ring-foreground/10">
          {item.siteName ?? item.domain}
        </span>
        {selectMode && (
          <div
            className="absolute bottom-2 left-2 p-0.5 rounded-sm bg-popover/90 backdrop-blur ring-1 ring-foreground/10"
            onClick={(e) => { e.preventDefault(); e.stopPropagation(); }}
          >
            <Checkbox checked={!!selected} onCheckedChange={() => onToggleSelect?.()} />
          </div>
        )}
      </a>
      <DropdownMenu>
        <DropdownMenuTrigger
          disabled={hiding}
          title="Not relevant -- hide this"
          aria-label="Not relevant, hide this"
          className="absolute top-2 right-2 p-1 rounded-sm bg-popover/90 backdrop-blur text-popover-foreground ring-1 ring-foreground/10 hover:text-destructive disabled:opacity-50"
        >
          <X className="size-3" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-auto min-w-48">
          {HIDE_REASONS.map((r) => {
            const Icon = HIDE_REASON_ICONS[r.value];
            return (
              <DropdownMenuItem key={r.value} onClick={() => handleHide(r.value)} className="gap-2">
                <Icon className="size-3.5 text-muted-foreground" /> {r.label}
              </DropdownMenuItem>
            );
          })}
          {item.copies.length > 1 && (
            <>
              <DropdownMenuSeparator />
              {item.copies.map((c) => (
                <DropdownMenuItem key={c.id} onClick={() => handleHide("wrong-game", [c.id])}>
                  Not for {c.game.name}
                </DropdownMenuItem>
              ))}
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      <div className="p-3 flex flex-col gap-1.5 flex-1">
        <a href={item.url} target="_blank" rel="noopener noreferrer" className="text-sm font-semibold leading-snug line-clamp-2 hover:text-primary">
          {item.title}
        </a>
        <RatingRow rating={item.rating} ratingCount={item.ratingCount} likesCount={item.likesCount} />

        <div className="flex flex-wrap gap-1">
          {item.copies.map((c) => (
            <span key={c.id} className="text-[11px] px-1.5 py-0.5 rounded-full bg-secondary text-secondary-foreground">
              {c.game.name}
            </span>
          ))}
        </div>

        <div className="mt-auto pt-2 flex items-center justify-between gap-2">
          {/* A filament-spool color chip, echoing the status palette's own
              swatch-not-label logic (see globals.css) instead of leaving
              the price as plain text. */}
          <span className="inline-flex items-center gap-1.5 font-mono text-xs font-medium">
            <span className={cn("size-2 rounded-full", item.isFree ? "bg-status-printed" : "bg-primary")} />
            <PriceTag price={item.price} currency={item.currency} isFree={item.isFree} />
          </span>
          <Button size="sm" disabled={saving} onClick={handleSave}>
            {saving ? "Saving…" : "Save"}
          </Button>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] text-muted-foreground font-mono">{typeLabel(item.type)}</span>
          {now !== null && (
            <span className="text-[11px] text-muted-foreground" title="Last confirmed still listed">
              Seen {timeAgo(item.lastSeenAt, now)}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
