import type { CrawledPage, PrismaClient } from "../generated/prisma/client";
import type { PageInfo } from "../src/crawl";

export async function saveCrawl(prisma: PrismaClient, siteUrl: string, pages: PageInfo[]) {
  // Keep the previous index intact if fetching or saving fails.
  if (pages.length === 0) return;
  await prisma.$transaction([
    prisma.crawledSite.upsert({
      where: { url: siteUrl },
      create: { url: siteUrl },
      update: { updatedAt: new Date() },
    }),
    ...pages.map(({ url, title, description, favicon, siteName }) =>
      prisma.crawledPage.upsert({
        where: { url },
        create: { url, siteUrl, title, description, favicon, siteName },
        update: { title, description, favicon, siteName },
      })
    ),
  ]);
}

export function searchTitles(prisma: PrismaClient, query: string, skip: number, take: number) {
  // SQLite LIKE would treat "%" and "_" in a search term as wildcards.
  return prisma.$queryRaw<CrawledPage[]>`
    SELECT * FROM "CrawledPage"
    WHERE instr(lower("title"), lower(${query})) > 0
    ORDER BY "title", "url"
    LIMIT ${take} OFFSET ${skip}
  `;
}

export function listSites(prisma: PrismaClient) {
  return prisma.crawledSite.findMany({
    orderBy: [{ updatedAt: "desc" }, { url: "asc" }],
  });
}
