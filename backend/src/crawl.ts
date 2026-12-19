import { decodeHTML, decodeHTMLAttribute } from "entities";

export interface PageInfo {
  url: string;
  title: string;
  count: number;
}

export interface SearchIndex {
  [normalizedUrl: string]: PageInfo;
}

export const DEFAULT_CRAWL_LIMIT = 100;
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
  while (cursor < queue.length && remaining > 0) {
    const batch = queue.slice(cursor, cursor + Math.min(4, remaining));
    cursor += batch.length;
    const results = await Promise.all(batch.map(fetchPage));
    for (const [index, result] of results.entries()) {
      if (!result) continue;
      const key = normalizeURL(result.url);
      const count = counts.get(normalizeURL(batch[index]!.href))!;
      if (Object.hasOwn(pages, key)) {
        pages[key]!.count += count;
        continue;
      }
      pages[key] = { url: result.url, title: result.title, count };
      remaining--;
      for (const link of result.links) {
        const next = new URL(link);
        if (next.origin === base.origin) enqueue(next);
      }
    }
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
