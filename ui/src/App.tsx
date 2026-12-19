import { useQuery } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { useState } from "react";
import Crawl from "../components/crawl";
import { listSites, search } from "./api";

export default function App() {
  const [term, setTerm] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const sites = useQuery({
    queryKey: ["sites"],
    queryFn: listSites,
    retry: false,
  });
  const results = useQuery({
    queryKey: ["search", query, page],
    queryFn: ({ signal }) => search(query, page, signal),
    enabled: !!query,
    retry: false,
  });

  return (
    <main className="mx-auto grid max-w-6xl gap-8 px-5 py-8 text-neutral-900 md:grid-cols-[minmax(18rem,2fr)_3fr] md:gap-12 md:py-12">
      <aside className="min-w-0">
        <h1 className="mb-6 text-2xl font-bold">Web Crawler</h1>
        <Crawl />
        <h2 className="mt-8 mb-2 text-sm font-semibold">Crawled sites</h2>
        {sites.isLoading && <p role="status">Loading sites…</p>}
        {sites.error && <p role="alert" className="text-sm text-red-700">{sites.error.message}</p>}
        {sites.data?.length === 0 && <p className="text-sm text-neutral-500">No sites indexed yet.</p>}
        <ul className="max-h-48 overflow-auto divide-y divide-neutral-200 md:max-h-[60vh]">
          {sites.data?.map((site) => (
            <li className="py-2 text-sm break-all text-neutral-600" key={site.id}>{site.url}</li>
          ))}
        </ul>
      </aside>
      <section className="min-w-0" aria-label="Title search">
        <form
          role="search"
          onSubmit={(event) => {
            event.preventDefault();
            const next = term.trim();
            if (next === query && page === 1) void results.refetch();
            setQuery(next);
            setPage(1);
          }}
          className="flex items-center gap-3 rounded-full border border-neutral-300 px-4 py-3 focus-within:border-neutral-600">
          <input
            type="search"
            aria-label="Search page titles"
            value={term}
            onChange={(event) => setTerm(event.target.value)}
            placeholder="Search page titles"
            className="min-w-0 flex-1 outline-none"
          />
          <button type="submit" aria-label="Search" disabled={!term.trim()} className="cursor-pointer disabled:opacity-50">
            <Search className="size-5" />
          </button>
        </form>
        <div className="mt-5 text-sm text-neutral-600" aria-live="polite">
          {!query && <p>Search the titles of pages from all crawled sites.</p>}
          {results.isLoading && <p>Searching…</p>}
          {results.error && <p role="alert" className="text-red-700">{results.error.message}</p>}
          {results.data?.pages.length === 0 && <p>No results for “{query}”.</p>}
        </div>
        <ul className="divide-y divide-neutral-200">
          {results.data?.pages.map((item) => (
            <li key={item.id}>
              <a href={item.url} target="_blank" rel="noopener noreferrer" className="block py-4 hover:underline">
                <h2 className="font-semibold wrap-anywhere">{item.title}</h2>
                <p className="truncate text-sm text-neutral-600">{item.url}</p>
              </a>
            </li>
          ))}
        </ul>
        {results.data && (page > 1 || results.data.hasMore) && (
          <nav className="mt-4 flex items-center justify-between text-sm" aria-label="Search pages">
            <button disabled={page === 1} onClick={() => setPage(page - 1)} className="cursor-pointer disabled:opacity-40">Previous</button>
            Page {page}
            <button disabled={!results.data.hasMore} onClick={() => setPage(page + 1)} className="cursor-pointer disabled:opacity-40">Next</button>
          </nav>
        )}
      </section>
    </main>
  );
}
