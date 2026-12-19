import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { useState } from "react";
import Crawl from "../components/crawl";
import { deleteSite, listSitePages, listSites, search } from "./api";

export default function App() {
  const [term, setTerm] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [selectedSite, setSelectedSite] = useState<string | null>(null);
  const client = useQueryClient();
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
  const sitePages = useQuery({
    queryKey: ["site-pages", selectedSite],
    queryFn: ({ signal }) => listSitePages(selectedSite!, signal),
    enabled: !!selectedSite,
    retry: false,
  });
  const removeSite = useMutation({
    mutationFn: deleteSite,
    onSuccess: (_, id) => {
      if (selectedSite === id) setSelectedSite(null);
      client.removeQueries({ queryKey: ["site-pages", id] });
      void client.invalidateQueries({ queryKey: ["sites"] });
      void client.invalidateQueries({ queryKey: ["search"] });
    },
  });

  return (
    <main className="mx-auto h-screen overflow-hidden grid max-w-6xl gap-8 text-neutral-900 md:grid-cols-[minmax(18rem,2fr)_3fr]">
      <aside className="min-w-0 px-5 py-8">
        <h1 className="mb-6 text-2xl font-bold">Web Crawler</h1>
        <Crawl />
        <h2 className="mt-8 mb-2 text-sm font-semibold">Crawled sites</h2>
        {sites.isLoading && <p role="status">Loading sites…</p>}
        {sites.error && (
          <p role="alert" className="text-sm text-red-700">
            {sites.error.message}
          </p>
        )}
        {sites.data?.length === 0 && (
          <p className="text-sm text-neutral-500">No sites indexed yet.</p>
        )}
        <ul className="max-h-48 overflow-auto divide-y divide-neutral-200 md:max-h-[60vh]">
          {sites.data?.map((site) => (
            <li
              className="py-2 text-sm break-all text-neutral-600"
              key={site.id}
            >
              <p>{site.url}</p>
              <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
                <button type="button" aria-expanded={selectedSite === site.id}
                  onClick={() => setSelectedSite(selectedSite === site.id ? null : site.id)}
                  className="cursor-pointer font-medium text-blue-700 hover:underline">
                  {selectedSite === site.id ? "Hide pages" : "View pages"}
                </button>
                <button type="button" disabled={removeSite.isPending}
                  onClick={() => {
                    if (window.confirm(`Delete ${site.url} and all its indexed pages?`)) removeSite.mutate(site.id);
                  }}
                  className="cursor-pointer text-red-700 hover:underline disabled:opacity-50">
                  {removeSite.isPending && removeSite.variables === site.id ? "Deleting…" : "Delete site"}
                </button>
              </div>
              {selectedSite === site.id && (
                <div className="mt-2 border-l-2 border-neutral-200 pl-3">
                  {sitePages.isLoading && <p role="status">Loading pages…</p>}
                  {sitePages.error && <p role="alert" className="text-red-700">{sitePages.error.message}</p>}
                  {sitePages.data && <p className="mb-1 text-neutral-600">{sitePages.data.length} {sitePages.data.length === 1 ? "page" : "pages"}</p>}
                  {sitePages.data?.length === 0 && <p>No pages indexed for this site.</p>}
                  <ul className="space-y-2">
                    {sitePages.data?.map((item) => (
                      <li key={item.id}>
                        <a href={item.url} target="_blank" rel="noopener noreferrer" className="text-blue-700 hover:underline">
                          {item.title || item.url}
                        </a>
                        {item.title && <p className="text-xs text-neutral-600">{item.url}</p>}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </li>
          ))}
        </ul>
        {removeSite.error && <p role="alert" className="mt-2 text-sm text-red-700">{removeSite.error.message}</p>}
      </aside>
      <section className="min-w-0 py-3 h-full overflow-y-scroll" aria-label="Title search">
        <form
          role="search"
          onSubmit={(event) => {
            event.preventDefault();
            const next = term.trim();
            if (next === query && page === 1) void results.refetch();
            setQuery(next);
            setPage(1);
          }}
          className="flex items-center gap-3 rounded-full border border-neutral-300 px-4 py-2 focus-within:shadow"
        >
          <button
            type="submit"
            aria-label="Search"
            disabled={!term.trim()}
            className="cursor-pointer disabled:opacity-50"
          >
            <Search className="size-5" />
          </button>
          <input
            type="search"
            aria-label="Search page titles"
            value={term}
            onChange={(event) => setTerm(event.target.value)}
            placeholder="Search page titles"
            className="min-w-0 flex-1 outline-none"
          />
        </form>
        <div className="text-sm text-neutral-600 pt-2" aria-live="polite">
          {!query && <p>Search the titles of pages from all crawled sites.</p>}
          {results.isLoading && <p>Searching…</p>}
          {results.error && (
            <p role="alert" className="text-red-700">
              {results.error.message}
            </p>
          )}
          {results.data?.pages.length === 0 && <p>No results for “{query}”.</p>}
        </div>
        <ul>
          {results.data?.pages.map((item) => (
            <li key={item.id}>
              <a
                href={item.url}
                target="_blank"
                rel="noopener noreferrer"
                className="block py-2 group"
              >
                <div className="mb-0.5 flex min-w-0 items-center gap-3 text-sm text-neutral-600">
                  {item.favicon && (
                    <img
                      src={item.favicon}
                      alt=""
                      className="size-6 shrink-0 rounded-full border border-neutral-400"
                      onError={(event) => {
                        event.currentTarget.hidden = true;
                      }}
                    />
                  )}
                  <div className="min-w-0">
                    {item.siteName && <p className="truncate text-sm text-neutral-800 -mb-0.5">{item.siteName}</p>}
                    <p className="truncate text-xs">{item.url}</p>
                  </div>
                </div>
                    <h2 className="text-lg font-medium text-blue-700 wrap-anywhere group-hover:underline">
                      {item.title}
                    </h2>
                {item.description && (
                  <p className="text-sm text-neutral-600">
                    {item.description}
                  </p>
                )}
              </a>
            </li>
          ))}
        </ul>
        {results.data && (page > 1 || results.data.hasMore) && (
          <nav
            className="mt-2 flex items-center justify-between text-sm"
            aria-label="Search pages"
          >
            <button
              disabled={page === 1}
              onClick={() => setPage(page - 1)}
              className="cursor-pointer disabled:opacity-40 disabled:cursor-none hover:underline"
            >
              Previous
            </button>
            Page {page}
            <button
              disabled={!results.data.hasMore}
              onClick={() => setPage(page + 1)}
              className="cursor-pointer disabled:opacity-40 disabled:cursor-none hover:underline"
            >
              Next
            </button>
          </nav>
        )}
      </section>
    </main>
  );
}
