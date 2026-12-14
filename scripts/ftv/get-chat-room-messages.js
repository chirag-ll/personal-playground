/**
 * Fetches every message from a LiveLike chat room and writes them to a CSV file.
 *
 * The API returns the latest `page_size` messages first. Each response includes
 * a `previous` field: a full URL pointing to the *next older* page of messages.
 * We follow `previous` repeatedly until it is `null`, which means we've walked
 * all the way back to the first message in the room.
 *
 * Usage:
 *   node scripts/ftv/get-chat-room-messages.js [outputPath]
 *
 * Config (env vars, all optional - defaults match the example curl request):
 *   CHAT_ROOM_ID      chat room id to export
 *   CHAT_AUTH_TOKEN   bearer token for the Authorization header
 *   CHAT_BASE_URL     base API url
 *   PAGE_SIZE         number of messages per page (default 20)
 *   REQUEST_DELAY_MS  delay between page requests, ms (default 250)
 *
 * NOTE: the bearer token below is only a convenience default for local/manual
 * runs. Prefer passing CHAT_AUTH_TOKEN as an env var instead of committing
 * real tokens to the repo.
 */

const path = require('path');
const axios = require('axios');
const { writeToPath } = require('fast-csv');

const CHAT_ROOM_ID = process.env.CHAT_ROOM_ID || 'c8b2a17b-2263-4872-83c8-8ff31e3f82f9';
const AUTH_TOKEN =
  process.env.CHAT_AUTH_TOKEN || 'kogkc95Vn2A4rk7YHoBvSh76A4uGlEzbjwwj5sxVJTUQaucn_JTPAA';
const BASE_URL = process.env.CHAT_BASE_URL || 'https://cf-blast.livelikecdn.com/api/v1/chatroom-messages/';
const PAGE_SIZE = Number(process.env.PAGE_SIZE || 25);
const REQUEST_DELAY_MS = Number(process.env.REQUEST_DELAY_MS || 250);
const MAX_RETRIES = 3;

const OUTPUT_PATH =
  process.argv[2] || path.join(__dirname, `chat-room-messages-${CHAT_ROOM_ID}.csv`);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function fetchPage(url) {
  for (let attempt = 1; attempt <= MAX_RETRIES; attempt += 1) {
    try {
      const { data } = await axios.get(url, {
        headers: {
          accept: 'application/json',
          Authorization: `Bearer ${AUTH_TOKEN}`,
        },
      });
      return data;
    } catch (err) {
      const status = err.response?.status;
      console.error(
        `Request failed (attempt ${attempt}/${MAX_RETRIES})${status ? ` [HTTP ${status}]` : ''}: ${err.message}`
      );
      if (attempt === MAX_RETRIES) throw err;
      await sleep(1000 * attempt);
    }
  }
  return undefined;
}

function toCsvRow(msg) {
  return {
    message_id: msg.id,
    sender_nickname: msg.sender_nickname,
    message: msg.message,
    created_at: msg.created_at,
  };
}

async function fetchAllMessages() {
  const allMessages = [];
  const seenIds = new Set();
  let url = `${BASE_URL}?chat_room_id=${CHAT_ROOM_ID}&page_size=${PAGE_SIZE}`;
  let page = 1;

  while (url) {
    console.log(`Fetching page ${page}: ${url}`);
    const data = await fetchPage(url);
    const results = data?.results || [];

    let newCount = 0;
    for (const msg of results) {
      if (!seenIds.has(msg.id)) {
        seenIds.add(msg.id);
        allMessages.push(msg);
        newCount += 1;
      }
    }

    console.log(`  -> got ${results.length} messages (${newCount} new, total so far: ${allMessages.length})`);

    const nextUrl = data?.previous || null;
    // Safety net: stop if the API loops back to the same url or returns no new messages.
    if (!nextUrl || nextUrl === url || newCount === 0) {
      url = null;
    } else {
      url = nextUrl;
      page += 1;
      if (REQUEST_DELAY_MS > 0) {
        await sleep(REQUEST_DELAY_MS);
      }
    }
  }

  return allMessages;
}

async function main() {
  console.log(`Fetching all messages for chat room ${CHAT_ROOM_ID}...`);
  const messages = await fetchAllMessages();

  // Pages come back newest-first (we walk backwards in time via `previous`).
  // Sort explicitly by created_at (rather than relying on fetch/insertion order)
  // so the CSV is reliably chronological (oldest -> newest) even if a page's
  // internal ordering or a retry ever introduces slight inconsistencies.
  messages.sort((a, b) => new Date(a.created_at) - new Date(b.created_at));

  const rows = messages.map(toCsvRow);

  await new Promise((resolve, reject) => {
    writeToPath(OUTPUT_PATH, rows, { headers: true })
      .on('error', reject)
      .on('finish', resolve);
  });

  console.log(`Done. Wrote ${rows.length} messages to ${OUTPUT_PATH}`);
}

main().catch((err) => {
  console.error('Failed to fetch chat room messages:', err.message);
  process.exit(1);
});
