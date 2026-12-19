import { decodeHTML, decodeHTMLAttribute } from "entities";

export interface PageInfo {
  url: string;
  title: string;
  count: number;
  description: string | null;
  favicon: string | null;
  siteName: string | null;
}

export interface SearchIndex {
  [normalizedUrl: string]: PageInfo;
}

export const DEFAULT_CRAWL_LIMIT = 1000;
export const MAX_CRAWL_LIMIT = 1000;

export function validLimit(limit: unknown): limit is number {
  return typeof limit === "number" && Number.isInteger(limit) && limit > 0 && limit <= MAX_CRAWL_LIMIT;
}

export function normalizeURL(url: string): string {
  const urlObj = new URL(url);
  return urlObj.host + urlObj.pathname.replace(/\/$/, "") + urlObj.search;
}

export async function getPageTitle(htmlBody: string): Promise<string> {
  let title = "";
  new HTMLRewriter()
    .on("title", {
      text(text) {
        title += text.text;
      },
    })
    .transform(htmlBody);
  return decodeHTML(title).trim() || "Untitled";
}

export function getPageMetadata(html: string, pageURL: string): Pick<PageInfo, "description" | "favicon" | "siteName"> {
  let description: string | null = null;
  let ogDescription: string | null = null;
  let siteName: string | null = null;
  let icon: string | null = null;
  let base: string | null = null;
  new HTMLRewriter()
    .on("base[href]", { element(el) { base ??= decodeHTMLAttribute(el.getAttribute("href") ?? "").trim(); } })
    .on("meta", { element(el) {
      const name = (el.getAttribute("name") ?? el.getAttribute("property") ?? "").toLowerCase();
      const content = decodeHTMLAttribute(el.getAttribute("content") ?? "").trim();
      if (!content) return;
      if (name === "description") description ??= content;
      if (name === "og:description") ogDescription ??= content;
      if (name === "og:site_name") siteName ??= content;
    } })
    .on("link[rel][href]", { element(el) {
      const rel = (el.getAttribute("rel") ?? "").toLowerCase().split(/\s+/);
      if (rel.includes("icon")) icon ??= decodeHTMLAttribute(el.getAttribute("href") ?? "").trim();
    } })
    .transform(html);
  const baseURL = base ? webURL(base, pageURL)?.href ?? pageURL : pageURL;
  return {
    description: description ?? ogDescription,
    favicon: icon ? webURL(icon, baseURL)?.href ?? null : new URL("/favicon.ico", pageURL).href,
    siteName,
  };
}

export function webURL(input: string, base?: string): URL | null {
  const url = URL.parse(input, base);
  if (!url || !["http:", "https:"].includes(url.protocol) || url.username || url.password) {
    return null;
  }
  url.hash = "";
  return url;
}

export async function getURLsFromHTML(htmlBody: string, baseURL: string) {
  const urls: string[] = [];
  new HTMLRewriter()
    .on("a[href]", {
      element(el) {
        const href = decodeHTMLAttribute(el.getAttribute("href") ?? "").trim();
        if (!href || href.startsWith("#")) return;
        const url = webURL(href, baseURL);
        if (url) urls.push(url.href);
      },
    })
    .transform(htmlBody);
  return urls;
}

const MAX_HTML_BYTES = 5 * 1024 * 1024;

async function fetchPage(start: URL) {
  const signal = AbortSignal.timeout(15_000);
  let url = start;
  try {
    for (let redirects = 0; redirects <= 5; redirects++) {
      const response = await fetch(url, { signal, redirect: "manual" });
      const location = response.headers.get("location");
      if (location && [301, 302, 303, 307, 308].includes(response.status)) {
        await response.body?.cancel();
        const target = webURL(location, url.href);
        if (!target || target.origin !== start.origin) return;
        url = target;
        continue;
      }

      const type = response.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
      if (!response.ok || type !== "text/html" || !response.body) {
        await response.body?.cancel();
        return;
      }

      const decoder = new TextDecoder();
      let html = "";
      let bytes = 0;
      for await (const chunk of response.body) {
        bytes += chunk.byteLength;
        if (bytes > MAX_HTML_BYTES) return;
        html += decoder.decode(chunk, { stream: true });
      }
      html += decoder.decode();
      return {
        url: url.href,
        title: await getPageTitle(html),
        ...getPageMetadata(html, url.href),
        links: await getURLsFromHTML(html, url.href),
      };
    }
  } catch (error) {
    if (signal.aborted) return;
    console.warn("Could not fetch page", url.origin, error instanceof Error ? error.message : error);
  }
}

export async function crawlPage(
  baseURL: string,
  currentURL: string,
  pages: SearchIndex,
  limit = DEFAULT_CRAWL_LIMIT,
  onProgress?: (pagesCount: number) => void,
): Promise<SearchIndex> {
  const base = webURL(baseURL);
  const start = webURL(currentURL);
  if (!base || !start || start.origin !== base.origin || !validLimit(limit)) {
    throw new Error("Invalid crawl URL or page limit");
  }

  // Reserve slots before fetching so a wide frontier cannot exceed the limit.
  const queue: URL[] = [];
  const counts = new Map<string, number>();
  const maxAttempts = Math.max(10, limit * 3);
  function enqueue(url: URL) {
    const key = normalizeURL(url.href);
    if (Object.hasOwn(pages, key)) {
      pages[key]!.count++;
    } else if (counts.has(key)) {
      counts.set(key, counts.get(key)! + 1);
    } else if (queue.length < maxAttempts) {
      counts.set(key, 1);
      queue.push(url);
    }
  }

  enqueue(start);
  let remaining = limit - Object.keys(pages).length;
  let cursor = 0;
  const inFlight = new Set<Promise<void>>();
  const concurrency = 10;
  while ((cursor < queue.length && remaining > 0) || inFlight.size > 0) {
    // Each request reserves a page slot until it succeeds, fails, or redirects
    // to an already indexed page. Refill immediately as requests finish.
    while (cursor < queue.length && inFlight.size < concurrency && inFlight.size < remaining) {
      const target = queue[cursor++]!;
      const task = (async () => {
        const result = await fetchPage(target);
        if (!result) return;
        const key = normalizeURL(result.url);
        const count = counts.get(normalizeURL(target.href))!;
        if (Object.hasOwn(pages, key)) {
          pages[key]!.count += count;
          return;
        }
        pages[key] = { url: result.url, title: result.title, description: result.description, favicon: result.favicon, siteName: result.siteName, count };
        remaining--;
        onProgress?.(limit - remaining);
        for (const link of result.links) {
          const next = new URL(link);
          if (next.origin === base.origin) enqueue(next);
        }
      })();
      inFlight.add(task);
      void task.then(() => inFlight.delete(task), () => inFlight.delete(task));
    }
    if (inFlight.size) await Promise.race(inFlight);
  }
  return pages;
}

export function getTitleMapping(pages: SearchIndex): Record<string, string> {
  const mapping: Record<string, string> = Object.create(null);
  for (const page of Object.values(pages)) {
    mapping[page.title] = page.url;
  }
  return mapping;
}

export function searchPages(pages: SearchIndex, query: string): PageInfo[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) {
    return [];
  }

  return Object.values(pages)
    .filter((page) => page.title.toLowerCase().includes(normalized))
    .sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      return a.title.localeCompare(b.title);
    });
}
