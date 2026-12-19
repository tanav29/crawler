import { Hono } from "hono";
import type { PrismaClient } from "../generated/prisma/client";
import { listSites, saveCrawl, searchTitles } from "../lib/db";
import { crawlPage, DEFAULT_CRAWL_LIMIT, MAX_CRAWL_LIMIT, validLimit, webURL } from "./crawl";

const PAGE_SIZE = 10;

export function createApp(prisma: PrismaClient) {
  const app = new Hono();

  app.onError((error, c) => {
    console.error(c.req.method, c.req.path, error);
    return c.json({ error: "Unable to access the crawl index" }, 500);
  });

  app.get("/search", async (c) => {
    const query = c.req.query("q")?.trim();
    const page = c.req.query("p") ?? "1";
    if (!query) return c.json({ error: "A search term is required" }, 400);
    if (!/^[1-9]\d*$/.test(page) || Number(page) * PAGE_SIZE > 2_147_483_647) {
      return c.json({ error: "Invalid page number" }, 400);
    }
    const rows = await searchTitles(prisma, query, (Number(page) - 1) * PAGE_SIZE, PAGE_SIZE + 1);
    c.header("X-Has-More", String(rows.length > PAGE_SIZE));
    return c.json(rows.slice(0, PAGE_SIZE));
  });

  app.post("/crawl", async (c) => {
    if (c.req.header("content-type")?.split(";")[0]?.trim().toLowerCase() !== "application/json") {
      return c.json({ error: "Send an application/json request" }, 415);
    }
    const body: unknown = await c.req.json().catch(() => null);
    if (!body || typeof body !== "object" || !("url" in body) || typeof body.url !== "string") {
      return c.json({ error: "A JSON object with a URL is required" }, 400);
    }
    const url = webURL(body.url);
    if (!url) return c.json({ error: "Enter an HTTP or HTTPS URL without credentials" }, 400);
    const limit = "limit" in body ? body.limit : DEFAULT_CRAWL_LIMIT;
    if (!validLimit(limit)) {
      return c.json({ error: `Limit must be an integer from 1 to ${MAX_CRAWL_LIMIT}` }, 400);
    }

    const start = performance.now();
    const pages = Object.values(await crawlPage(url.href, url.href, {}, limit));
    if (!pages.length) {
      return c.json({ error: "No HTML pages found. Check the URL and try again." }, 502);
    }
    await saveCrawl(prisma, url.href, pages);
    return c.json({
      success: true,
      pagesCount: pages.length,
      timeTaken: ((performance.now() - start) / 1000).toFixed(2),
    });
  });

  app.get("/done", async (c) => c.json({ data: await listSites(prisma) }));
  return app;
}
