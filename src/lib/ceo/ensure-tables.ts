// 経営ボード（CeoDoc）のテーブルを、最初に使われたときに自動で作る。サーバー側専用
// CREATE ... IF NOT EXISTS だけなので、何度走っても既存のデータには触れない。
// scripts/ceo/add_ceo_tables.mjs と同じ SQL（手で先に作っておいてもよい）
import { prisma } from "@/lib/db";

export const CEO_TABLE_SQL = [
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

let ready: Promise<void> | null = null;

export function ensureCeoTables(): Promise<void> {
  if (!ready) {
    ready = (async () => {
      for (const sql of CEO_TABLE_SQL) await prisma.$executeRawUnsafe(sql);
    })().catch((e) => {
      ready = null;
      throw e;
    });
  }
  return ready;
}
