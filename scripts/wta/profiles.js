// Check which custom IDs in custom_ids.csv exist as profiles in the WTA prod app.
// Usage: node scripts/wta/profiles.js <CLIENT_ID> [concurrency]
// Writes a single CSV: output/profiles_status.csv with columns id,exists (true/false).
// Resumable: re-running skips IDs already in that file. IDs that keep failing are
// left out (logged to console) so a re-run retries them.
const fs = require("fs");
const path = require("path");

const CLIENT_ID = process.argv[2] || process.env.WTA_CLIENT_ID;
const CONCURRENCY = Number(process.argv[3]) || 30;
const BASE_URL = "https://cf-blast.livelikecdn.com/api/v1/profile-by-custom-id";
const INPUT_CSV = path.join(__dirname, "custom_ids.csv");
const OUT_DIR = path.join(__dirname, "output");
const OUT_FILE = path.join(OUT_DIR, "profiles_status.csv");
const MAX_RETRIES = 5;

if (!CLIENT_ID) {
  console.error("Usage: node profiles.js <CLIENT_ID> [concurrency]");
  process.exit(1);
}
fs.mkdirSync(OUT_DIR, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readLines = (f) =>
  fs.existsSync(f) ? fs.readFileSync(f, "utf8").split("\n").map((s) => s.trim()).filter(Boolean) : [];

async function check(id) {
  const url = `${BASE_URL}/${CLIENT_ID}/${id}/`;
  let lastError;
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    try {
      const res = await fetch(url, { headers: { accept: "application/json" } });
      if (res.status === 200) return { exists: true };
      if (res.status === 404) return { exists: false };
      lastError = `HTTP ${res.status}`;
    } catch (e) {
      lastError = e.message;
    }
    await sleep(500 * 2 ** attempt);
  }
  return { error: lastError };
}

async function main() {
  const isNew = !fs.existsSync(OUT_FILE);
  const done = new Set(readLines(OUT_FILE).slice(1).map((l) => l.split(",")[0]));
  const ids = [...new Set(readLines(INPUT_CSV).slice(1))].filter((id) => !done.has(id));
  console.log(`Already done: ${done.size}, remaining: ${ids.length}`);

  const out = fs.createWriteStream(OUT_FILE, { flags: "a" });
  if (isNew) out.write("id,exists\n");

  let i = 0, completed = 0, found = 0, errors = 0;
  const start = Date.now();
  async function worker() {
    while (i < ids.length) {
      const id = ids[i++];
      const r = await check(id);
      if (r.error) { errors++; console.error(`ERROR ${id}: ${r.error}`); }
      else { if (r.exists) found++; out.write(`${id},${r.exists}\n`); }
      if (++completed % 1000 === 0) {
        const rate = completed / ((Date.now() - start) / 1000);
        console.log(`${completed}/${ids.length} | exists ${found} | errors ${errors} | ${rate.toFixed(0)}/s`);
      }
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  await new Promise((r) => out.end(r));

  const rows = readLines(OUT_FILE).slice(1);
  const totalExists = rows.filter((l) => l.endsWith(",true")).length;
  console.log(`\nDone. checked: ${rows.length}, exists: ${totalExists}, not exists: ${rows.length - totalExists}, errors this run: ${errors}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
