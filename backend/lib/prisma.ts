import { PrismaLibSql } from "@prisma/adapter-libsql";
import { PrismaClient } from "../generated/prisma/client";

export function createClient(url = process.env.DATABASE_URL ?? "file:./dev.db") {
  return new PrismaClient({ adapter: new PrismaLibSql({ url }) });
}
