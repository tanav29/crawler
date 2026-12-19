# Web Crawler UI

This React app uses Vite, Tailwind CSS and TanStack Query. Follow the
[project setup](../README.md#run-locally) to initialize the database and
start the API before using the app.

Run these commands in `ui`.

```sh
bun install --frozen-lockfile
bun run dev
```

The development server normally runs at [localhost:5173](http://localhost:5173).
Requests to `/api/crawl`, `/api/search` and `/api/done` go through the proxy in
[vite.config.ts](vite.config.ts). It removes the `/api` prefix and forwards
requests to `http://127.0.0.1:3000`. If you change the API port, update the
proxy target too.

- `bun run lint` checks React and TypeScript code.
- `bun run build` type-checks the app and writes static assets to `dist/`.
- `bun run preview` serves the built app locally.

A static file server needs its own equivalent proxy for `/api/*`. Keep the
crawler accessible only to trusted local users.
