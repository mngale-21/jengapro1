import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { databaseUrl } from "./env.ts";

export const db = new PrismaClient({
  adapter: new PrismaPg({ connectionString: databaseUrl(), max: 8 }),
  transactionOptions: { maxWait: 10000, timeout: 15000 },
});
