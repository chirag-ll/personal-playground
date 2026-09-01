const fs = require("fs");
const path = require("path");
const readline = require("readline");

const INPUT_CSV = "/Users/chirag/Downloads/Overall.csv";
const CLIENT_ID = "wuPtzxwQ5AN9Od3W2iODG7k1oEZD6s7ZgdPADENH";
const BASE_URL = "https://cf-blast.livelikecdn.com/api/v1/profile-by-custom-id";

const OUT_DIR = path.join(__dirname, "output");
const EXISTS_FILE = path.join(OUT_DIR, "sso_id_exists.txt");
const NOT_EXISTS_FILE = path.join(OUT_DIR, "sso_id_not_exists.txt");
const RESPONSES_LOG = path.join(OUT_DIR, "responses.jsonl");
const PROGRESS_FILE = path.join(OUT_DIR, "progress.json");

const CONCURRENCY = 20;
const MAX_RETRIES = 3;

fs.mkdirSync(OUT_DIR, { recursive: true });

function loadProcessed() {
  if (!fs.existsSync(PROGRESS_FILE)) return new Set();
  try {
    const data = JSON.parse(fs.readFileSync(PROGRESS_FILE, "utf8"));
    return new Set(data);
  } catch {
    return new Set();
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function checkProfile(ssoId) {
  const url = `${BASE_URL}/${CLIENT_ID}/${ssoId}/`;
  let lastError = null;

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    try {
      const res = await fetch(url, {
        method: "GET",
        headers: { accept: "application/json" },
      });

      let body = null;
      try {
        body = await res.json();
      } catch {
        body = null;
      }

      if (res.status === 429 || res.status >= 500) {
        lastError = `HTTP ${res.status}`;
        await sleep(500 * (attempt + 1));
        continue;
      }

      return { ssoId, status: res.status, exists: res.status === 200, body };
    } catch (err) {
      lastError = err.message;
      await sleep(500 * (attempt + 1));
    }
  }

  return { ssoId, status: null, exists: false, error: lastError };
}

async function runPool(items, worker, concurrency) {
  let index = 0;
  let active = 0;
  let completed = 0;

  return new Promise((resolve, reject) => {
    function next() {
      if (index >= items.length && active === 0) {
        resolve();
        return;
      }
      while (active < concurrency && index < items.length) {
        const item = items[index++];
        active++;
        worker(item)
          .then(() => {
            active--;
            completed++;
            if (completed % 100 === 0) {
              process.stdout.write(
                `\rProcessed ${completed}/${items.length}`
              );
            }
            next();
          })
          .catch(reject);
      }
    }
    next();
  });
}

async function main() {
  const processed = loadProcessed();
  const ssoIds = [];

  const rl = readline.createInterface({
    input: fs.createReadStream(INPUT_CSV),
    crlfDelay: Infinity,
  });

  let isFirstLine = true;
  for await (const line of rl) {
    if (isFirstLine) {
      isFirstLine = false;
      continue;
    }
    if (!line.trim()) continue;
    const ssoId = line.split(",")[0].trim();
    if (ssoId && !processed.has(ssoId)) {
      ssoIds.push(ssoId);
    }
  }

  console.log(`Total sso_ids to check: ${ssoIds.length}`);

  const existsStream = fs.createWriteStream(EXISTS_FILE, { flags: "a" });
  const notExistsStream = fs.createWriteStream(NOT_EXISTS_FILE, { flags: "a" });
  const responsesStream = fs.createWriteStream(RESPONSES_LOG, { flags: "a" });

  const processedIds = Array.from(processed);

  async function worker(ssoId) {
    const result = await checkProfile(ssoId);

    responsesStream.write(JSON.stringify(result) + "\n");

    if (result.exists) {
      existsStream.write(ssoId + "\n");
    } else {
      notExistsStream.write(ssoId + "\n");
    }

    processedIds.push(ssoId);
    if (processedIds.length % 50 === 0) {
      fs.writeFileSync(PROGRESS_FILE, JSON.stringify(processedIds));
    }
  }

  await runPool(ssoIds, worker, CONCURRENCY);

  fs.writeFileSync(PROGRESS_FILE, JSON.stringify(processedIds));

  existsStream.end();
  notExistsStream.end();
  responsesStream.end();

  console.log(`\nDone. Results in ${OUT_DIR}`);
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
