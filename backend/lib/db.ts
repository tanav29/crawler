import { Prisma, type CrawledPage, type PrismaClient } from "../generated/prisma/client";
import type { PageInfo } from "../src/crawl";

// Keep each statement below 999 SQLite parameters (nine per page).
const PAGE_BATCH_SIZE = 100;

export async function saveCrawl(prisma: PrismaClient, siteUrl: string, pages: PageInfo[]) {
  if (pages.length === 0) return;
  const now = new Date();
  const timestamp = now.toISOString();
  const writes: Prisma.PrismaPromise<unknown>[] = [
    prisma.crawledSite.upsert({
      where: { url: siteUrl },
      create: { url: siteUrl },
      update: { updatedAt: now },
    }),
  ];
  for (let offset = 0; offset < pages.length; offset += PAGE_BATCH_SIZE) {
    const rows = pages.slice(offset, offset + PAGE_BATCH_SIZE).map(
      ({ url, title, description, favicon, siteName }) => Prisma.sql`
        (${crypto.randomUUID()}, ${url}, ${siteUrl}, ${title}, ${description}, ${favicon}, ${siteName}, ${timestamp}, ${timestamp})
      `,
    );
    writes.push(prisma.$executeRaw`
      INSERT INTO "CrawledPage"
        ("id", "url", "siteUrl", "title", "description", "favicon", "siteName", "createdAt", "updatedAt")
      VALUES ${Prisma.join(rows)}
      ON CONFLICT ("url") DO UPDATE SET
        "title" = excluded."title",
        "description" = excluded."description",
        "favicon" = excluded."favicon",
        "siteName" = excluded."siteName",
        "updatedAt" = excluded."updatedAt"
    `);
  }
  // Publish the site and all its pages together.
  await prisma.$transaction(writes);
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
