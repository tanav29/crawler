type Site = { id: string; url: string };
type Page = Site & { title: string };
type CrawlResult = { pagesCount: number; timeTaken: string };

async function request<T>(path: string, options?: RequestInit) {
  const response = await fetch("/api" + path, options);
  const data = await response.json().catch(() => null);
  if (!response.ok || data === null) {
    throw new Error(data?.error ?? "Could not reach the crawler. Check that the API is running.");
  }
  return { data: data as T, headers: response.headers };
}

export async function listSites() {
  const { data } = await request<{ data: Site[] }>("/done");
  return data.data;
}

export async function crawlSite(url: string) {
  const { data } = await request<CrawlResult>("/crawl", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url }),
  });
  return data;
}

export async function search(term: string, page: number, signal: AbortSignal) {
  const params = new URLSearchParams({ q: term, p: String(page) });
  const { data, headers } = await request<Page[]>("/search?" + params, { signal });
  return { pages: data, hasMore: headers.get("X-Has-More") === "true" };
}
