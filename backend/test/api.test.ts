import { afterAll, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { rm } from "node:fs/promises";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { createClient } from "../lib/prisma";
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

test("invalid URLs, limits and search parameters return client errors", async () => {
  const url = "https://example.org/";
  const plain = await app.request("/crawl", { method: "POST", body: JSON.stringify({ url }) });
  expect(plain.status).toBe(415);
  for (const body of [
    null, { url: 1 }, { url: "httpxyz" }, { url: "ftp://example.org" },
    { url, limit: 1.5 }, { url, limit: 0 }, { url, limit: 1001 },
  ]) {
    expect((await crawl(body)).status).toBe(400);
  }
  for (const query of ["q=+", "q=x&p=1.2", "q=x&p=1x", "q=x&p=0"]) {
    expect((await app.request("/search?" + query)).status).toBe(400);
  }
});

test("a failed start can be retried and a repeat crawl updates searchable titles", async () => {
  let title = "";
  using site = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch() {
      return title
        ? new Response(`<title>${title}</title>`, { headers: { "Content-Type": "text/html" } })
        : new Response(null, { status: 503 });
    },
  });
  const url = site.url.href;
  expect((await crawl({ url })).status).toBe(502);
  expect(await (await app.request("/done")).json()).toEqual({ data: [] });

  title = "First title";
  expect(await (await crawl({ url })).json()).toMatchObject({ success: true, pagesCount: 1 });
  title = "Second title";
  expect((await crawl({ url })).status).toBe(200);
  expect(await (await app.request("/search?q=first")).json()).toEqual([]);
  expect(await (await app.request("/search?q=second")).json()).toMatchObject([{ url, title }]);
  expect(await (await app.request("/search?q=%25")).json()).toEqual([]);
  expect(await (await app.request("/done")).json()).toMatchObject({ data: [{ url }] });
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
