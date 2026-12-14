// Exports all leaderboard views (with creator profile details) to leaderboard-views.csv
// Usage: node scripts/psg/export-leaderboard-views.js

const fs = require("fs");
const path = require("path");

const BASE_URL = "https://cf-blast.livelikecdn.com/api/v1";
const LEADERBOARD_ID = "fd8cf22a-8c44-47d0-b886-bff7a5ccaedd";
const ACCESS_TOKEN = "WLDlKfzCfS0j2c458bnCekbiLpKfk3T9C8mBZjj9qPdeoxGo4WmqLQ";
const OUTPUT_FILE = path.join(__dirname, "leaderboard-views.csv");
const CONCURRENCY = 10;

const headers = {
  accept: "application/json",
  Authorization: `Bearer ${ACCESS_TOKEN}`,
};

async function fetchJson(url) {
  const res = await fetch(url, { headers });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText} for ${url}`);
  return res.json();
}

async function fetchAllViews() {
  const views = [];
  let url = `${BASE_URL}/leaderboard-views/?leaderboard_id=${LEADERBOARD_ID}`;
  while (url) {
    const data = await fetchJson(url);
    const others = data.results.filter((v) => v.leaderboard_id !== LEADERBOARD_ID);
    if (others.length) {
      console.warn(`Skipping ${others.length} views from other leaderboards`);
    }
    views.push(...data.results.filter((v) => v.leaderboard_id === LEADERBOARD_ID));
    console.log(`Fetched ${views.length}/${data.count} views`);
    url = data.next;
  }
  return views;
}

async function fetchProfiles(profileIds) {
  const profiles = {};
  const queue = [...profileIds];
  async function worker() {
    while (queue.length) {
      const id = queue.shift();
      try {
        profiles[id] = await fetchJson(`${BASE_URL}/profiles/${id}/`);
      } catch (err) {
        console.error(`Failed to fetch profile ${id}: ${err.message}`);
        profiles[id] = null;
      }
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  return profiles;
}

function getAttribute(view, key) {
  const attr = (view.attributes || []).find((a) => a.key === key);
  return attr ? attr.value : "";
}

function toCsvValue(value) {
  const str = value == null ? "" : String(value);
  return /[",\n\r]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
}

async function main() {
  const views = await fetchAllViews();

  const creatorIds = new Set(
    views.map((v) => getAttribute(v, "creator_profile_id")).filter(Boolean)
  );
  console.log(`Fetching ${creatorIds.size} creator profiles...`);
  const profiles = await fetchProfiles(creatorIds);

  const columns = [
    "view_id",
    "view_name",
    "created_by_profile_id",
    "created_by_nickname",
    "created_by_custom_id",
    "end_date",
  ];
  const rows = views.map((view) => {
    const creatorId = getAttribute(view, "creator_profile_id");
    const profile = profiles[creatorId] || {};
    return [
      view.id,
      view.name,
      creatorId,
      profile.nickname,
      profile.custom_id,
      getAttribute(view, "end_date"),
    ];
  });

  const csv = [columns, ...rows].map((r) => r.map(toCsvValue).join(",")).join("\n");
  fs.writeFileSync(OUTPUT_FILE, csv + "\n");
  console.log(`Wrote ${rows.length} rows to ${OUTPUT_FILE}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
