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
import { hideDeadListings } from "../src/lib/dead-listings";
import { getProviderCredentials } from "../src/lib/providers/env-credentials";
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

// Blocked by a bot check since October; a warning, so it doesn't fail every run.
const KNOWN_BLOCKED = new Set(["Thingiverse"]);

async function main() {
  const keyWorks = await checkAiScreenKey();
  // The workflow's "key check only" option: answer in seconds, scan nothing,
  // and fail the run if the key doesn't work.
  if (process.env.KEY_CHECK_ONLY === "true") process.exit(keyWorks ? 0 : 1);

  const result = await scanAll((done, total, name) => {
    process.stdout.write(`[${done + 1}/${total}] ${name}\n`);
  });
  console.log(`\nDone. Scanned ${result.scanned} games, found ${result.newPrints} new prints.`);
  // A site can stop working without stopping the scan (Thingiverse returned
  // nothing for weeks, unnoticed). Flag any that failed for many games, and
  // fail the run -- GitHub emails about that -- if one failed for most.
  for (const [site, failure] of Object.entries(result.siteFailures)) {
    console.log(`${site}: search failed for ${failure.games} of ${result.scanned} games. Last error: ${failure.lastError}`);
    if (failure.games >= result.scanned / 4) {
      const broken = failure.games >= result.scanned / 2 && !KNOWN_BLOCKED.has(site);
      console.log(`::${broken ? "error" : "warning"} title=${site} search is failing::Failed for ${failure.games} of ${result.scanned} games. ${failure.lastError}`);
      if (broken) process.exitCode = 1;
    }
  }

  const dead = await hideDeadListings(getProviderCredentials());
  console.log(`Checked ${dead.checked} listings not seen lately: ${dead.hidden} gone (now hidden), ${dead.unknown} no clear answer.`);
  for (const message of dead.broken) console.log(`::warning title=Dead listing check skipped a site::${message}, so nothing was hidden for it.`);

  // Checked at the start; fail only now so a bad key doesn't stop the scan.
  if (!keyWorks) process.exitCode = 1;
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => process.exit());
