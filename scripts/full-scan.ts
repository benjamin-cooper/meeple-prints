/**
 * One-off full sweep of every game in the collection, ignoring the daily
 * cron's batch-size cap. Useful right after deploying the auto-scan
 * feature so Catalog doesn't have to wait ~7 days to catch up.
 *
 * Run against whichever database DATABASE_URL points at:
 *   npx tsx scripts/full-scan.ts            # local dev.db (default)
 *   DATABASE_URL=... DATABASE_AUTH_TOKEN=... npx tsx scripts/full-scan.ts   # Turso prod
 */
import "dotenv/config";
import { scanAll } from "../src/lib/scan";
import { judgeResults, type JudgeReply } from "../src/lib/providers/llm-judge";

/**
 * One tiny real call, so a missing, rejected or expired key shows up on every
 * run. Otherwise the screen only uses the key when a scan finds something new,
 * and it fails open: a broken key just keeps everything. "::warning::" flags
 * the run in GitHub.
 */
async function checkAiScreenKey(): Promise<boolean> {
  if (!process.env.ANTHROPIC_API_KEY) {
    console.log("::warning title=AI screen is off::ANTHROPIC_API_KEY is not set, so new results are NOT being screened.");
    return false;
  }
  const replies: JudgeReply[] = [];
  await judgeResults("Iliad", [{ url: "key-check", title: "Fate of Troy, a rap musical based on the Iliad", domain: "etsy.com" }], {
    onReply: (reply) => replies.push(reply),
  });
  const reply = replies[0];
  if (reply && reply.status === 200 && !reply.error) {
    console.log("[judge] key check: OK, the AI screen is working.");
    return true;
  }
  const detail = `${reply?.status ?? "no response"} ${reply?.error ?? ""}`.replace(/\s+/g, " ").trim();
  console.log(`::warning title=AI screen key check failed::New results are NOT being screened. Anthropic replied: ${detail}`);
  return false;
}

async function main() {
  const keyWorks = await checkAiScreenKey();
  // The workflow's "key check only" option: answer in seconds, scan nothing,
  // and fail the run if the key doesn't work.
  if (process.env.KEY_CHECK_ONLY === "true") process.exit(keyWorks ? 0 : 1);

  const result = await scanAll((done, total, name) => {
    process.stdout.write(`[${done + 1}/${total}] ${name}\n`);
  });
  console.log(`\nDone. Scanned ${result.scanned} games, found ${result.newPrints} new prints.`);
  // A site can stop working without failing the run (Thingiverse returned
  // nothing for weeks, unnoticed). Flag any that failed for many games.
  for (const [site, failure] of Object.entries(result.siteFailures)) {
    console.log(`${site}: search failed for ${failure.games} of ${result.scanned} games. Last error: ${failure.lastError}`);
    if (failure.games >= result.scanned / 4) {
      console.log(`::warning title=${site} search is failing::Failed for ${failure.games} of ${result.scanned} games. ${failure.lastError}`);
    }
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => process.exit(0));
