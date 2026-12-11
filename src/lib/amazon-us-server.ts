// Amazon USA 週次レポート：CSVの取り込み・SKUのひも付け・集計（サーバー側専用）
// 数字は Turso にだけ入る（リポジトリは公開なので、ファイルに数字を置かない）
import { prisma } from "@/lib/db";
import { breakdownOf, loadProductWithCost } from "@/lib/product-server";
import {
  AMZ_US_SETTINGS_KEY,
  DEFAULT_AMZ_US_SETTINGS,
  buildAmzUsSummary,
  toWeekStart,
  type AmzUsCampaignRow,
  type AmzUsSettings,
  type AmzUsSkuInfo,
  type AmzUsSummary,
  type AmzUsWeekRow,
} from "@/lib/amazon-us";

// ---------- 設定 ----------
export async function getAmzUsSettings(): Promise<AmzUsSettings> {
  const row = await prisma.appSetting.findUnique({ where: { key: AMZ_US_SETTINGS_KEY } });
  if (!row) return { ...DEFAULT_AMZ_US_SETTINGS };
  try {
    return { ...DEFAULT_AMZ_US_SETTINGS, ...JSON.parse(row.value) };
  } catch {
    return { ...DEFAULT_AMZ_US_SETTINGS };
  }
}

export async function saveAmzUsSettings(patch: Partial<AmzUsSettings>): Promise<AmzUsSettings> {
  const cur = await getAmzUsSettings();
  const next: AmzUsSettings = { ...cur };
  for (const k of Object.keys(DEFAULT_AMZ_US_SETTINGS) as (keyof AmzUsSettings)[]) {
    const v = patch[k];
    if (typeof v === "number" && Number.isFinite(v) && v >= 0) next[k] = v;
  }
  const value = JSON.stringify(next);
  await prisma.appSetting.upsert({ where: { key: AMZ_US_SETTINGS_KEY }, update: { value }, create: { key: AMZ_US_SETTINGS_KEY, value } });
  return next;
}

// ---------- CSV ----------
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cur = "";
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') {
        if (text[i + 1] === '"') { cur += '"'; i++; } else q = false;
      } else cur += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(cur); cur = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cur); cur = "";
      if (row.some((x) => x !== "")) rows.push(row);
      row = [];
    } else cur += c;
  }
  row.push(cur);
  if (row.some((x) => x !== "")) rows.push(row);
  return rows;
}

export const SKU_COLUMNS = [
  "week_start", "sku", "asin", "title", "units_sold", "sales_usd", "fees_usd",
  "available", "inbound", "ad_spend_usd", "ad_sales_usd", "ad_clicks", "ad_orders",
] as const;
export const CAMPAIGN_COLUMNS = ["week_start", "campaign", "daily_budget_usd", "spend_usd", "sales_usd", "clicks", "orders"] as const;

type SkuField = Exclude<keyof AmzUsWeekRow, "weekStart" | "sku">;
const SKU_FIELD: Record<string, { field: SkuField; int: boolean; nullable: boolean }> = {
  units_sold: { field: "unitsSold", int: true, nullable: false },
  sales_usd: { field: "salesUsd", int: false, nullable: false },
  fees_usd: { field: "feesUsd", int: false, nullable: true },
  available: { field: "available", int: true, nullable: true },
  inbound: { field: "inbound", int: true, nullable: true },
  ad_spend_usd: { field: "adSpendUsd", int: false, nullable: false },
  ad_sales_usd: { field: "adSalesUsd", int: false, nullable: false },
  ad_clicks: { field: "adClicks", int: true, nullable: false },
  ad_orders: { field: "adOrders", int: true, nullable: false },
};
type CampField = Exclude<keyof AmzUsCampaignRow, "weekStart" | "campaign">;
const CAMP_FIELD: Record<string, { field: CampField; int: boolean; nullable: boolean }> = {
  daily_budget_usd: { field: "dailyBudgetUsd", int: false, nullable: true },
  spend_usd: { field: "spendUsd", int: false, nullable: false },
  sales_usd: { field: "salesUsd", int: false, nullable: false },
  clicks: { field: "clicks", int: true, nullable: false },
  orders: { field: "orders", int: true, nullable: false },
};

function num(v: string | undefined, int: boolean): number | null {
  const t = String(v ?? "").replace(/[$,\s]/g, "");
  if (t === "") return null;
  const n = Number(t);
  if (!Number.isFinite(n)) return null;
  return int ? Math.round(n) : Math.round(n * 100) / 100;
}

export interface ParsedImport {
  kind: "sku" | "campaign";
  weeks: string[];
  // 列があるものだけ入れる（ない列は今の値を残す）
  skuRows: { weekStart: string; sku: string; asin?: string; title?: string; values: Partial<Record<SkuField, number | null>> }[];
  campaignRows: { weekStart: string; campaign: string; values: Partial<Record<CampField, number | null>> }[];
}

// テンプレートCSV（UTF-8、1行目が見出し）を読む。SKU用かキャンペーン用かは見出しで決める
export function parseAmzUsCsv(buf: ArrayBuffer): ParsedImport {
  const text = new TextDecoder("utf-8").decode(new Uint8Array(buf)).replace(/^﻿/, "");
  const rows = parseCsv(text);
  if (rows.length < 2) throw new Error("CSVにデータがありません");
  const head = rows[0].map((h) => h.trim().toLowerCase());
  const col = (n: string) => head.indexOf(n);
  const isSku = col("sku") >= 0;
  const isCamp = col("campaign") >= 0;
  if (col("week_start") < 0 || isSku === isCamp) {
    throw new Error("Amazon USAの週次テンプレートのCSVではないようです。1行目に week_start と、sku か campaign のどちらか一方が必要です");
  }
  const out: ParsedImport = { kind: isSku ? "sku" : "campaign", weeks: [], skuRows: [], campaignRows: [] };
  const weeks = new Set<string>();
  const fields = isSku ? SKU_FIELD : CAMP_FIELD;
  const present = Object.keys(fields).filter((k) => col(k) >= 0);
  if (isSku && !present.includes("units_sold") && !present.includes("available")) {
    throw new Error("units_sold か available の列が必要です");
  }
  if (isCamp && !present.includes("spend_usd")) throw new Error("spend_usd の列が必要です");
  rows.slice(1).forEach((r, i) => {
    const w = toWeekStart(r[col("week_start")] || "");
    const key = (r[col(isSku ? "sku" : "campaign")] || "").trim();
    if (!key) return;
    if (!w) throw new Error(`${i + 2}行目：week_start の日付が読めません`);
    weeks.add(w);
    const values: Record<string, number | null> = {};
    for (const k of present) {
      const f = fields[k];
      const n = num(r[col(k)], f.int);
      values[f.field] = n == null && !f.nullable ? 0 : n;
    }
    if (isSku) {
      out.skuRows.push({
        weekStart: w,
        sku: key,
        asin: col("asin") >= 0 ? (r[col("asin")] || "").trim() || undefined : undefined,
        title: col("title") >= 0 ? (r[col("title")] || "").trim() || undefined : undefined,
        values,
      });
    } else out.campaignRows.push({ weekStart: w, campaign: key, values });
  });
  out.weeks = [...weeks].sort();
  if (!out.skuRows.length && !out.campaignRows.length) throw new Error("取り込める行がありません");
  return out;
}

const same = (a: unknown, b: unknown) => (a ?? null) === (b ?? null);

// 取り込み。値が変わる行だけ書く（Vercel では大きなトランザクションが失敗するため）
export async function importAmzUs(p: ParsedImport) {
  let written = 0;
  let unchanged = 0;
  let newSkus = 0;
  if (p.kind === "sku") {
    const existing = await prisma.amzUsWeek.findMany({ where: { weekStart: { in: p.weeks } } });
    const byKey = new Map(existing.map((e) => [`${e.weekStart}\u0001${e.sku}`, e]));
    const skus = await prisma.amzUsSku.findMany();
    const skuBy = new Map(skus.map((s) => [s.sku, s]));
    for (const r of p.skuRows) {
      const s = skuBy.get(r.sku);
      if (!s) {
        await prisma.amzUsSku.create({ data: { sku: r.sku, asin: r.asin ?? null, title: r.title ?? null } });
        skuBy.set(r.sku, { sku: r.sku } as (typeof skus)[number]);
        newSkus++;
      } else if ((r.asin && r.asin !== s.asin) || (r.title && r.title !== s.title)) {
        await prisma.amzUsSku.update({ where: { sku: r.sku }, data: { asin: r.asin ?? s.asin, title: r.title ?? s.title } });
      }
      const cur = byKey.get(`${r.weekStart}\u0001${r.sku}`);
      if (cur && Object.entries(r.values).every(([k, v]) => same(cur[k as SkuField], v))) { unchanged++; continue; }
      await prisma.amzUsWeek.upsert({
        where: { weekStart_sku: { weekStart: r.weekStart, sku: r.sku } },
        update: r.values as never,
        create: { weekStart: r.weekStart, sku: r.sku, ...r.values } as never,
      });
      written++;
    }
  } else {
    const existing = await prisma.amzUsCampaignWeek.findMany({ where: { weekStart: { in: p.weeks } } });
    const byKey = new Map(existing.map((e) => [`${e.weekStart}\u0001${e.campaign}`, e]));
    for (const r of p.campaignRows) {
      const cur = byKey.get(`${r.weekStart}\u0001${r.campaign}`);
      if (cur && Object.entries(r.values).every(([k, v]) => same(cur[k as CampField], v))) { unchanged++; continue; }
      await prisma.amzUsCampaignWeek.upsert({
        where: { weekStart_campaign: { weekStart: r.weekStart, campaign: r.campaign } },
        update: r.values as never,
        create: { weekStart: r.weekStart, campaign: r.campaign, ...r.values } as never,
      });
      written++;
    }
  }
  return { kind: p.kind, weeks: p.weeks, written, unchanged, newSkus };
}

// ---------- ひも付け ----------
export async function updateAmzUsSku(sku: string, data: { productId?: string | null; fbaFeeUsd?: number | null; active?: boolean }) {
  const patch: { productId?: string | null; fbaFeeUsd?: number | null; active?: boolean } = {};
  if (data.productId !== undefined) patch.productId = data.productId || null;
  if (data.fbaFeeUsd !== undefined) patch.fbaFeeUsd = data.fbaFeeUsd == null || !Number.isFinite(data.fbaFeeUsd) ? null : data.fbaFeeUsd;
  if (data.active !== undefined) patch.active = !!data.active;
  return prisma.amzUsSku.update({ where: { sku }, data: patch });
}

async function loadSkuInfos(): Promise<AmzUsSkuInfo[]> {
  const skus = await prisma.amzUsSku.findMany({ include: { product: { select: { id: true, name: true } } }, orderBy: { sku: "asc" } });
  const costBy = new Map<string, number>();
  for (const id of new Set(skus.map((s) => s.productId).filter((x): x is string => !!x))) {
    const p = await loadProductWithCost(id);
    if (p) costBy.set(id, Math.round(breakdownOf(p).total));
  }
  return skus.map((s) => ({
    sku: s.sku,
    asin: s.asin,
    title: s.title,
    productId: s.productId,
    productName: s.product?.name ?? null,
    costJpy: s.productId ? costBy.get(s.productId) ?? null : null,
    fbaFeeUsd: s.fbaFeeUsd,
    active: s.active,
  }));
}

// ---------- 集計 ----------
export async function getAmzUsSummary(weekCount = 12): Promise<AmzUsSummary & { skuInfos: AmzUsSkuInfo[] }> {
  const settings = await getAmzUsSettings();
  const weekRows = await prisma.amzUsWeek.findMany({ select: { weekStart: true }, distinct: ["weekStart"], orderBy: { weekStart: "desc" }, take: weekCount });
  const weeks = weekRows.map((w) => w.weekStart);
  const [rows, campaigns, skuInfos] = await Promise.all([
    prisma.amzUsWeek.findMany({ where: { weekStart: { in: weeks } } }),
    prisma.amzUsCampaignWeek.findMany({ where: { weekStart: { in: weeks } } }),
    loadSkuInfos(),
  ]);
  return { ...buildAmzUsSummary(rows, skuInfos, campaigns, settings, weekCount), skuInfos };
}

// 週次のまとめCSV（Driveに置いて、毎週のレポートが読む）
export function summaryToCsv(s: AmzUsSummary): string {
  const q = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const lines: string[] = [];
  lines.push(["section", "week_start", "key", "units", "sales_jpy", "fees_jpy", "ad_spend_jpy", "cost_jpy", "profit_jpy", "available", "inbound", "weeks_of_supply", "ad_spend_usd", "ad_sales_usd", "acos", "flags"].map(q).join(","));
  for (const t of s.trend) {
    lines.push(["trend", t.weekStart, "total", t.units, t.salesJpy, t.feesJpy, t.adSpendJpy, t.costJpy, t.profitJpy, "", "", "", t.adSpendUsd.toFixed(2), t.adSalesUsd.toFixed(2), "", t.costMissingUnits ? `原価未設定${t.costMissingUnits}個` : ""].map(q).join(","));
  }
  for (const l of s.skus) {
    lines.push(["sku", s.latestWeek, l.label, l.units, Math.round(l.salesUsd * s.settings.fxJpyPerUsd), "", "", "", l.profitJpy ?? "", l.available ?? "", l.inbound ?? "", l.weeksOfSupply ?? "", l.adSpendUsd, l.adSalesUsd, l.acos == null ? "" : l.acos.toFixed(2), l.flags.join(" ")].map(q).join(","));
  }
  for (const c of s.campaigns) {
    lines.push(["campaign", c.weekStart, c.campaign, c.orders, "", "", "", "", "", "", "", "", c.spendUsd, c.salesUsd, c.acos == null ? "" : c.acos.toFixed(2), ""].map(q).join(","));
  }
  for (const a of s.actions) lines.push(["action", s.latestWeek, a].map(q).join(","));
  return lines.join("\n");
}
