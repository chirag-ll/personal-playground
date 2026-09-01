const fs = require("fs");

const raw = fs.readFileSync("/Users/chirag/Desktop/chirag/webSdkPlayground/scripts/serie-a/rosters.json", "utf8");
const data = JSON.parse(raw);

const rosters = data.rosters ?? [];

for (const roster of rosters) {
  const team = roster.team ?? {};
  console.log(`Team: ${team.shortName}  (id: ${team.teamId})`);
  for (const player of roster.players ?? []) {
    console.log(`  - ${player.displayName}  (id: ${player.playerId})`);
  }
  console.log();
}