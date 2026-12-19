# Web Crawler

Crawl a site and search its page titles from a React app or the command line.
Bun fetches HTML and extracts titles, descriptions, favicons, site names, and links. The Hono API and the CLI share
a SQLite index through Prisma. The CLI also exports the most recent crawl as JSON.

## Run locally

Install [Bun](https://bun.sh/) and [Node.js](https://nodejs.org/) for the Vite
toolchain. The commands below were tested with Bun 1.4.2 and Node.js 24.
Run each terminal from the repository root. The backend and UI have separate
dependencies and lockfiles.

**Terminal 1 — API**

```sh
cd backend
bun install --frozen-lockfile
bun run db:setup
bun run start
```

`db:setup` generates the Prisma client and applies pending migrations to
`backend/dev.db`. No separate database server or environment file is needed.
Back up an existing database before applying migrations. If you still have
the original `Site` and `Page` tables, the older `20260106101227_new`
migration drops them.

**Terminal 2 — UI**

```sh
cd ui
bun install --frozen-lockfile
bun run dev
```

Open [localhost:5173](http://localhost:5173) or the URL Vite prints. Enter
`https://example.com/`, select **Crawl**, then search for `Example`. The UI
shows up to ten results per page. Searches cover all sites in the index.

For development, use `bun run dev` in `backend` to restart the API on changes.
After changing the Prisma schema, run `bun run db:migrate` to create a migration
and `bun run db:generate` to refresh the client.

## Command line

After the backend setup, run these commands in `backend`. The API and UI
can be stopped.

```sh
bun run crawl https://example.com/ --limit=10
bun run crawl https://example.com/ "Example Domain" --limit=10
bun run search "Example"
```

The optional query after the URL searches the newly crawled pages. A successful
CLI crawl updates SQLite and replaces two files in the working directory.

| File | Contents |
| --- | --- |
| `report.json` | Pages keyed by normalized URL, with `url`, `title`, metadata, and a discovery count |
| `titles.json` | One URL per title. The last page wins when titles repeat. |

`bun run search` reads only `report.json` and shows up to ten matches, ordered
by discovery count and then title. Web crawls leave both files alone.

## Crawl behavior

- Start with the final HTTP or HTTPS URL. Links and redirects must stay on the
  same origin, including scheme and port. For example, use the HTTPS URL if
  the HTTP site redirects to HTTPS.
- The limit counts distinct HTML pages. It defaults to 10,000 and accepts
  integers from 1 to 10,000. The crawler fetches up to ten pages at once,
  starting another as soon as a slot opens, and queues at most three times
  the limit, with a minimum budget of ten URLs.
- Each fetch allows 15 seconds and up to five redirects. The crawler skips
  non-HTML responses, HTTP errors, and HTML over 5 MiB. It reads the returned
  HTML without executing JavaScript.
- URL fragments are ignored. Query strings are retained. A trailing slash
  is ignored for deduplication but preserved when resolving relative links.
- The crawler writes up to 100 pages per SQLite statement and commits the full
  crawl in one transaction.
- Repeating a crawl refreshes metadata for pages it reaches. Older pages remain
  searchable; recrawl them to populate metadata added to the index. A crawl
  with no usable HTML leaves the index unchanged.
- Use this tool locally with trusted input and sites you have permission to
  crawl. The API has no authentication and can request addresses reachable
  from your machine. The crawler does not check `robots.txt` or enforce site
  rate limits.

## HTTP API

The API listens on `http://127.0.0.1:3000`. Vite forwards `/api/*` to the API
and strips the `/api` prefix. The following paths are for direct API calls.

| Request | Behavior |
| --- | --- |
| `POST /crawl` | Send JSON with a required `url` and optional `limit`. Waits for the crawl and returns `success`, `pagesCount`, and `timeTaken` in seconds. |
| `GET /search?q=example&p=1` | Matches a literal title substring, ignoring ASCII case. Returns an array including page metadata, ordered by title and URL. Pages start at 1. The `X-Has-More` header indicates another page. |
| `GET /done` | Returns `{ "data": [...] }` with successfully indexed starting URLs, most recently updated first. |

To receive live progress, send `Accept: application/x-ndjson` with `POST /crawl`.
The response streams newline-delimited JSON events: `progress` with `pagesCount`,
then `complete` with the crawl result, or `error` with a message. Without that
header, the endpoint retains its standard JSON response.

Example request body for `POST /crawl` with `Content-Type: application/json`

```json
{ "url": "https://example.com/", "limit": 10 }
```

Invalid input returns HTTP 400, a missing or incorrect JSON content type
returns 415, and a crawl with no usable HTML returns 502. The JSON `error`
field contains the message.

## Checks

From `backend` after setup, run the type checker and tests. The tests use
local HTTP fixtures and a temporary database.

```sh
bun run typecheck
bun test
```

From `ui`, run the linter and production build.

```sh
bun run lint
bun run build
```

The build writes static assets to `ui/dist`. See the [UI notes](ui/README.md)
for proxy configuration.

## License

This project is private and is not licensed for public use.
