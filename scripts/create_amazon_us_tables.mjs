// Amazon USA の週次の数字（SKUごとの売上・在庫・広告、キャンペーンごとの広告）を入れるテーブルを作る。
// 何度実行しても安全（IF NOT EXISTS）。数字はこのDBにだけ入れ、リポジトリ（公開）には置かない。
// 実行: node --env-file=.env scripts/create_amazon_us_tables.mjs
import { createClient } from "@libsql/client";

const db = createClient({ url: process.env.TURSO_DATABASE_URL, authToken: process.env.TURSO_AUTH_TOKEN });

// 出品（SKU）と hub の商品のひも付け。fbaFeeUsd は手数料がCSVにない週の見積もりに使う
await db.execute(`CREATE TABLE IF NOT EXISTS "AmzUsSku" (
  "sku" TEXT NOT NULL PRIMARY KEY,
  "asin" TEXT,
  "title" TEXT,
  "productId" TEXT,
  "fbaFeeUsd" REAL,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AmzUsSku_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product" ("id") ON DELETE SET NULL ON UPDATE CASCADE
)`);

// 週（月曜はじまり、YYYY-MM-DD）× SKU
await db.execute(`CREATE TABLE IF NOT EXISTS "AmzUsWeek" (
  "weekStart" TEXT NOT NULL,
  "sku" TEXT NOT NULL,
  "unitsSold" INTEGER NOT NULL DEFAULT 0,
  "salesUsd" REAL NOT NULL DEFAULT 0,
  "feesUsd" REAL,
  "available" INTEGER,
  "inbound" INTEGER,
  "adSpendUsd" REAL NOT NULL DEFAULT 0,
  "adSalesUsd" REAL NOT NULL DEFAULT 0,
  "adClicks" INTEGER NOT NULL DEFAULT 0,
  "adOrders" INTEGER NOT NULL DEFAULT 0,
  "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("weekStart", "sku")
)`);

// 週 × 広告キャンペーン
await db.execute(`CREATE TABLE IF NOT EXISTS "AmzUsCampaignWeek" (
  "weekStart" TEXT NOT NULL,
  "campaign" TEXT NOT NULL,
  "dailyBudgetUsd" REAL,
  "spendUsd" REAL NOT NULL DEFAULT 0,
  "salesUsd" REAL NOT NULL DEFAULT 0,
  "clicks" INTEGER NOT NULL DEFAULT 0,
  "orders" INTEGER NOT NULL DEFAULT 0,
  "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("weekStart", "campaign")
)`);

for (const t of ["AmzUsSku", "AmzUsWeek", "AmzUsCampaignWeek"]) {
  const r = await db.execute(`SELECT COUNT(*) AS n FROM "${t}"`);
  console.log(`${t} ok, rows:`, r.rows[0].n);
}
