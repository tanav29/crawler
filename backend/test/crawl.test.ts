import { expect, test } from "bun:test";
import { crawlPage, normalizeURL, getPageTitle, getURLsFromHTML, getPageMetadata } from "../src/crawl";

test("decode HTML references in titles and links before indexing", async () => {
  const html = '<title> Q &amp; A </title><a href="?a=1&amp;b=2">Query</a>';
  expect(await getPageTitle(html)).toBe("Q & A");
  expect(await getURLsFromHTML(html, "https://example.org/")).toEqual([
    "https://example.org/?a=1&b=2",
  ]);
});

test("normalizeURL strip protocol", () => {
  const input = "https://blog.tanav.dev/2025";
  const actual = normalizeURL(input);
  const expected = "blog.tanav.dev/2025";
  expect(actual).toEqual(expected);
});

test("normalizeURL strip trailing slash", () => {
  const input = "https://blog.tanav.dev/2025/";
  const actual = normalizeURL(input);
  const expected = "blog.tanav.dev/2025";
  expect(actual).toEqual(expected);
});

test("normalizeURL capitals", () => {
  const input = "https://BLOG.tanav.dev/2025";
  const actual = normalizeURL(input);
  const expected = "blog.tanav.dev/2025";
  expect(actual).toEqual(expected);
});

test("normalizeURL strip http", () => {
  const input = "http://blog.tanav.dev/2025";
  const actual = normalizeURL(input);
  const expected = "blog.tanav.dev/2025";
  expect(actual).toEqual(expected);
});

test("a wide page respects the limit and duplicate links count once per reference", async () => {
  const requests: string[] = [];
  using site = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(req) {
      const path = new URL(req.url).pathname;
      requests.push(path);
      const body = path === "/"
        ? '<a href="/one"></a><a href="/one#top"></a><a href="/two"></a><a href="/three"></a>'
        : "<title>One</title>";
      return new Response(body, { headers: { "Content-Type": "text/html" } });
    },
  });
  const url = site.url.href;
  const pages = await crawlPage(url, url, {}, 2);
  expect(requests).toEqual(["/", "/one"]);
  expect(Object.values(pages)).toHaveLength(2);
  expect(pages[normalizeURL(url + "one")]?.count).toBe(2);
});

test("resolve links after redirects without requesting other origins", async () => {
  let externalRequests = 0;
  using external = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch() {
      externalRequests++;
      return new Response("outside");
    },
  });
  using site = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(req) {
      const path = new URL(req.url).pathname;
      if (path === "/") return Response.redirect("/book/");
      if (path === "/leave") return Response.redirect(external.url.href);
      const html = path === "/book/"
        ? `<a href="next">Next</a><a href="/leave">Redirect</a><a href="${external.url}">Offsite</a>`
        : "<title>Chapter</title>";
      return new Response(html, { headers: { "Content-Type": "text/html" } });
    },
  });
  const url = site.url.href;
  const pages = await crawlPage(url, url, {});
  expect(Object.values(pages).map(page => page.url)).toEqual([url + "book/", url + "book/next"]);
  expect(externalRequests).toBe(0);
});

test("getURLsFromHTML absolute", async () => {
  const inputHTML = `
    <html>
        <body>
            <a href="https://blog.tanav.dev/2025">Blog Post</a>
            <a href="https://external.com/page">External</a>
        </body>
    </html>
  `;
  const inputURL = "https://blog.tanav.dev";
  const actual = await getURLsFromHTML(inputHTML, inputURL);
  const expected = ["https://blog.tanav.dev/2025", "https://external.com/page"];
  expect(actual).toEqual(expected);
});

test("getURLsFromHTML relative", async () => {
  const inputHTML = `
    <html>
        <body>
            <a href="/about">About</a>
            <a href="/contact/">Contact</a>
        </body>
    </html>
  `;
  const inputURL = "https://blog.tanav.dev";
  const actual = await getURLsFromHTML(inputHTML, inputURL);
  const expected = [
    "https://blog.tanav.dev/about",
    "https://blog.tanav.dev/contact/",
  ];
  expect(actual).toEqual(expected);
});

test("getURLsFromHTML both", async () => {
  const inputHTML = `
    <html>
        <body>
            <a href="https://blog.tanav.dev/2025">Blog Post</a>
            <a href="https://external.com/page">External</a>
            <a href="/about">About</a>
            <a href="/contact/">Contact</a>
        </body>
    </html>
  `;
  const inputURL = "https://blog.tanav.dev";
  const actual = await getURLsFromHTML(inputHTML, inputURL);
  const expected = [
    "https://blog.tanav.dev/2025",
    "https://external.com/page",
    "https://blog.tanav.dev/about",
    "https://blog.tanav.dev/contact/",
  ];
  expect(actual).toEqual(expected);
});

test("resolve document-relative links and ignore broken or non-web links", async () => {
  const inputHTML = `
    <html>
        <body>
            <a href="chapter#top">Chapter</a>
            <a href="../index.html">Index</a>
            <a href="http://[">Broken link</a>
            <a href="#top">Top</a>
            <a href="mailto:me@example.org">Email</a>
            <a href="ftp://example.org">FTP</a>
        </body>
    </html>
  `;
  const actual = await getURLsFromHTML(inputHTML, "https://blog.tanav.dev/book/");
  expect(actual).toEqual([
    "https://blog.tanav.dev/book/chapter",
    "https://blog.tanav.dev/index.html",
  ]);
});


test("extracts metadata with fallbacks and resolves icon URLs", () => {
  const html = `<base href="/assets/"><meta property="og:description" content="Fallback &amp; more"><meta name="description" content="A &amp; B"><meta property="og:site_name" content="Example"><link rel="shortcut icon" href="icon.png?x=1&amp;y=2">`;
  expect(getPageMetadata(html, "https://example.org/page")).toEqual({
    description: "A & B", favicon: "https://example.org/assets/icon.png?x=1&y=2", siteName: "Example",
  });
  expect(getPageMetadata('<meta property="og:description" content="Fallback">', "https://example.org/page")).toEqual({
    description: "Fallback", favicon: "https://example.org/favicon.ico", siteName: null,
  });
  expect(getPageMetadata('<link rel="icon" href="javascript:alert(1)">', "https://example.org/").favicon).toBeNull();
});


test("starts newly discovered pages without waiting for slow requests", async () => {
  let releaseSlow!: () => void;
  const slow = new Promise<void>((resolve) => { releaseSlow = resolve; });
  let signalNext!: () => void;
  const nextStarted = new Promise<void>((resolve) => { signalNext = resolve; });
  let active = 0;
  let peak = 0;
  using site = Bun.serve({
    hostname: "127.0.0.1", port: 0,
    async fetch(req) {
      const path = new URL(req.url).pathname;
      active++;
      peak = Math.max(peak, active);
      try {
        if (path === "/") return new Response(Array.from({ length: 10 }, (_, i) => `<a href="/${i}">link</a>`).join(""), { headers: { "Content-Type": "text/html" } });
        if (path === "/0") return new Response('<a href="/next">next</a>', { headers: { "Content-Type": "text/html" } });
        if (path === "/next") signalNext();
        else await slow;
        return new Response("<title>Page</title>", { headers: { "Content-Type": "text/html" } });
      } finally { active--; }
    },
  });
  const crawl = crawlPage(site.url.href, site.url.href, {}, 12);
  try {
    const started = await Promise.race([nextStarted.then(() => true), Bun.sleep(2000).then(() => false)]);
    expect(started).toBe(true);
  } finally { releaseSlow(); }
  expect(Object.keys(await crawl)).toHaveLength(12);
  expect(peak).toBeLessThanOrEqual(10);
});
