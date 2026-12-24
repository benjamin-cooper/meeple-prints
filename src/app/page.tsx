"use client";

import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { toast } from "sonner";
import { Search, Plus, LayoutGrid, Rows3, RefreshCw, X, Download, Upload, CheckSquare } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select, SelectTrigger, SelectValue, SelectContent, SelectItem,
} from "@/components/ui/select";
import {
  DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem,
} from "@/components/ui/dropdown-menu";
import { ProductCard } from "@/components/product-card";
import { ProductRow } from "@/components/product-row";
import { ProductDialog } from "@/components/product-dialog";
import { ImportDialog } from "@/components/import-dialog";
import { DiscoveredPrintCard } from "@/components/discovered-print-card";
import { PRODUCT_TYPES, PRODUCT_STATUSES, SITE_LABELS, HIDE_REASONS } from "@/lib/constants";
import { HIDE_REASON_ICONS } from "@/lib/hide-reason-icons";
import type { CatalogItem, Game, GameSummary, Product } from "@/lib/types";
import { cn } from "@/lib/utils";
import { comparePrices } from "@/lib/price";
import { normalizeForSearch, matchesQuery } from "@/lib/search-text";
import { rankBySite } from "@/lib/popularity";

const itemKey = (item: CatalogItem) => `${item.kind}-${item.id}`;

type ViewMode = "marketplace" | "spreadsheet";
const SORT_MODES = ["newest", "game", "popular", "price-low", "price-high"] as const;
type SortMode = (typeof SORT_MODES)[number];
type GameWithScan = Game & { lastScannedAt: string | null };

const PAGE_SIZE = 60;

function itemGames(item: CatalogItem): GameSummary[] {
  return item.kind === "saved" ? item.games : item.copies.map((c) => c.game);
}

interface FilterState {
  gameFilter: string;
  typeFilter: string;
  domainFilter: string;
  statusFilter: string;
  freeOnly: boolean;
  savedOnly: boolean;
  imagesOnly: boolean;
  query: string;
}

type FilterKey = keyof FilterState;

/**
 * What each site tells us: likes (Thingiverse, Cults3D, Etsy) or a rating and
 * review count (Printables). Only compared within a site -- see rankBySite.
 */
function popularity(item: CatalogItem): number {
  const likes = item.kind === "saved" ? item.siteLikesCount : item.likesCount;
  if (likes != null) return likes;
  const count = item.kind === "saved" ? item.siteRatingCount : item.ratingCount;
  const avg = item.kind === "saved" ? item.siteRating : item.rating;
  if (count != null && avg != null) return count * (avg / 5);
  return -1;
}

// The search haystack never changes for a given item, but the matcher runs
// once per facet plus once for the list on every keystroke or filter change
// -- re-parsing every item's tags JSON each time. Build it once per item.
const haystackCache = new WeakMap<CatalogItem, string>();
function searchHaystack(item: CatalogItem): string {
  let hay = haystackCache.get(item);
  if (hay === undefined) {
    const notes = item.kind === "saved" ? item.notes ?? "" : "";
    const tags: string[] = item.kind === "saved" && item.tags ? JSON.parse(item.tags) : [];
    hay = normalizeForSearch([item.title, item.creator ?? "", notes, ...tags, ...itemGames(item).map((g) => g.name)].join(" "));
    haystackCache.set(item, hay);
  }
  return hay;
}

/**
 * One predicate shared by the results list and every facet's "what's
 * actually available" computation. Passing `exclude` skips that filter's
 * own condition, so a dropdown's option list reflects every OTHER active
 * filter without narrowing against itself.
 */
function matchesFilters(item: CatalogItem, f: FilterState, exclude?: FilterKey): boolean {
  const itemGameList = itemGames(item);
  if (exclude !== "gameFilter" && f.gameFilter !== "all" && !itemGameList.some((g) => String(g.id) === f.gameFilter)) return false;
  if (exclude !== "typeFilter" && f.typeFilter !== "all" && item.type !== f.typeFilter) return false;
  if (exclude !== "domainFilter" && f.domainFilter !== "all" && item.domain !== f.domainFilter) return false;
  if (exclude !== "statusFilter" && f.statusFilter !== "all" && (item.kind !== "saved" || item.status !== f.statusFilter)) return false;
  if (exclude !== "freeOnly" && f.freeOnly && !item.isFree) return false;
  if (exclude !== "savedOnly" && f.savedOnly && item.kind !== "saved") return false;
  // On by default. Only search results are filtered: a saved print is your own
  // pick and shows with or without a picture.
  if (exclude !== "imagesOnly" && f.imagesOnly && item.kind === "discovered" && !item.thumbnailUrl) return false;
  if (exclude !== "query" && f.query.trim() && !matchesQuery(searchHaystack(item), f.query)) return false;
  return true;
}

export default function CatalogPage() {
  return (
    <Suspense>
      <CatalogPageContent />
    </Suspense>
  );
}

// Filters live in the address bar, so a reload or the back button keeps them.
function CatalogPageContent() {
  const params = useSearchParams();
  const [items, setItems] = useState<CatalogItem[] | null>(null);
  const [hiddenCount, setHiddenCount] = useState(0);
  const [games, setGames] = useState<GameWithScan[]>([]);
  const [view, setView] = useState<ViewMode>(params.get("view") === "spreadsheet" ? "spreadsheet" : "marketplace");
  const [scanning, setScanning] = useState(false);
  const [now, setNow] = useState<number | null>(null);
  const [newSinceVisit, setNewSinceVisit] = useState(0);
  const checkedNewSinceVisit = useRef(false);

  const [query, setQuery] = useState(params.get("q") ?? "");
  const [gameFilter, setGameFilter] = useState<string>(params.get("game") ?? "all");
  const [typeFilter, setTypeFilter] = useState<string>(params.get("type") ?? "all");
  const [domainFilter, setDomainFilter] = useState<string>(params.get("source") ?? "all");
  const [statusFilter, setStatusFilter] = useState<string>(params.get("status") ?? "all");
  const [freeOnly, setFreeOnly] = useState(params.get("free") === "1");
  const [savedOnly, setSavedOnly] = useState(params.get("saved") === "1");
  const [imagesOnly, setImagesOnly] = useState(params.get("images") !== "all");
  const [sort, setSort] = useState<SortMode>(SORT_MODES.find((m) => m === params.get("sort")) ?? "game");

  useEffect(() => {
    const next = new URLSearchParams();
    if (query) next.set("q", query);
    if (gameFilter !== "all") next.set("game", gameFilter);
    if (typeFilter !== "all") next.set("type", typeFilter);
    if (domainFilter !== "all") next.set("source", domainFilter);
    if (statusFilter !== "all") next.set("status", statusFilter);
    if (freeOnly) next.set("free", "1");
    if (savedOnly) next.set("saved", "1");
    if (!imagesOnly) next.set("images", "all");
    if (sort !== "game") next.set("sort", sort);
    if (view !== "marketplace") next.set("view", view);
    const search = next.toString();
    window.history.replaceState(null, "", search ? `?${search}` : window.location.pathname);
  }, [query, gameFilter, typeFilter, domainFilter, statusFilter, freeOnly, savedOnly, imagesOnly, sort, view]);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);

  const [importOpen, setImportOpen] = useState(false);

  const [selectMode, setSelectMode] = useState(false);
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  const [bulking, setBulking] = useState(false);

  // A failed load used to leave the skeleton grid up forever (and a 401's
  // JSON body would have been read as an empty catalog) -- surface it.
  const [loadError, setLoadError] = useState<string | null>(null);
  const loadCatalog = () =>
    fetch("/api/catalog")
      .then(async (r) => {
        if (r.status === 401) throw new Error("Your session expired -- sign in again.");
        if (!r.ok) throw new Error("The catalog didn't load.");
        return r.json();
      })
      .then((data) => {
        setItems(data.items);
        setHiddenCount(data.hiddenCount ?? 0);
        setLoadError(null);
      })
      .catch((err) => setLoadError(err instanceof Error ? err.message : "The catalog didn't load."));
  const loadGames = () =>
    fetch("/api/games")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("games"))))
      .then(setGames)
      .catch(() => {});

  useEffect(() => {
    loadCatalog();
    loadGames();
  }, []);

  // Date.now() can't be called during render (impure); read it once after mount instead.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setNow(Date.now()), []);

  // Compares against the last visit stored in localStorage, once per page
  // load (the ref guard keeps a later local mutation -- saving, hiding,
  // re-scanning -- from re-triggering this and overwriting the timestamp).
  useEffect(() => {
    if (!items || checkedNewSinceVisit.current) return;
    checkedNewSinceVisit.current = true;
    const lastVisitRaw = localStorage.getItem("catalogLastVisit");
    if (lastVisitRaw) {
      const lastVisitMs = Number(lastVisitRaw);
      const count = items.filter((i) => i.kind === "discovered" && new Date(i.createdAt).getTime() > lastVisitMs).length;
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setNewSinceVisit(count);
    }
    localStorage.setItem("catalogLastVisit", String(Date.now()));
  }, [items]);

  const filterState: FilterState = { gameFilter, typeFilter, domainFilter, statusFilter, freeOnly, savedOnly, imagesOnly, query };

  // Each facet's option list is computed from whatever still matches every
  // OTHER active filter, so picking a game hides types/sources/statuses
  // nothing of that game has, and vice versa -- systematic across all four.
  const availableGameIds = useMemo(() => {
    const set = new Set<string>();
    (items ?? []).forEach((item) => {
      if (matchesFilters(item, filterState, "gameFilter")) {
        itemGames(item).forEach((g) => set.add(String(g.id)));
      }
    });
    return set;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, typeFilter, domainFilter, statusFilter, freeOnly, savedOnly, imagesOnly, query]);

  const availableTypes = useMemo(() => {
    const set = new Set<string>();
    (items ?? []).forEach((item) => {
      if (matchesFilters(item, filterState, "typeFilter")) set.add(item.type);
    });
    return set;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, gameFilter, domainFilter, statusFilter, freeOnly, savedOnly, imagesOnly, query]);

  const availableDomains = useMemo(() => {
    const set = new Set<string>();
    (items ?? []).forEach((item) => {
      if (matchesFilters(item, filterState, "domainFilter")) set.add(item.domain);
    });
    return set;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, gameFilter, typeFilter, statusFilter, freeOnly, savedOnly, imagesOnly, query]);

  const availableStatuses = useMemo(() => {
    const set = new Set<string>();
    (items ?? []).forEach((item) => {
      if (item.kind === "saved" && matchesFilters(item, filterState, "statusFilter")) set.add(item.status);
    });
    return set;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, gameFilter, typeFilter, domainFilter, freeOnly, savedOnly, imagesOnly, query]);

  const visibleGames = useMemo(
    () => games.filter((g) => availableGameIds.has(String(g.id)) || String(g.id) === gameFilter),
    [games, availableGameIds, gameFilter]
  );
  const visibleTypes = useMemo(
    () => PRODUCT_TYPES.filter((t) => availableTypes.has(t.value) || t.value === typeFilter),
    [availableTypes, typeFilter]
  );
  const visibleDomains = useMemo(() => {
    const set = new Set(availableDomains);
    if (domainFilter !== "all") set.add(domainFilter);
    return Array.from(set).sort();
  }, [availableDomains, domainFilter]);
  const visibleStatuses = useMemo(
    () => PRODUCT_STATUSES.filter((s) => availableStatuses.has(s.value) || s.value === statusFilter),
    [availableStatuses, statusFilter]
  );

  // Base UI's <Select.Value> only knows an item's label once the popup has
  // mounted, unless the root is given a value->label map up front.
  const gameItems = useMemo(
    () => ({ all: "All games", ...Object.fromEntries(visibleGames.map((g) => [String(g.id), g.name])) }),
    [visibleGames]
  );
  const typeItems = useMemo(
    () => ({ all: "All types", ...Object.fromEntries(visibleTypes.map((t) => [t.value, t.label])) }),
    [visibleTypes]
  );
  const domainItems = useMemo(
    () => ({ all: "All sources", ...Object.fromEntries(visibleDomains.map((d) => [d, SITE_LABELS[d] ?? d])) }),
    [visibleDomains]
  );
  const statusItems = useMemo(
    () => ({ all: "All statuses", ...Object.fromEntries(visibleStatuses.map((s) => [s.value, s.label])) }),
    [visibleStatuses]
  );
  const sortItems = { newest: "Newest", game: "Game A-Z", popular: "Most popular", "price-low": "Price: Low", "price-high": "Price: High" };

  // For a saved item linked to more than one game, the alphabetically-first
  // name is the deterministic choice -- there's no single "primary" game to
  // prefer instead, and this keeps the sort stable across re-renders.
  const primaryGameName = (item: CatalogItem) =>
    itemGames(item).map((g) => g.name).sort((a, b) => a.localeCompare(b))[0] ?? "";

  const popularityRank = useMemo(() => rankBySite(items ?? [], popularity), [items]);

  const filtered = useMemo(() => {
    if (!items) return [];

    let list = items.filter((item) => matchesFilters(item, filterState));

    const byPopularity = (a: CatalogItem, b: CatalogItem) => (popularityRank.get(b) ?? 0) - (popularityRank.get(a) ?? 0);

    list = [...list].sort((a, b) => {
      switch (sort) {
        // Grouped by game so everything for one game sits together, its most
        // popular prints first.
        case "game": return primaryGameName(a).localeCompare(primaryGameName(b)) || byPopularity(a, b) || a.title.trim().localeCompare(b.title.trim());
        case "popular": return byPopularity(a, b) || new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
        case "price-low": return comparePrices(a, b, "low");
        case "price-high": return comparePrices(a, b, "high");
        default: return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      }
    });

    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, query, gameFilter, typeFilter, domainFilter, statusFilter, freeOnly, savedOnly, imagesOnly, sort]);

  const savedFiltered = useMemo(() => filtered.filter((i) => i.kind === "saved"), [filtered]);

  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  // Depends on the filter *inputs*, not `filtered` itself -- `filtered` is a
  // new array reference on every render where `items` changes too, including
  // a hide/save action deep in an already-paginated list, which used to snap
  // the user back to page one every time they dismissed something. Only an
  // actual change to search/filter/sort criteria should reset pagination.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setVisibleCount(PAGE_SIZE), [query, gameFilter, typeFilter, domainFilter, statusFilter, freeOnly, savedOnly, imagesOnly, sort]);
  const visibleItems = useMemo(() => filtered.slice(0, visibleCount), [filtered, visibleCount]);
  const hasMore = filtered.length > visibleCount;

  // A filter change can drop a selected card out of view entirely -- clear
  // the selection along with it rather than leaving a bulk action silently
  // operating on a smaller set than the displayed count implies.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setSelectedKeys(new Set()), [query, gameFilter, typeFilter, domainFilter, statusFilter, freeOnly, savedOnly, imagesOnly]);

  const hasActiveFilters =
    query.trim() !== "" || gameFilter !== "all" || typeFilter !== "all" ||
    domainFilter !== "all" || statusFilter !== "all" || freeOnly || savedOnly || !imagesOnly;

  const clearFilters = () => {
    setQuery("");
    setGameFilter("all");
    setTypeFilter("all");
    setDomainFilter("all");
    setStatusFilter("all");
    setFreeOnly(false);
    setSavedOnly(false);
    setImagesOnly(true);
  };

  const openAdd = () => { setEditing(null); setDialogOpen(true); };
  const openEdit = (p: Product) => { setEditing(p); setDialogOpen(true); };

  const upsertLocal = (p: Product) => {
    setItems((prev) => {
      if (!prev) return [{ ...p, kind: "saved" }];
      const withoutDiscoveredDupe = prev.filter((i) => !(i.kind === "discovered" && i.url === p.url));
      const exists = withoutDiscoveredDupe.some((i) => i.kind === "saved" && i.id === p.id);
      return exists
        ? withoutDiscoveredDupe.map((i) => (i.kind === "saved" && i.id === p.id ? { ...p, kind: "saved" } : i))
        : [{ ...p, kind: "saved" }, ...withoutDiscoveredDupe];
    });
  };
  const removeLocal = (id: number) =>
    setItems((prev) => prev?.filter((i) => !(i.kind === "saved" && i.id === id)) ?? prev);
  // Takes row ids: hiding a listing for one of its games leaves the card with the others.
  const hideDiscovered = (ids: number[]) => {
    setItems((prev) => prev?.flatMap((i): CatalogItem[] => {
      if (i.kind !== "discovered") return [i];
      const copies = i.copies.filter((c) => !ids.includes(c.id));
      if (copies.length === i.copies.length) return [i];
      return copies.length ? [{ ...i, copies }] : [];
    }) ?? prev);
    setHiddenCount((c) => c + ids.length);
  };

  const selectedItems = useMemo(() => filtered.filter((i) => selectedKeys.has(itemKey(i))), [filtered, selectedKeys]);
  const selectedDiscovered = selectedItems.filter(
    (i): i is Extract<CatalogItem, { kind: "discovered" }> => i.kind === "discovered"
  );
  const selectedSaved = selectedItems.filter(
    (i): i is Extract<CatalogItem, { kind: "saved" }> => i.kind === "saved"
  );

  const toggleSelect = (item: CatalogItem) => {
    const key = itemKey(item);
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  };

  const exitSelectMode = () => {
    setSelectMode(false);
    setSelectedKeys(new Set());
  };

  const handleBulkSave = async () => {
    if (selectedDiscovered.length === 0) return;
    setBulking(true);
    try {
      const results = await Promise.allSettled(
        selectedDiscovered.map((item) =>
          fetch("/api/products", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              url: item.url, title: item.title, thumbnailUrl: item.thumbnailUrl, domain: item.domain,
              siteName: item.siteName, creator: item.creator, price: item.price, currency: item.currency,
              isFree: item.isFree, siteRating: item.rating, siteRatingCount: item.ratingCount,
              siteLikesCount: item.likesCount, type: item.type, status: "wishlist", gameIds: item.copies.map((c) => c.game.id),
            }),
          }).then(async (res) => {
            if (!res.ok) throw new Error();
            return (await res.json()) as Product;
          })
        )
      );
      const succeeded = results.filter((r): r is PromiseFulfilledResult<Product> => r.status === "fulfilled");
      succeeded.forEach((r) => upsertLocal(r.value));
      toast.success(`Saved ${succeeded.length} of ${selectedDiscovered.length}.`);
      exitSelectMode();
    } finally {
      setBulking(false);
    }
  };

  const handleBulkHide = async (reason: string) => {
    if (selectedDiscovered.length === 0) return;
    setBulking(true);
    try {
      const results = await Promise.allSettled(
        selectedDiscovered.map((item) => {
          const ids = item.copies.map((c) => c.id);
          return fetch("/api/catalog/hide", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ids, reason }),
          }).then((res) => {
            if (!res.ok) throw new Error();
            return ids;
          });
        })
      );
      const succeeded = results.filter((r): r is PromiseFulfilledResult<number[]> => r.status === "fulfilled");
      hideDiscovered(succeeded.flatMap((r) => r.value));
      toast.success(`Hid ${succeeded.length} of ${selectedDiscovered.length}.`);
      exitSelectMode();
    } finally {
      setBulking(false);
    }
  };

  const handleBulkStatus = async (status: string) => {
    if (selectedSaved.length === 0) return;
    setBulking(true);
    try {
      const results = await Promise.allSettled(
        selectedSaved.map((item) =>
          fetch(`/api/products/${item.id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ status }),
          }).then(async (res) => {
            if (!res.ok) throw new Error();
            return (await res.json()) as Product;
          })
        )
      );
      const succeeded = results.filter((r): r is PromiseFulfilledResult<Product> => r.status === "fulfilled");
      succeeded.forEach((r) => upsertLocal(r.value));
      toast.success(`Updated ${succeeded.length} of ${selectedSaved.length}.`);
      exitSelectMode();
    } finally {
      setBulking(false);
    }
  };

  const handleScanNow = async () => {
    setScanning(true);
    try {
      const res = await fetch("/api/catalog/scan", { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Scan failed.");
      toast.success(`Scanned ${data.scanned} game${data.scanned === 1 ? "" : "s"}, found ${data.newPrints} new print${data.newPrints === 1 ? "" : "s"}.`);
      loadCatalog();
      loadGames();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Scan failed.");
    } finally {
      setScanning(false);
    }
  };

  const hasAnyItems = (items?.length ?? 0) > 0;
  const collectionGames = games.filter((g) => g.inCollection);
  const scannedCount = collectionGames.filter((g) => g.lastScannedAt).length;

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center gap-3 justify-between">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="font-display font-extrabold uppercase text-3xl tracking-tight leading-none">Catalog</h1>
            {newSinceVisit > 0 && (
              <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-primary text-primary-foreground">
                {newSinceVisit} new
              </span>
            )}
          </div>
          <p className="text-sm text-muted-foreground mt-1">
            {items === null ? (
              "Loading…"
            ) : (
              <>
                {filtered.length} of {items.length} print{items.length === 1 ? "" : "s"}
                {collectionGames.length > 0 && `, ${scannedCount} of ${collectionGames.length} games scanned`}.
                {hiddenCount > 0 && (
                  <>
                    {" "}
                    <Link href="/hidden" className="underline underline-offset-4 hover:text-foreground">
                      {hiddenCount} hidden
                    </Link>.
                  </>
                )}
              </>
            )}
          </p>
        </div>
        <div className="flex gap-2 shrink-0">
          <Button
            variant={selectMode ? "secondary" : "outline"}
            className="gap-1.5"
            onClick={() => (selectMode ? exitSelectMode() : setSelectMode(true))}
          >
            <CheckSquare className="size-4" /> {selectMode ? "Cancel" : "Select"}
          </Button>
          <Button
            variant="outline"
            className="gap-1.5"
            nativeButton={false}
            render={<a href="/api/products/export" download />}
          >
            <Download className="size-4" /> Export
          </Button>
          <Button variant="outline" className="gap-1.5" onClick={() => setImportOpen(true)}>
            <Upload className="size-4" /> Import
          </Button>
          <div className="relative">
            <Button variant="secondary" onClick={handleScanNow} disabled={scanning} className="gap-1.5">
              <RefreshCw className="size-4" /> {scanning ? "Scanning…" : "Scan now"}
            </Button>
            {scanning && (
              <div className="absolute left-2 right-2 -bottom-1 h-0.5 overflow-hidden rounded-full bg-primary/15">
                <div className="scan-sweep h-full w-1/4 rounded-full bg-primary" />
              </div>
            )}
          </div>
          <Button onClick={openAdd} className="gap-1.5">
            <Plus className="size-4" /> Add a print
          </Button>
        </div>
      </div>

      {selectMode && (
        <div className="sticky top-16 z-30 flex flex-wrap items-center gap-3 rounded-lg border border-border border-l-4 border-l-primary bg-card p-3 shadow-sm">
          <span className="font-mono text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {selectedItems.length === 0 ? (
              "Select prints below"
            ) : (
              <><span className="text-foreground text-sm">{selectedItems.length}</span> selected</>
            )}
          </span>
          <div className="ml-auto flex flex-wrap items-center gap-1.5">
            <button
              onClick={handleBulkSave}
              disabled={selectedDiscovered.length === 0 || bulking}
              className="inline-flex items-center h-8 px-3 rounded-md font-mono text-xs font-semibold uppercase tracking-wide bg-secondary text-secondary-foreground hover:bg-secondary/70 disabled:opacity-40 disabled:pointer-events-none transition-colors"
            >
              Save {selectedDiscovered.length || ""}
            </button>
            <DropdownMenu>
              <DropdownMenuTrigger
                disabled={selectedDiscovered.length === 0 || bulking}
                className="inline-flex items-center h-8 px-3 rounded-md font-mono text-xs font-semibold uppercase tracking-wide bg-secondary text-secondary-foreground hover:bg-secondary/70 disabled:opacity-40 disabled:pointer-events-none transition-colors"
              >
                Hide {selectedDiscovered.length || ""}
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {HIDE_REASONS.map((r) => {
                  const Icon = HIDE_REASON_ICONS[r.value];
                  return (
                    <DropdownMenuItem key={r.value} onClick={() => handleBulkHide(r.value)} className="gap-2">
                      <Icon className="size-3.5 text-muted-foreground" /> {r.label}
                    </DropdownMenuItem>
                  );
                })}
              </DropdownMenuContent>
            </DropdownMenu>
            <DropdownMenu>
              <DropdownMenuTrigger
                disabled={selectedSaved.length === 0 || bulking}
                className="inline-flex items-center h-8 px-3 rounded-md font-mono text-xs font-semibold uppercase tracking-wide bg-secondary text-secondary-foreground hover:bg-secondary/70 disabled:opacity-40 disabled:pointer-events-none transition-colors"
              >
                Set status {selectedSaved.length || ""}
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {PRODUCT_STATUSES.map((s) => (
                  <DropdownMenuItem key={s.value} onClick={() => handleBulkStatus(s.value)} className="gap-2">
                    <span className={cn("size-2 rounded-full shrink-0", s.swatch)} /> {s.label}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      )}

      <div className="flex flex-col gap-3">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
          <Input
            placeholder="Search prints, games, notes…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="pl-9 font-mono"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Select items={gameItems} value={gameFilter} onValueChange={(v) => setGameFilter(v as string)}>
            <SelectTrigger className="w-[160px]"><SelectValue placeholder="All games" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All games</SelectItem>
              {visibleGames.map((g) => <SelectItem key={g.id} value={String(g.id)}>{g.name}</SelectItem>)}
            </SelectContent>
          </Select>

          <Select items={typeItems} value={typeFilter} onValueChange={(v) => setTypeFilter(v as string)}>
            <SelectTrigger className="w-[150px]"><SelectValue placeholder="All types" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All types</SelectItem>
              {visibleTypes.map((t) => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}
            </SelectContent>
          </Select>

          <Select items={domainItems} value={domainFilter} onValueChange={(v) => setDomainFilter(v as string)}>
            <SelectTrigger className="w-[150px]"><SelectValue placeholder="All sources" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All sources</SelectItem>
              {visibleDomains.map((d) => <SelectItem key={d} value={d}>{SITE_LABELS[d] ?? d}</SelectItem>)}
            </SelectContent>
          </Select>

          <Select items={statusItems} value={statusFilter} onValueChange={(v) => setStatusFilter(v as string)}>
            <SelectTrigger className="w-[150px]"><SelectValue placeholder="All statuses" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All statuses</SelectItem>
              {visibleStatuses.map((s) => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}
            </SelectContent>
          </Select>

          <button
            onClick={() => setFreeOnly((f) => !f)}
            className={cn(
              "text-sm px-3 h-8 rounded-lg border transition-colors",
              freeOnly ? "bg-primary text-primary-foreground border-primary" : "border-input text-muted-foreground hover:text-foreground"
            )}
          >
            Free Only
          </button>

          <button
            onClick={() => setSavedOnly((s) => !s)}
            className={cn(
              "text-sm px-3 h-8 rounded-lg border transition-colors",
              savedOnly ? "bg-primary text-primary-foreground border-primary" : "border-input text-muted-foreground hover:text-foreground"
            )}
          >
            Saved Only
          </button>

          <button
            onClick={() => setImagesOnly((v) => !v)}
            aria-pressed={imagesOnly}
            title="Hide search results that have no picture"
            className={cn(
              "text-sm px-3 h-8 rounded-lg border transition-colors",
              imagesOnly ? "bg-primary text-primary-foreground border-primary" : "border-input text-muted-foreground hover:text-foreground"
            )}
          >
            Has Image
          </button>

          <Select items={sortItems} value={sort} onValueChange={(v) => setSort(v as SortMode)}>
            <SelectTrigger className="w-[140px]"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="newest">Newest</SelectItem>
              <SelectItem value="game">Game A-Z</SelectItem>
              <SelectItem value="popular">Most popular</SelectItem>
              <SelectItem value="price-low">Price: Low</SelectItem>
              <SelectItem value="price-high">Price: High</SelectItem>
            </SelectContent>
          </Select>

          {hasActiveFilters && (
            <button
              onClick={clearFilters}
              className="flex items-center gap-1 text-sm px-2 h-8 rounded-lg text-muted-foreground hover:text-foreground transition-colors"
            >
              <X className="size-3.5" /> Clear filters
            </button>
          )}

          <div className="ml-auto flex items-center gap-0.5 border border-input rounded-lg p-0.5">
            <button
              onClick={() => setView("marketplace")}
              aria-label="Marketplace view"
              className={cn("p-1.5 rounded-md", view === "marketplace" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground")}
            >
              <LayoutGrid className="size-4" />
            </button>
            <button
              onClick={() => setView("spreadsheet")}
              aria-label="Spreadsheet view"
              className={cn("p-1.5 rounded-md", view === "spreadsheet" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground")}
            >
              <Rows3 className="size-4" />
            </button>
          </div>
        </div>
      </div>

      {items === null && loadError && (
        <div className="text-center py-20 border border-dashed border-destructive/40 rounded-lg">
          <p className="font-display font-bold text-xl uppercase mb-1">Couldn&apos;t load the catalog</p>
          <p className="text-sm text-muted-foreground mb-4">{loadError}</p>
          <Button variant="secondary" onClick={() => { setLoadError(null); loadCatalog(); }}>Try again</Button>
        </div>
      )}

      {items === null && !loadError && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3">
          {Array.from({ length: 10 }).map((_, i) => <Skeleton key={i} className="aspect-[4/3.6] rounded-lg" />)}
        </div>
      )}

      {items !== null && !hasAnyItems && (
        <div className="text-center py-20 border border-dashed border-border rounded-lg bed-grid">
          <p className="font-display font-bold text-xl uppercase mb-1">Nothing here yet</p>
          <p className="text-sm text-muted-foreground mb-4 max-w-sm mx-auto">
            Connect your BGG collection to start auto-discovering prints, or add your first find by pasting a link.
          </p>
          <div className="flex gap-2 justify-center">
            <Button onClick={openAdd} className="gap-1.5"><Plus className="size-4" /> Add a print</Button>
            <Button variant="outline" nativeButton={false} render={<a href="/connect" />}>Connect BGG</Button>
          </div>
        </div>
      )}

      {items !== null && hasAnyItems && filtered.length === 0 && (
        <div className="text-center py-16 text-muted-foreground">
          <p>No prints match those filters.</p>
        </div>
      )}

      {filtered.length > 0 && view === "marketplace" && (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3">
            {visibleItems.map((item, i) => {
              // Modulo, not raw index -- each "Load more" page gets its own
              // quick stagger cycle instead of the delay growing without
              // bound the further down the grid a card sits. Capped so a
              // long page's tail doesn't drag the entrance out.
              const delayMs = Math.min(i % PAGE_SIZE, 24) * 12;
              const key = itemKey(item);
              return item.kind === "saved" ? (
                <ProductCard
                  key={`p-${item.id}`}
                  product={item}
                  onClick={() => openEdit(item)}
                  onStatusChange={upsertLocal}
                  animationDelayMs={delayMs}
                  selectMode={selectMode}
                  selected={selectedKeys.has(key)}
                  onToggleSelect={() => toggleSelect(item)}
                />
              ) : (
                <DiscoveredPrintCard
                  key={`d-${item.id}`}
                  item={item}
                  now={now}
                  hideIfImageFails={imagesOnly}
                  onSaved={upsertLocal}
                  onHidden={hideDiscovered}
                  animationDelayMs={delayMs}
                  selectMode={selectMode}
                  selected={selectedKeys.has(key)}
                  onToggleSelect={() => toggleSelect(item)}
                />
              );
            })}
          </div>
          {hasMore && (
            <div className="flex justify-center pt-2">
              <Button variant="outline" onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}>
                Load more ({filtered.length - visibleCount} remaining)
              </Button>
            </div>
          )}
        </>
      )}

      {filtered.length > 0 && view === "spreadsheet" && (
        <div className="border border-border rounded-lg overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-border text-xs uppercase tracking-wide text-muted-foreground font-mono">
                <th className="py-2 pl-3 pr-2"></th>
                <th className="py-2 pr-3">Print</th>
                <th className="py-2 pr-3">Games</th>
                <th className="py-2 pr-3">Type</th>
                <th className="py-2 pr-3">Status</th>
                <th className="py-2 pr-3">Price</th>
                <th className="py-2 pr-3">Rating</th>
                <th className="py-2 pr-3">Tags</th>
              </tr>
            </thead>
            <tbody>
              {savedFiltered.map((p) => (
                <ProductRow key={p.id} product={p} onClick={() => openEdit(p)} onStatusChange={upsertLocal} />
              ))}
            </tbody>
          </table>
          {savedFiltered.length === 0 && (
            <p className="text-center py-8 text-sm text-muted-foreground">
              Not-yet-saved discoveries only show in the marketplace view above. Save one to see it here.
            </p>
          )}
        </div>
      )}

      <ProductDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        games={games}
        product={editing}
        onSaved={upsertLocal}
        onDeleted={removeLocal}
      />
      <ImportDialog open={importOpen} onOpenChange={setImportOpen} games={games} onImported={upsertLocal} />
    </div>
  );
}
