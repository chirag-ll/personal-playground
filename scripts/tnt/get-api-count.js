const fs = require("fs");

const INPUT_CSV = "/Users/chirag/Downloads/f81af777-ee82-455f-bdaf-5517481e33a1.csv";

function parseCsv(text) {
  const lines = text.trim().split("\n");
  const header = lines[0].split(",").map((h) => h.replace(/"/g, "").trim());

  return lines.slice(1).map((line) => {
    const values = line.split(",").map((v) => v.replace(/"/g, "").trim());
    const row = {};
    header.forEach((key, i) => {
      row[key] = values[i];
    });
    return row;
  });
}

function main() {
  const csvText = fs.readFileSync(INPUT_CSV, "utf8");
  const rows = parseCsv(csvText);

  const byPlatformMethod = {};
  const byMethod = {};
  const byPlatform = {};
  let total = 0;

  for (const row of rows) {
    const platform = row.platform;
    const method = row.method;
    const requests = Number(row.requests) || 0;

    const key = `${platform} - ${method}`;
    byPlatformMethod[key] = (byPlatformMethod[key] || 0) + requests;
    byMethod[method] = (byMethod[method] || 0) + requests;
    byPlatform[platform] = (byPlatform[platform] || 0) + requests;
    total += requests;
  }

  console.log("=== By Platform + Method ===");
  Object.entries(byPlatformMethod)
    .sort((a, b) => b[1] - a[1])
    .forEach(([key, count]) => console.log(`${key}: ${count}`));

  console.log("\n=== By Method ===");
  Object.entries(byMethod)
    .sort((a, b) => b[1] - a[1])
    .forEach(([key, count]) => console.log(`${key}: ${count}`));

  console.log("\n=== By Platform ===");
  Object.entries(byPlatform)
    .sort((a, b) => b[1] - a[1])
    .forEach(([key, count]) => console.log(`${key}: ${count}`));

  console.log(`\n=== Total API Calls: ${total} ===`);
}

main();
