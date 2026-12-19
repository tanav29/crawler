-- Earlier CLI crawls could write pages without creating their parent site.
INSERT INTO "CrawledSite" ("id", "url", "createdAt", "updatedAt")
SELECT lower(hex(randomblob(16))), "siteUrl", min("createdAt"), max("updatedAt")
FROM "CrawledPage"
WHERE "siteUrl" NOT IN (SELECT "url" FROM "CrawledSite")
GROUP BY "siteUrl";

CREATE TABLE "new_CrawledPage" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "url" TEXT NOT NULL,
    "siteUrl" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "CrawledPage_siteUrl_fkey" FOREIGN KEY ("siteUrl") REFERENCES "CrawledSite" ("url") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_CrawledPage" ("id", "url", "siteUrl", "title", "createdAt", "updatedAt")
SELECT "id", "url", "siteUrl", "title", "createdAt", "updatedAt" FROM "CrawledPage";
DROP TABLE "CrawledPage";
ALTER TABLE "new_CrawledPage" RENAME TO "CrawledPage";
CREATE UNIQUE INDEX "CrawledPage_url_key" ON "CrawledPage"("url");
CREATE INDEX "CrawledPage_siteUrl_idx" ON "CrawledPage"("siteUrl");
CREATE INDEX "CrawledPage_title_idx" ON "CrawledPage"("title");
CREATE INDEX "CrawledPage_createdAt_idx" ON "CrawledPage"("createdAt");
CREATE INDEX "CrawledSite_createdAt_idx" ON "CrawledSite"("createdAt");
