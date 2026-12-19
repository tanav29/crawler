type Site = { id: string; url: string };
type Page = Site & { title: string; description: string | null; favicon: string | null; siteName: string | null };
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

export async function listSitePages(id: string, signal: AbortSignal) {
  const { data } = await request<{ data: Page[] }>(`/sites/${encodeURIComponent(id)}/pages`, { signal });
  return data.data;
}

export async function deleteSite(id: string) {
  await request(`/sites/${encodeURIComponent(id)}`, { method: "DELETE" });
}

export async function crawlSite(url: string, onProgress: (count: number) => void) {
  const response = await fetch("/api/crawl", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/x-ndjson" },
    body: JSON.stringify({ url }),
  });
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new Error(data?.error ?? "Could not start the crawl.");
  }
  if (!response.body) throw new Error("Could not read crawl progress.");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let result: CrawlResult | undefined;
  const handleLine = (line: string) => {
    if (!line.trim()) return;
    const event = JSON.parse(line);
    if (event.type === "progress") onProgress(event.pagesCount);
    if (event.type === "complete") result = event as CrawlResult;
    if (event.type === "error") throw new Error(event.error);
  };
  try {
    while (true) {
      const { value, done } = await reader.read();
      buffer += decoder.decode(value, { stream: !done });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) handleLine(line);
      if (done) break;
    }
    handleLine(buffer);
  } finally {
    reader.releaseLock();
  }
  if (!result) throw new Error("The crawl connection ended before completion.");
  return result;
}

export async function search(term: string, page: number, signal: AbortSignal) {
  const params = new URLSearchParams({ q: term, p: String(page) });
  const { data, headers } = await request<Page[]>("/search?" + params, { signal });
  return { pages: data, hasMore: headers.get("X-Has-More") === "true" };
}
