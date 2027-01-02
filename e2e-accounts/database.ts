import { readFileSync } from "node:fs";
import postgres from "postgres";

const url = process.env.TEST_DATABASE_URL ?? "";

// These tests empty the tables, so they only ever touch a test database here.
if (!/^postgres(ql)?:\/\/[^@/]*@?(localhost|127\.0\.0\.1)(:\d+)?\/\w*test\w*$/.test(url)) {
  throw new Error("TEST_DATABASE_URL must be a local database with 'test' in its name.");
}

export const sql = postgres(url, { max: 2, onnotice: () => {} });

export async function startEmpty() {
  await sql.unsafe(readFileSync("db/accounts.sql", "utf8"));
  await sql`delete from bhalo.accounts`;
  await sql`update bhalo.settings set max_accounts = 10, max_saves_day = 2000`;
}
