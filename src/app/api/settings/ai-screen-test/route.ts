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
