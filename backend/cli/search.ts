import { displaySearchResults } from "./results";

const query = Bun.argv.slice(2).join(" ").trim();
const report = Bun.file("report.json");

if (!query) {
  console.error("Usage: bun run search <search query>");
  process.exitCode = 1;
} else if (!(await report.exists())) {
  console.error("No report.json found. Run bun run crawl first.");
  process.exitCode = 1;
} else {
  displaySearchResults(await report.json(), query);
}
