// Compares the points report run with a date filter (start_date..end_date)
// against the same report run without a filter (all time), and checks that
// the filtered numbers are consistent with the all-time numbers.
//
// Usage: node compare.js

const fs = require("fs");
const path = require("path");

const START_DATE = "2026-10-01";
const END_DATE = "2026-10-27";

const load = (file) =>
  JSON.parse(fs.readFileSync(path.join(__dirname, file), "utf8"));

const filtered = load("data-with-filter.json");
const unfiltered = load("data-without-filter.json");

const byId = (rows) => new Map(rows.map((r) => [r.livelike_user_id, r]));
const f = byId(filtered);
const u = byId(unfiltered);

const issues = {
  filteredBalanceMismatch: [], // opening + earned - redeemed != closing (filtered)
  unfilteredBalanceMismatch: [], // same check on the all-time report
  unfilteredOpeningNotZero: [], // all-time report should start from 0
  earnedExceedsAllTime: [], // filtered earned > all-time earned
  redeemedExceedsAllTime: [], // filtered redeemed > all-time redeemed
  negativeOpening: [], // filtered opening balance < 0
  closingDiffers: [], // filtered closing != all-time closing (activity after END_DATE?)
  onlyInFiltered: [],
  onlyInUnfiltered: [],
};

const net = (r) => r.points_earned - r.points_redeemed;

for (const [id, ur] of u) {
  if (ur.opening_balance + net(ur) !== ur.closing_balance)
    issues.unfilteredBalanceMismatch.push(ur);
  if (ur.opening_balance !== 0) issues.unfilteredOpeningNotZero.push(ur);
  if (!f.has(id)) issues.onlyInUnfiltered.push(ur);
}

let usersWithActivityInRange = 0;
let usersWithActivityBeforeRange = 0;
const totals = { fEarned: 0, fRedeemed: 0, uEarned: 0, uRedeemed: 0 };

for (const [id, fr] of f) {
  const ur = u.get(id);
  if (!ur) {
    issues.onlyInFiltered.push(fr);
    continue;
  }
  totals.fEarned += fr.points_earned;
  totals.fRedeemed += fr.points_redeemed;
  totals.uEarned += ur.points_earned;
  totals.uRedeemed += ur.points_redeemed;
  if (fr.points_earned || fr.points_redeemed) usersWithActivityInRange++;
  if (fr.opening_balance) usersWithActivityBeforeRange++;

  if (fr.opening_balance + net(fr) !== fr.closing_balance)
    issues.filteredBalanceMismatch.push({ filtered: fr });
  if (fr.points_earned > ur.points_earned)
    issues.earnedExceedsAllTime.push({ filtered: fr, allTime: ur });
  if (fr.points_redeemed > ur.points_redeemed)
    issues.redeemedExceedsAllTime.push({ filtered: fr, allTime: ur });
  if (fr.opening_balance < 0) issues.negativeOpening.push({ filtered: fr });
  if (fr.closing_balance !== ur.closing_balance)
    issues.closingDiffers.push({
      filtered: fr,
      allTime: ur,
      afterRangeNet: ur.closing_balance - fr.closing_balance,
    });
}

console.log(`Date filter: ${START_DATE} .. ${END_DATE}`);
console.log(`Users  filtered: ${filtered.length}  all-time: ${unfiltered.length}`);
console.log(`Users with activity in range: ${usersWithActivityInRange}`);
console.log(`Users with balance before range (opening > 0): ${usersWithActivityBeforeRange}`);
console.log(
  `Points earned   in range: ${totals.fEarned}  all-time: ${totals.uEarned}  (before/after range: ${totals.uEarned - totals.fEarned})`
);
console.log(
  `Points redeemed in range: ${totals.fRedeemed}  all-time: ${totals.uRedeemed}  (before/after range: ${totals.uRedeemed - totals.fRedeemed})`
);
console.log();

for (const [name, list] of Object.entries(issues)) {
  console.log(`${list.length === 0 ? "OK  " : "FAIL"} ${name}: ${list.length}`);
}

const out = path.join(__dirname, "compare-issues.json");
fs.writeFileSync(out, JSON.stringify(issues, null, 2));
console.log(`\nDetails written to ${out}`);
