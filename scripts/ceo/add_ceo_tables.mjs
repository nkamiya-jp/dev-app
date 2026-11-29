// 経営ボード（CeoDoc）のテーブルを作る。既にあれば何もしない
// 実行: node --env-file=.env scripts/ceo/add_ceo_tables.mjs
import { createClient } from "@libsql/client";

const db = createClient({ url: process.env.TURSO_DATABASE_URL, authToken: process.env.TURSO_AUTH_TOKEN });

const SQL = [
  `CREATE TABLE IF NOT EXISTS "CeoDoc" (
  "collection" TEXT NOT NULL,
  "docId" TEXT NOT NULL,
  "data" TEXT NOT NULL DEFAULT '{}',
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("collection", "docId")
)`,
  `CREATE INDEX IF NOT EXISTS "CeoDoc_collection_idx" ON "CeoDoc"("collection")`,
];

for (const s of SQL) await db.execute(s);
const r = await db.execute(`SELECT collection, COUNT(*) AS n FROM "CeoDoc" GROUP BY collection`);
console.log("CeoDoc ready", r.rows);
