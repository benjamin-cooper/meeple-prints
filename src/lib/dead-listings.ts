/**
 * A cached result stays in the Catalog after its listing is taken down, since
 * scans only ever add and refresh. This asks each site about listings no scan
 * has turned up lately and hides the ones it says are gone.
 */
import { prisma } from "@/lib/prisma";
import type { ProviderCredentials } from "@/lib/providers/types";

export type ListingState = "live" | "gone" | "unknown";

const STALE_AFTER_DAYS = 14;
const GAP_MS = 300;
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";
// Thingiverse is left out: it blocks us, so it can't answer.
export const CHECKABLE_DOMAINS = ["etsy.com", "cults3d.com", "printables.com"];

/** "gone" only on a definite answer; errors, blocks and surprises are "unknown". */
export async function listingState(
  domain: string,
  url: string,
  creds: ProviderCredentials,
  fetchImpl: typeof fetch = fetch
): Promise<ListingState> {
  const signal = AbortSignal.timeout(10_000);
  try {
    if (domain === "etsy.com") {
      const id = url.match(/\/listing\/(\d+)/)?.[1];
      if (!id || !creds.etsyKeystring || !creds.etsySharedSecret) return "unknown";
      const res = await fetchImpl(`https://api.etsy.com/v3/application/listings/${id}`, {
        headers: { "x-api-key": `${creds.etsyKeystring}:${creds.etsySharedSecret}` },
        signal,
      });
      if (res.status === 404) return "gone";
      if (!res.ok) return "unknown";
      const { state } = await res.json();
      if (state === "active") return "live";
      return ["inactive", "sold_out", "expired", "removed", "draft"].includes(state) ? "gone" : "unknown";
    }

    if (domain === "cults3d.com") {
      const slug = new URL(url).pathname.split("/").filter(Boolean).pop();
      if (!slug || !creds.cultsUsername || !creds.cultsApiKey) return "unknown";
      const res = await fetchImpl("https://cults3d.com/graphql", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Basic " + Buffer.from(`${creds.cultsUsername}:${creds.cultsApiKey}`).toString("base64"),
        },
        body: JSON.stringify({ query: "query($slug: String!) { creation(slug: $slug) { visibility } }", variables: { slug } }),
        signal,
      });
      return res.ok ? graphqlState(await res.json(), "creation") : "unknown";
    }

    if (domain === "printables.com") {
      const id = url.match(/\/model\/(\d+)/)?.[1];
      if (!id) return "unknown";
      const res = await fetchImpl("https://api.printables.com/graphql/", {
        method: "POST",
        headers: { "Content-Type": "application/json", "User-Agent": UA },
        body: JSON.stringify({ query: "query($id: ID!) { print(id: $id) { id } }", variables: { id } }),
        signal,
      });
      return res.ok ? graphqlState(await res.json(), "print") : "unknown";
    }
  } catch {
    return "unknown";
  }
  return "unknown";
}

function graphqlState(body: { data?: Record<string, unknown> | null; errors?: unknown[] }, field: string): ListingState {
  if (body.errors?.length || !body.data || !(field in body.data)) return "unknown";
  return body.data[field] === null ? "gone" : "live";
}

/**
 * A site suddenly reporting most listings gone is far more likely to be its
 * API changing under us than a real clear-out.
 */
export function looksBroken(checked: number, gone: number): boolean {
  return checked >= 10 && gone > checked / 2;
}

export async function hideDeadListings(creds: ProviderCredentials, limit = 150) {
  const rows = await prisma.discoveredPrint.findMany({
    where: {
      hidden: false,
      domain: { in: CHECKABLE_DOMAINS },
      lastSeenAt: { lt: new Date(Date.now() - STALE_AFTER_DAYS * 24 * 60 * 60 * 1000) },
    },
    orderBy: { lastSeenAt: "asc" },
    select: { url: true, domain: true },
    distinct: ["url"],
    take: limit,
  });

  const results: { url: string; domain: string; state: ListingState }[] = [];
  for (const row of rows) {
    results.push({ ...row, state: await listingState(row.domain, row.url, creds) });
    await new Promise((r) => setTimeout(r, GAP_MS));
  }

  let hidden = 0;
  const broken: string[] = [];
  for (const domain of CHECKABLE_DOMAINS) {
    const site = results.filter((r) => r.domain === domain);
    const gone = site.filter((r) => r.state === "gone").map((r) => r.url);
    const live = site.filter((r) => r.state === "live").map((r) => r.url);
    // Confirmed still listed: counts as seen, so it isn't asked about again for a while.
    if (live.length) await prisma.discoveredPrint.updateMany({ where: { url: { in: live } }, data: { lastSeenAt: new Date() } });
    if (looksBroken(site.length, gone.length)) {
      broken.push(`${domain} reported ${gone.length} of ${site.length} gone`);
    } else if (gone.length) {
      await prisma.discoveredPrint.updateMany({ where: { url: { in: gone }, hidden: false }, data: { hidden: true, hideReason: "auto:gone" } });
      hidden += gone.length;
    }
  }
  return { checked: results.length, hidden, unknown: results.filter((r) => r.state === "unknown").length, broken };
}
