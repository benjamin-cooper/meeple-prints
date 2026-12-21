/**
 * GET /api/settings/ai-screen-test
 * Runs the AI screen (llm-judge.ts) on a few fixed titles and returns what
 * the model actually replied. The screen fails open and Vercel's free tier
 * keeps logs for about an hour, so without this "it kept everything" and "it
 * isn't working" look identical. Stores nothing. Behind the session check in
 * proxy.ts like every non-public route; each call costs a fraction of a cent.
 *
 * The junk titles are real results that were later hidden by hand; the last
 * one in each case should be kept.
 */
import { judgeResults, shouldJudge, type JudgeReply } from "@/lib/providers/llm-judge";
import { searchAllProviders } from "@/lib/providers";
import { getProviderCredentials } from "@/lib/providers/env-credentials";

export const dynamic = "force-dynamic";

const CASES: { game: string; titles: string[] }[] = [
  { game: "Iliad", titles: ["Fate of Troy, A Rap Musical: Based on The Iliad of Homer"] },
  { game: "Sand", titles: ["Sand Tray Therapy Guide for Therapists, Sandtray Therapy"] },
  {
    game: "Falling",
    titles: ["Interactive Christmas Live Wallpaper, 10 Winter Worlds", "Falling Board Game Insert"],
  },
  {
    game: "Inferno",
    titles: [
      "Star Wars Inferno Tie Pilot Helmet 3D Print Files",
      "Inferno Shadow Ninja STL | Masked Warrior Statue, 30cm",
      "Heroes of Might and Magic 3 - Inferno - 3D Printable Figure",
      "Inferno board game insert organizer",
    ],
  },
];

export async function GET() {
  const results = [];
  for (const c of CASES) {
    const replies: JudgeReply[] = [];
    const candidates = c.titles.map((title, i) => ({ url: `test-${i}`, title, domain: "etsy.com" }));
    const rejected = await judgeResults(c.game, candidates, { onReply: (r) => replies.push(r) });
    results.push({
      game: c.game,
      screened: shouldJudge(c.game),
      verdicts: candidates.map((x) => ({ title: x.title, verdict: rejected.get(x.url) ?? "keep" })),
      replies,
    });
  }
  return Response.json({
    keyConfigured: Boolean(process.env.ANTHROPIC_API_KEY),
    scope: process.env.LLM_JUDGE_SCOPE ?? "(unset: every game)",
    model: process.env.JUDGE_MODEL ?? "(default)",
    results,
  });
}

const TEST_MODELS = ["claude-haiku-4-5-20251001", "claude-haiku-5-5"];

interface Variant {
  model?: string;
  strictMinis?: boolean;
}

/** Only the listed models, so a request can't run an expensive one. */
function readVariant(raw: unknown): Variant {
  const v = (raw ?? {}) as { model?: unknown; strictMinis?: unknown };
  return {
    model: TEST_MODELS.find((m) => m === v.model),
    strictMinis: v.strictMinis === true,
  };
}

function usageOf(replies: JudgeReply[]) {
  return replies.reduce(
    (sum, r) => ({
      input: sum.input + (r.usage?.input_tokens ?? 0),
      output: sum.output + (r.usage?.output_tokens ?? 0),
    }),
    { input: 0, output: 0 }
  );
}

/**
 * POST { game, items: [{ title, domain }], variant? } (max 40): what the screen
 * would say about these titles. For measuring it against results already hidden or
 * kept by hand before changing its prompt or model. Stores nothing.
 */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as {
    game?: unknown;
    items?: unknown;
    live?: unknown;
    variant?: unknown;
    variants?: unknown;
  } | null;
  if (typeof body?.game === "string" && body.live === true) {
    const variants = Array.isArray(body.variants) ? body.variants.slice(0, 4).map(readVariant) : null;
    return Response.json(variants ? await liveCompare(body.game, variants) : await liveDryRun(body.game));
  }
  const items = Array.isArray(body?.items) ? (body.items as { title?: unknown; domain?: unknown }[]).slice(0, 40) : [];
  if (typeof body?.game !== "string" || items.length === 0) {
    return Response.json({ error: "game and items are required." }, { status: 400 });
  }
  const candidates = items.map((it, i) => ({
    url: `test-${i}`,
    title: String(it.title ?? "").slice(0, 300),
    domain: String(it.domain ?? ""),
  }));
  const replies: JudgeReply[] = [];
  const rejected = await judgeResults(body.game, candidates, {
    ...readVariant(body.variant),
    onReply: (r) => replies.push(r),
  });
  return Response.json({
    verdicts: candidates.map((c) => rejected.get(c.url) ?? "keep"),
    failures: replies.filter((r) => r.error || r.stopReason !== "end_turn"),
    usage: usageOf(replies),
  });
}

/** One live search, screened once per variant with descriptions, as a scan would. */
async function liveCompare(game: string, variants: Variant[]) {
  const outcomes = await searchAllProviders(game, getProviderCredentials());
  const candidates = outcomes.flatMap((o) =>
    o.results.map((r) => ({ url: r.url, title: r.title, domain: o.domain, description: r.description }))
  );
  const runs: { rejected: Awaited<ReturnType<typeof judgeResults>>; replies: JudgeReply[] }[] = [];
  for (const variant of variants) {
    const replies: JudgeReply[] = [];
    const rejected = await judgeResults(game, candidates, { ...variant, onReply: (r) => replies.push(r) });
    runs.push({ rejected, replies });
  }
  return {
    rows: candidates.map((c) => ({
      url: c.url,
      domain: c.domain,
      title: c.title,
      verdicts: runs.map((run) => run.rejected.get(c.url) ?? "keep"),
    })),
    failures: runs.map((run) => run.replies.filter((r) => r.error || r.stopReason !== "end_turn")),
    usage: runs.map((run) => usageOf(run.replies)),
  };
}

/**
 * POST { game, live: true }: search every site for the game right now and
 * screen what comes back twice, with and without each result's description,
 * to see exactly what a real scan would send and get. Stores nothing.
 */
async function liveDryRun(game: string) {
  const outcomes = await searchAllProviders(game, getProviderCredentials());
  const candidates = outcomes.flatMap((o) =>
    o.results.map((r) => ({ url: r.url, title: r.title, domain: o.domain, description: r.description }))
  );
  const run = async (list: typeof candidates) => {
    const replies: JudgeReply[] = [];
    const rejected = await judgeResults(game, list, { onReply: (r) => replies.push(r) });
    return { rejected, replies };
  };
  const withDescription = await run(candidates);
  const titleOnly = await run(candidates.map((c) => ({ ...c, description: null })));
  return {
    rows: candidates.map((c) => ({
      domain: c.domain,
      title: c.title,
      descriptionLength: c.description?.length ?? 0,
      withDescription: withDescription.rejected.get(c.url) ?? "keep",
      titleOnly: titleOnly.rejected.get(c.url) ?? "keep",
    })),
    errors: outcomes.filter((o) => o.error).map((o) => `${o.domain}: ${o.error}`),
    withDescriptionReplies: withDescription.replies,
    titleOnlyReplies: titleOnly.replies,
  };
}
