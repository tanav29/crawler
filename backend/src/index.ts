import { createClient } from "../lib/prisma";
import { createApp } from "./app";

const app = createApp(createClient());

export default {
  hostname: "127.0.0.1",
  port: Number(process.env.PORT ?? 3000),
  idleTimeout: 0,
  fetch: app.fetch,
};
