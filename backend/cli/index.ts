import { saveCrawl } from "../lib/db";
import { createClient } from "../lib/prisma";
import {
  crawlPage, DEFAULT_CRAWL_LIMIT, getTitleMapping, MAX_CRAWL_LIMIT, validLimit, webURL,
} from "../src/crawl";
import { displaySearchResults } from "./results";

async function main() {
  const args = Bun.argv.slice(2);
  const options = args.filter((arg) => arg.startsWith("--"));
  const [input, ...terms] = args.filter((arg) => !arg.startsWith("--"));
  const url = input && webURL(input);
  const option = options[0];
  if (!url || options.length > 1 || (option && !/^--limit=\d+$/.test(option))) {
    throw new Error("Usage: bun run crawl <http(s) URL> [search query] [--limit=N]");
  }
  const limit = option ? Number(option.slice("--limit=".length)) : DEFAULT_CRAWL_LIMIT;
  if (!validLimit(limit)) {
    throw new Error(`Limit must be an integer from 1 to ${MAX_CRAWL_LIMIT}`);
  }

  console.log(`Starting crawl of ${url.href} (limit: ${limit} pages)`);
  const start = performance.now();
  const pages = await crawlPage(url.href, url.href, {}, limit);
  const results = Object.values(pages);
  if (!results.length) throw new Error("No HTML pages found. Check the URL and try again.");

  const prisma = createClient();
  try {
    await saveCrawl(prisma, url.href, results);
  } finally {
    await prisma.$disconnect();
  }

  await Bun.write("report.json", JSON.stringify(pages, null, 2));
  await Bun.write("titles.json", JSON.stringify(getTitleMapping(pages), null, 2));
  console.log(`Indexed ${results.length} pages in ${((performance.now() - start) / 1000).toFixed(2)}s`);
  if (terms.length) displaySearchResults(pages, terms.join(" "));
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
