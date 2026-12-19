import { searchPages, type SearchIndex } from "../src/crawl";

export function displaySearchResults(pages: SearchIndex, searchQuery: string) {
  const results = searchPages(pages, searchQuery);

  if (results.length === 0) {
    console.log(`No results found for "${searchQuery}"`);
    return;
  }

  // Show top 10 most relevant results
  const topResults = results.slice(0, 10);
  const totalResults = results.length;

  console.log(`\n🔍 Search results for "${searchQuery}":\n`);
  console.log("─".repeat(60));

  topResults.forEach((page, index) => {
    console.log(`\n${index + 1}. ${page.title}`);
    console.log(`   📎 ${page.url}`);
    console.log(`   (Found ${page.count} time${page.count > 1 ? "s" : ""})`);
  });

  console.log("\n" + "─".repeat(60));
  if (totalResults > 10) {
    console.log(`Showing top 10 of ${totalResults} results`);
  } else {
    console.log(`Total: ${totalResults} result${totalResults > 1 ? "s" : ""}`);
  }
}
