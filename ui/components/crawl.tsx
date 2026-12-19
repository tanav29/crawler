import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { useState } from "react";
import { crawlSite } from "../src/api";

export default function Crawl() {
  const [url, setUrl] = useState("");
  const [pagesCount, setPagesCount] = useState(0);
  const client = useQueryClient();
  const crawl = useMutation({
    mutationFn: (value: string) => crawlSite(value, setPagesCount),
    onSuccess: () => {
      setUrl("");
      void client.invalidateQueries({ queryKey: ["sites"] });
      void client.invalidateQueries({ queryKey: ["search"] });
      void client.invalidateQueries({ queryKey: ["site-pages"] });
    },
  });

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        setPagesCount(0);
        crawl.mutate(url.trim());
      }}>
      <label htmlFor="url" className="text-sm font-medium">Website URL</label>
      <div className="mt-2 flex gap-2 items-center rounded-lg border border-neutral-300 px-3 py-2 focus-within:border-neutral-600">
        <input
          id="url"
          type="url"
          required
          value={url}
          disabled={crawl.isPending}
          onChange={(event) => {
            setUrl(event.target.value);
            crawl.reset();
          }}
          placeholder="https://example.com"
          className="min-w-0 flex-1 outline-none text-sm"
        />
        <button
          type="submit"
          disabled={!url.trim() || crawl.isPending}
          className="flex items-center gap-2 rounded-md bg-neutral-900 px-3 py-1.5 text-sm font-medium text-white cursor-pointer disabled:opacity-50 disabled:cursor-default">
          {crawl.isPending && <Loader2 aria-hidden className="size-4 animate-spin" />}
          {crawl.isPending ? "Crawling" : "Crawl"}
        </button>
      </div>
      {crawl.isPending && (
        <div className="mt-3">
          <p id="crawl-progress-label" className="mb-1 text-sm text-neutral-600" role="status">
            Crawled {pagesCount} {pagesCount === 1 ? "page" : "pages"}?
          </p>
          <progress aria-labelledby="crawl-progress-label" className="h-2 w-full accent-neutral-900" />
        </div>
      )}
      {crawl.error && <p role="alert" className="mt-2 text-sm text-red-700">{crawl.error.message}</p>}
      {crawl.data && (
        <p role="status" className="mt-2 text-sm text-green-800">
          Indexed {crawl.data.pagesCount} {crawl.data.pagesCount === 1 ? "page" : "pages"} in {crawl.data.timeTaken}s.
        </p>
      )}
    </form>
  );
}
