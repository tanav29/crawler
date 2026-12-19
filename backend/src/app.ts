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
    const runCrawl = async (onProgress?: (pagesCount: number) => void) => {
      const pages = Object.values(await crawlPage(url.href, url.href, {}, limit, onProgress));
      if (!pages.length) throw new Error("No HTML pages found. Check the URL and try again.");
      await saveCrawl(prisma, url.href, pages);
      return {
        success: true,
        pagesCount: pages.length,
        timeTaken: ((performance.now() - start) / 1000).toFixed(2),
      };
    };

    if (c.req.header("accept")?.includes("application/x-ndjson")) {
      const encoder = new TextEncoder();
      let cancelled = false;
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          const send = (event: object) => {
            if (!cancelled) controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
          };
          send({ type: "progress", pagesCount: 0 });
          void runCrawl((pagesCount) => send({ type: "progress", pagesCount }))
            .then((result) => send({ type: "complete", ...result }))
            .catch((error: unknown) => {
              const message = error instanceof Error && error.message.startsWith("No HTML pages found")
                ? error.message : "Unable to access the crawl index";
              send({ type: "error", error: message });
            })
            .finally(() => { if (!cancelled) controller.close(); });
        },
        cancel() { cancelled = true; },
      });
      return new Response(stream, { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-cache" } });
    }

    try {
      return c.json(await runCrawl());
    } catch (error) {
      if (error instanceof Error && error.message.startsWith("No HTML pages found")) {
        return c.json({ error: error.message }, 502);
      }
      throw error;
    }
  });

  app.get("/done", async (c) => c.json({ data: await listSites(prisma) }));
  app.get("/sites/:id/pages", async (c) => {
    const site = await prisma.crawledSite.findUnique({
      where: { id: c.req.param("id") },
      include: { pages: { orderBy: [{ title: "asc" }, { url: "asc" }] } },
    });
    if (!site) return c.json({ error: "Site not found" }, 404);
    return c.json({ data: site.pages });
  });
  app.delete("/sites/:id", async (c) => {
    const result = await prisma.crawledSite.deleteMany({ where: { id: c.req.param("id") } });
    if (!result.count) return c.json({ error: "Site not found" }, 404);
    return c.json({ success: true });
  });
  return app;
}
