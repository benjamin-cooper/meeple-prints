"use client";

import { Suspense, useMemo, useState, useEffect } from "react";
import { useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";
import { SITE_LABELS, HIDE_REASONS, AUTO_HIDE_REASONS, hideReasonLabel } from "@/lib/constants";
import { HIDE_REASON_ICONS } from "@/lib/hide-reason-icons";
import { normalizeForSearch, matchesQuery } from "@/lib/search-text";

interface HiddenPrint {
  id: number;
  title: string;
  url: string;
  domain: string;
  siteName: string | null;
  hideReason: string | null;
  game: { id: number; name: string };
}

export default function HiddenPage() {
  return (
    <Suspense>
      <HiddenPageContent />
    </Suspense>
  );
}

const REASON_SELECT_ITEMS = {
  unlabeled: "Unlabeled",
  ...Object.fromEntries(HIDE_REASONS.map((r) => [r.value, r.label])),
  ...Object.fromEntries(AUTO_HIDE_REASONS.map((r) => [r.value, r.label])),
};

/**
 * A row's own reason picker, not just a static badge -- most hidden rows
 * predate this feature (or were dropped automatically by dedupe) and sit
 * at "Unlabeled" forever with no way to fix that short of unhiding and
 * re-hiding through the Catalog dropdown. Same POST /api/catalog/hide
 * endpoint the original hide action uses works fine here too: hidden is
 * already true, so calling it again with a new reason only ever touches
 * hideReason.
 */
function ReasonPicker({ item, onChanged }: { item: HiddenPrint; onChanged: (id: number, reason: string | null) => void }) {
  const [saving, setSaving] = useState(false);
  const Icon = item.hideReason ? HIDE_REASON_ICONS[item.hideReason] : undefined;

  const handleChange = async (value: string) => {
    const reason = value === "unlabeled" ? null : value;
    setSaving(true);
    try {
      const res = await fetch("/api/catalog/hide", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: item.id, reason }),
      });
      if (!res.ok) throw new Error();
      onChanged(item.id, reason);
    } catch {
      toast.error("Couldn't update the reason.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Select items={REASON_SELECT_ITEMS} value={item.hideReason ?? "unlabeled"} onValueChange={(v) => handleChange(v as string)} disabled={saving}>
      <SelectTrigger className="h-7 w-fit gap-1 rounded-full border-none bg-secondary px-2 py-0 text-[11px] font-mono text-secondary-foreground hover:bg-secondary/70 disabled:opacity-60 shrink-0">
        {Icon && <Icon className="size-3" />}
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="unlabeled">Unlabeled</SelectItem>
        {item.hideReason?.startsWith("auto:") && (
          <SelectItem value={item.hideReason}>{hideReasonLabel(item.hideReason)}</SelectItem>
        )}
        {HIDE_REASONS.map((r) => {
          const ReasonIcon = HIDE_REASON_ICONS[r.value];
          return (
            <SelectItem key={r.value} value={r.value} className="gap-2">
              <ReasonIcon className="size-3.5 text-muted-foreground" /> {r.label}
            </SelectItem>
          );
        })}
      </SelectContent>
    </Select>
  );
}

function HiddenPageContent() {
  const searchParams = useSearchParams();
  const [items, setItems] = useState<HiddenPrint[] | null>(null);
  const [query, setQuery] = useState(() => searchParams.get("q") ?? "");
  const [reasonFilter, setReasonFilter] = useState<string>("all");
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [unhiding, setUnhiding] = useState<number | "bulk" | null>(null);

  useEffect(() => {
    fetch("/api/catalog/hidden").then((r) => r.json()).then(setItems);
  }, []);

  const filtered = useMemo(() => {
    if (!items) return [];
    return items.filter((i) => {
      if (reasonFilter === "auto") {
        if (!i.hideReason?.startsWith("auto:")) return false;
      } else if (reasonFilter !== "all" && (i.hideReason ?? "unlabeled") !== reasonFilter) return false;
      if (query.trim() && !matchesQuery(normalizeForSearch(`${i.title} ${i.game.name}`), query)) return false;
      return true;
    });
  }, [items, query, reasonFilter]);

  const reasonItems = {
    all: "All reasons",
    ...Object.fromEntries(HIDE_REASONS.map((r) => [r.value, r.label])),
    auto: "Auto-hidden",
    unlabeled: "Unlabeled",
  };

  const handleReasonChanged = (id: number, reason: string | null) => {
    setItems((prev) => prev?.map((i) => (i.id === id ? { ...i, hideReason: reason } : i)) ?? prev);
  };

  const unhideIds = async (ids: number[]) => {
    const results = await Promise.allSettled(
      ids.map((id) =>
        fetch("/api/catalog/unhide", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id }),
        }).then((res) => {
          if (!res.ok) throw new Error();
          return id;
        })
      )
    );
    const succeeded = new Set(
      results.filter((r): r is PromiseFulfilledResult<number> => r.status === "fulfilled").map((r) => r.value)
    );
    if (succeeded.size > 0) {
      setItems((prev) => prev?.filter((i) => !succeeded.has(i.id)) ?? prev);
      setSelected((prev) => {
        const next = new Set(prev);
        succeeded.forEach((id) => next.delete(id));
        return next;
      });
    }
    return succeeded.size;
  };

  const handleUnhide = async (id: number) => {
    setUnhiding(id);
    try {
      const count = await unhideIds([id]);
      if (count === 0) throw new Error();
      toast.success("Back in Catalog.");
    } catch {
      toast.error("Couldn't unhide that.");
    } finally {
      setUnhiding(null);
    }
  };

  const handleUnhideSelected = async () => {
    const ids = Array.from(selected);
    if (ids.length === 0) return;
    setUnhiding("bulk");
    try {
      const count = await unhideIds(ids);
      toast.success(`${count} back in Catalog${count < ids.length ? ` (${ids.length - count} failed)` : ""}.`);
    } finally {
      setUnhiding(null);
    }
  };

  const toggleSelected = (id: number) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const allVisibleSelected = filtered.length > 0 && filtered.every((i) => selected.has(i.id));
  const toggleSelectAll = () => {
    setSelected((prev) => {
      if (allVisibleSelected) {
        const next = new Set(prev);
        filtered.forEach((i) => next.delete(i.id));
        return next;
      }
      return new Set([...prev, ...filtered.map((i) => i.id)]);
    });
  };

  return (
    <div className="space-y-5 max-w-2xl">
      <div>
        <h1 className="font-display font-extrabold uppercase text-3xl tracking-tight leading-none">Hidden</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Prints dismissed as not relevant, dropped automatically as a duplicate of a better-reviewed copy, or
          screened out by the AI or no longer listed (filter by &ldquo;Auto-hidden&rdquo; to check its calls). Unhide one to bring it back into Catalog, or click a reason tag to set or change it.
        </p>
      </div>

      {items === null && <p className="text-sm text-muted-foreground">Loading…</p>}

      {items !== null && items.length === 0 && (
        <p className="text-sm text-muted-foreground py-12 text-center">Nothing hidden right now.</p>
      )}

      {items !== null && items.length > 0 && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[160px]">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
              <Input
                placeholder="Search hidden prints…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="pl-9"
              />
            </div>
            <Select items={reasonItems} value={reasonFilter} onValueChange={(v) => setReasonFilter(v as string)}>
              <SelectTrigger className="w-[190px]"><SelectValue placeholder="All reasons" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All reasons</SelectItem>
                {HIDE_REASONS.map((r) => <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>)}
                <SelectItem value="auto">Auto-hidden</SelectItem>
                <SelectItem value="unlabeled">Unlabeled</SelectItem>
              </SelectContent>
            </Select>
            <Button
              variant="secondary"
              disabled={selected.size === 0 || unhiding === "bulk"}
              onClick={handleUnhideSelected}
            >
              {unhiding === "bulk" ? "Unhiding…" : `Unhide ${selected.size || ""}`.trim()}
            </Button>
          </div>

          {filtered.length === 0 ? (
            <p className="text-sm text-muted-foreground py-8 text-center">No hidden prints match &quot;{query}&quot;.</p>
          ) : (
            <div className="border border-border rounded-lg divide-y divide-border">
              <label className="p-3 flex items-center gap-3 cursor-pointer text-xs text-muted-foreground">
                <Checkbox checked={allVisibleSelected} onCheckedChange={toggleSelectAll} />
                Select all {filtered.length !== items.length && `(${filtered.length} shown)`}
              </label>
              {filtered.map((item) => (
                <div key={item.id} className="p-3 flex items-center gap-3">
                  <Checkbox checked={selected.has(item.id)} onCheckedChange={() => toggleSelected(item.id)} />
                  <div className="min-w-0 flex-1">
                    <a href={item.url} target="_blank" rel="noopener noreferrer" className="text-sm font-medium hover:text-primary line-clamp-1">
                      {item.title}
                    </a>
                    <p className="text-xs text-muted-foreground font-mono">
                      {item.siteName ?? SITE_LABELS[item.domain] ?? item.domain} · {item.game.name}
                    </p>
                  </div>
                  <ReasonPicker item={item} onChanged={handleReasonChanged} />
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={unhiding === item.id}
                    onClick={() => handleUnhide(item.id)}
                    className="shrink-0"
                  >
                    {unhiding === item.id ? "Unhiding…" : "Unhide"}
                  </Button>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
