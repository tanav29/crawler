import { afterAll, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { rm } from "node:fs/promises";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { createClient } from "../lib/prisma";
import { saveCrawl } from "../lib/db";
import { createApp } from "../src/app";

const dir = mkdtempSync(join(tmpdir(), "crawler-"));
const file = join(dir, "index.db");
const db = new Database(file, { create: true });
const migrations = new Bun.Glob("*/migration.sql");
const cwd = join(import.meta.dir, "../prisma/migrations");
for (const path of [...migrations.scanSync({ cwd })].sort()) {
  db.exec(await Bun.file(join(cwd, path)).text());
}
db.close();
const prisma = createClient(pathToFileURL(file).href);
const app = createApp(prisma);

afterAll(async () => {
  await prisma.$disconnect();
  // Release native SQLite handles before removing the file on Windows.
  Bun.gc(true);
  await Bun.sleep(0);
  Bun.gc(true);
  await rm(dir, { recursive: true, force: true, maxRetries: 5 });
});

function crawl(body: unknown) {
  return app.request("/crawl", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

test("lists a site's pages and deletes the site and its pages", async () => {
  const site = await prisma.crawledSite.create({
    data: { url: "https://manage.example/", pages: { create: [
      { url: "https://manage.example/a", title: "Manage test page" },
      { url: "https://manage.example/b", title: "Another page" },
    ] } },
  });
  const other = await prisma.crawledSite.create({
    data: { url: "https://other.example/", pages: { create: { url: "https://other.example/a", title: "Manage test page" } } },
  });
  const pages = await app.request(`/sites/${site.id}/pages`);
  expect(pages.status).toBe(200);
  expect(await pages.json()).toMatchObject({ data: [
    { url: "https://manage.example/b" }, { url: "https://manage.example/a" },
  ] });
  expect((await app.request(`/sites/${site.id}`, { method: "DELETE" })).status).toBe(200);
  expect((await app.request(`/sites/${site.id}/pages`)).status).toBe(404);
  expect((await app.request(`/sites/${site.id}`, { method: "DELETE" })).status).toBe(404);
  expect(await (await app.request("/search?q=Manage%20test%20page")).json()).toMatchObject([{ url: "https://other.example/a" }]);
  await prisma.crawledSite.delete({ where: { id: other.id } });
});

test("invalid URLs, limits and search parameters return client errors", async () => {
  const url = "https://example.org/";
  const plain = await app.request("/crawl", { method: "POST", body: JSON.stringify({ url }) });
  expect(plain.status).toBe(415);
  for (const body of [
    null, { url: 1 }, { url: "httpxyz" }, { url: "ftp://example.org" },
    { url, limit: 1.5 }, { url, limit: 0 }, { url, limit: 10_001 },
  ]) {
    expect((await crawl(body)).status).toBe(400);
  }
  for (const query of ["q=+", "q=x&p=1.2", "q=x&p=1x", "q=x&p=0"]) {
    expect((await app.request("/search?" + query)).status).toBe(400);
  }
});

test("a failed start can be retried and a repeat crawl updates searchable titles", async () => {
  let title = "";
  let description = "First description";
  using site = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch() {
      return title
        ? new Response(`<title>${title}</title><meta name="description" content="${description}"><link rel="icon" href="/icon.png"><meta property="og:site_name" content="Test site">`, { headers: { "Content-Type": "text/html" } })
        : new Response(null, { status: 503 });
    },
  });
  const url = site.url.href;
  expect((await crawl({ url })).status).toBe(502);
  expect(await (await app.request("/done")).json()).toEqual({ data: [] });

  title = "First title";
  expect(await (await crawl({ url, limit: 10_000 })).json()).toMatchObject({ success: true, pagesCount: 1 });
  title = "Second title";
  description = "Updated description";
  expect((await crawl({ url })).status).toBe(200);
  expect(await (await app.request("/search?q=first")).json()).toEqual([]);
  expect(await (await app.request("/search?q=second")).json()).toMatchObject([{ url, title, description, favicon: url + "icon.png", siteName: "Test site" }]);
  expect(await (await app.request("/search?q=%25")).json()).toEqual([]);
  expect(await (await app.request("/done")).json()).toMatchObject({ data: [{ url }] });
});

test("page batches preserve existing records and roll back together on failure", async () => {
  const siteUrl = "https://batch.example/";
  const pages = Array.from({ length: 101 }, (_, i) => ({
    url: siteUrl + i,
    title: `Original page ${i}`,
    description: "Original description",
    favicon: null,
    siteName: null,
    count: 1,
  }));
  await saveCrawl(prisma, siteUrl, pages);
  expect(await prisma.crawledPage.count({ where: { siteUrl } })).toBe(101);
  const first = await prisma.crawledPage.findUniqueOrThrow({ where: { url: siteUrl + "0" } });
  const last = await prisma.crawledPage.findUniqueOrThrow({ where: { url: siteUrl + "100" } });
  const site = await prisma.crawledSite.findUniqueOrThrow({ where: { url: siteUrl } });
  const updated = pages.map((page) => ({ ...page, title: "Updated 'title'", description: null }));

  await prisma.$executeRaw`
    CREATE TRIGGER reject_batch_update BEFORE UPDATE ON "CrawledPage"
    WHEN NEW."url" = 'https://batch.example/100'
    BEGIN SELECT RAISE(ABORT, 'test batch failure'); END
  `;
  try {
    await expect(saveCrawl(prisma, siteUrl, updated)).rejects.toThrow();
    expect(await prisma.crawledSite.findUnique({ where: { url: siteUrl } })).toEqual(site);
    expect(await prisma.crawledPage.findUnique({ where: { url: first.url } })).toEqual(first);
  } finally {
    await prisma.$executeRaw`DROP TRIGGER reject_batch_update`;
  }

  await saveCrawl(prisma, siteUrl, updated);
  for (const page of [first, last]) {
    expect(await prisma.crawledPage.findUnique({ where: { url: page.url } })).toMatchObject({
      id: page.id, siteUrl, title: "Updated 'title'", description: null, createdAt: page.createdAt,
    });
  }
});

test("search paginates equal titles without repeats and reports the last page", async () => {
  using site = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(req) {
      const links = new URL(req.url).pathname === "/"
        ? Array.from({ length: 10 }, (_, i) => `<a href="/${i}">link</a>`).join("")
        : "";
      return new Response("<title>C++ guide</title>" + links, {
        headers: { "Content-Type": "text/html" },
      });
    },
  });
  expect((await crawl({ url: site.url.href })).status).toBe(200);
  const first = await app.request("/search?q=C%2B%2B");
  const last = await app.request("/search?q=C%2B%2B&p=2");
  expect(first.headers.get("X-Has-More")).toBe("true");
  expect(last.headers.get("X-Has-More")).toBe("false");
  const results = await first.json() as { url: string }[];
  expect(results).toHaveLength(10);
  expect(results[0]?.url).toBe(site.url.href);
  expect(await last.json()).toMatchObject([{ url: site.url.href + "9" }]);
});


test("streams crawl progress before the crawl completes", async () => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  using site = Bun.serve({
    hostname: "127.0.0.1", port: 0,
    async fetch(req) {
      if (new URL(req.url).pathname === "/slow") await gate;
      return new Response(new URL(req.url).pathname === "/" ? '<title>Root</title><a href="/slow">next</a>' : '<title>Slow</title>',
        { headers: { "Content-Type": "text/html" } });
    },
  });
  const response = await app.request("/crawl", {
    method: "POST", headers: { "Content-Type": "application/json", Accept: "application/x-ndjson" },
    body: JSON.stringify({ url: site.url.href, limit: 2 }),
  });
  expect(response.headers.get("content-type")).toContain("application/x-ndjson");
  const reader = response.body!.getReader();
  const decoder = new TextDecoder();
  let text = "";
  try {
    while (!text.includes('"pagesCount":1')) {
      const chunk = await reader.read();
      if (chunk.done) throw new Error("Stream ended before progress");
      text += decoder.decode(chunk.value, { stream: true });
    }
    expect(text).toContain('"type":"progress"');
    expect(text).not.toContain('"type":"complete"');
  } finally { release(); }
  while (true) {
    const chunk = await reader.read();
    if (chunk.done) break;
    text += decoder.decode(chunk.value, { stream: true });
  }
  const events = text.trim().split("\n").map((line) => JSON.parse(line));
  expect(events).toContainEqual({ type: "progress", pagesCount: 2 });
  expect(events.at(-1)).toMatchObject({ type: "complete", pagesCount: 2, success: true });
});

test("streams an error when no pages can be crawled", async () => {
  using site = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response(null, { status: 503 }) });
  const response = await app.request("/crawl", {
    method: "POST", headers: { "Content-Type": "application/json", Accept: "application/x-ndjson" },
    body: JSON.stringify({ url: site.url.href }),
  });
  const events = (await response.text()).trim().split("\n").map((line) => JSON.parse(line));
  expect(events.at(-1)).toMatchObject({ type: "error", error: "No HTML pages found. Check the URL and try again." });
});
