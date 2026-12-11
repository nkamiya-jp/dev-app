// Amazon USA 週次レポートの型と計算（画面・サーバー共通。DBには触らない）
// 利益 = 売上 − Amazon手数料 − 広告費 − 原価（hubの商品の合計原価 ＋ 1個あたりのUS送料）

export interface AmzUsSettings {
  fxJpyPerUsd: number;      // 円換算のレート
  shipJpyPerUnit: number;   // 日本→FBA倉庫の送料・関税を1個あたりにならした額（円）
  referralRate: number;     // 手数料がCSVにない週の見積もり：紹介料の率
  lowWeeks: number;         // 在庫が何週分を切ったら「要補充」か（日本から届くまでの日数を見込む）
  highWeeks: number;        // 何週分を超えたら「過剰」か
}

export const DEFAULT_AMZ_US_SETTINGS: AmzUsSettings = {
  fxJpyPerUsd: 150,
  shipJpyPerUnit: 0,
  referralRate: 0.15,
  lowWeeks: 8,
  highWeeks: 26,
};

export const AMZ_US_SETTINGS_KEY = "amazon_us_settings";

export type AmzUsFlag = "要補充" | "在庫切れ" | "過剰" | "広告赤字" | "原価未設定";

export interface AmzUsWeekRow {
  weekStart: string;
  sku: string;
  unitsSold: number;
  salesUsd: number;
  feesUsd: number | null;
  available: number | null;
  inbound: number | null;
  adSpendUsd: number;
  adSalesUsd: number;
  adClicks: number;
  adOrders: number;
}

export interface AmzUsSkuInfo {
  sku: string;
  asin: string | null;
  title: string | null;
  productId: string | null;
  productName: string | null;
  costJpy: number | null;   // hub の合計原価（1個あたり）。商品にひも付いていなければ null
  fbaFeeUsd: number | null;
  active: boolean;
}

export interface AmzUsCampaignRow {
  weekStart: string;
  campaign: string;
  dailyBudgetUsd: number | null;
  spendUsd: number;
  salesUsd: number;
  clicks: number;
  orders: number;
}

export interface AmzUsTrendPoint {
  weekStart: string;
  units: number;
  salesJpy: number;
  feesJpy: number;
  adSpendJpy: number;
  costJpy: number;
  profitJpy: number;
  adSpendUsd: number;
  adSalesUsd: number;
  costMissingUnits: number; // 原価が分からず利益に入っていない個数
}

export interface AmzUsSkuLine {
  sku: string;
  label: string;            // hub の商品名、なければ出品名
  productName: string | null;
  units: number;
  units4wAvg: number;
  salesUsd: number;
  available: number | null;
  inbound: number | null;
  weeksOfSupply: number | null;
  profitJpy: number | null;
  profitPerUnitJpy: number | null;
  adSpendUsd: number;
  adSalesUsd: number;
  acos: number | null;      // 広告費 ÷ 広告売上
  adProfitJpy: number | null; // 広告経由の注文の粗利 − 広告費
  flags: AmzUsFlag[];
}

export interface AmzUsCampaignLine extends AmzUsCampaignRow {
  acos: number | null;
  roas: number | null;
}

export interface AmzUsSummary {
  settings: AmzUsSettings;
  weeks: string[];          // 古い順
  latestWeek: string | null;
  trend: AmzUsTrendPoint[];
  skus: AmzUsSkuLine[];
  campaigns: AmzUsCampaignLine[];
  actions: string[];        // 今週やること
  unmapped: { sku: string; title: string | null }[];
}

const round = (n: number) => Math.round(n);

// 1行の手数料（USD）。CSVになければ 紹介料率 × 売上 ＋ FBA手数料 × 個数 で見積もる
export function feesOf(row: AmzUsWeekRow, info: AmzUsSkuInfo | undefined, s: AmzUsSettings): number {
  if (row.feesUsd != null) return row.feesUsd;
  return row.salesUsd * s.referralRate + row.unitsSold * (info?.fbaFeeUsd ?? 0);
}

// 1個あたりの原価（円）。ひも付いていなければ null
export function unitCostJpy(info: AmzUsSkuInfo | undefined, s: AmzUsSettings): number | null {
  if (!info || info.costJpy == null) return null;
  return info.costJpy + s.shipJpyPerUnit;
}

export function buildAmzUsSummary(
  rows: AmzUsWeekRow[],
  skuInfos: AmzUsSkuInfo[],
  campaignRows: AmzUsCampaignRow[],
  s: AmzUsSettings,
  weekCount = 12,
): AmzUsSummary {
  const fx = s.fxJpyPerUsd;
  const infoBy = new Map(skuInfos.map((i) => [i.sku, i]));
  const allWeeks = [...new Set(rows.map((r) => r.weekStart))].sort();
  const weeks = allWeeks.slice(-weekCount);
  const latestWeek = weeks.at(-1) ?? null;

  // 週ごとの推移
  const trend: AmzUsTrendPoint[] = weeks.map((w) => {
    const p: AmzUsTrendPoint = {
      weekStart: w, units: 0, salesJpy: 0, feesJpy: 0, adSpendJpy: 0, costJpy: 0, profitJpy: 0,
      adSpendUsd: 0, adSalesUsd: 0, costMissingUnits: 0,
    };
    for (const r of rows) {
      if (r.weekStart !== w) continue;
      const info = infoBy.get(r.sku);
      const uc = unitCostJpy(info, s);
      p.units += r.unitsSold;
      p.salesJpy += r.salesUsd * fx;
      p.feesJpy += feesOf(r, info, s) * fx;
      p.adSpendJpy += r.adSpendUsd * fx;
      p.adSpendUsd += r.adSpendUsd;
      p.adSalesUsd += r.adSalesUsd;
      if (uc == null) p.costMissingUnits += r.unitsSold;
      else p.costJpy += uc * r.unitsSold;
    }
    p.profitJpy = p.salesJpy - p.feesJpy - p.adSpendJpy - p.costJpy;
    for (const k of ["salesJpy", "feesJpy", "adSpendJpy", "costJpy", "profitJpy"] as const) p[k] = round(p[k]);
    p.adSpendUsd = Math.round(p.adSpendUsd * 100) / 100;
    p.adSalesUsd = Math.round(p.adSalesUsd * 100) / 100;
    return p;
  });

  // 直近週のSKUごと
  const last4 = weeks.slice(-4);
  const skuLines: AmzUsSkuLine[] = [];
  if (latestWeek) {
    const skusInPlay = new Set(rows.filter((r) => last4.includes(r.weekStart)).map((r) => r.sku));
    for (const sku of skusInPlay) {
      const info = infoBy.get(sku);
      if (info && !info.active) continue;
      const cur = rows.find((r) => r.weekStart === latestWeek && r.sku === sku);
      const recent = rows.filter((r) => r.sku === sku && last4.includes(r.weekStart));
      const units4wAvg = recent.reduce((a, r) => a + r.unitsSold, 0) / Math.max(1, last4.length);
      const units = cur?.unitsSold ?? 0;
      const salesUsd = cur?.salesUsd ?? 0;
      const available = cur?.available ?? null;
      const inbound = cur?.inbound ?? null;
      const stock = (available ?? 0) + (inbound ?? 0);
      const weeksOfSupply = units4wAvg > 0 ? stock / units4wAvg : null;
      const uc = unitCostJpy(info, s);
      const fees = cur ? feesOf(cur, info, s) : 0;
      const adSpendUsd = cur?.adSpendUsd ?? 0;
      const adSalesUsd = cur?.adSalesUsd ?? 0;
      const profitJpy = uc == null ? null : round((salesUsd - fees - adSpendUsd) * fx - uc * units);
      // 1個あたりの粗利（広告費の前）。今週売れていなければ直近4週の平均単価で見る
      const recentUnits = recent.reduce((a, r) => a + r.unitsSold, 0);
      const recentSales = recent.reduce((a, r) => a + r.salesUsd, 0);
      const recentFees = recent.reduce((a, r) => a + feesOf(r, info, s), 0);
      const grossPerUnitJpy = uc == null || recentUnits === 0 ? null : ((recentSales - recentFees) / recentUnits) * fx - uc;
      const adProfitJpy = grossPerUnitJpy == null ? null : round((cur?.adOrders ?? 0) * grossPerUnitJpy - adSpendUsd * fx);
      const flags: AmzUsFlag[] = [];
      if (available != null && available <= 0 && units4wAvg > 0) flags.push("在庫切れ");
      else if (weeksOfSupply != null && weeksOfSupply < s.lowWeeks) flags.push("要補充");
      if (weeksOfSupply != null ? weeksOfSupply > s.highWeeks : (available ?? 0) > 0 && units4wAvg === 0) flags.push("過剰");
      if (adProfitJpy != null && adSpendUsd > 0 && adProfitJpy < 0) flags.push("広告赤字");
      if (uc == null) flags.push("原価未設定");
      skuLines.push({
        sku,
        label: info?.productName || info?.title || sku,
        productName: info?.productName ?? null,
        units,
        units4wAvg: Math.round(units4wAvg * 10) / 10,
        salesUsd: Math.round(salesUsd * 100) / 100,
        available,
        inbound,
        weeksOfSupply: weeksOfSupply == null ? null : Math.round(weeksOfSupply * 10) / 10,
        profitJpy,
        profitPerUnitJpy: profitJpy == null || units === 0 ? null : round(profitJpy / units),
        adSpendUsd: Math.round(adSpendUsd * 100) / 100,
        adSalesUsd: Math.round(adSalesUsd * 100) / 100,
        acos: adSalesUsd > 0 ? adSpendUsd / adSalesUsd : null,
        adProfitJpy,
        flags,
      });
    }
  }
  skuLines.sort((a, b) => b.units4wAvg - a.units4wAvg || a.label.localeCompare(b.label, "ja"));

  const campaigns: AmzUsCampaignLine[] = campaignRows
    .filter((c) => c.weekStart === latestWeek)
    .map((c) => ({
      ...c,
      acos: c.salesUsd > 0 ? c.spendUsd / c.salesUsd : null,
      roas: c.spendUsd > 0 ? c.salesUsd / c.spendUsd : null,
    }))
    .sort((a, b) => b.spendUsd - a.spendUsd);

  // 今週やること（多くても数行。補充 → 広告 → 過剰 → ひも付け の順）
  const actions: string[] = [];
  const out = skuLines.filter((l) => l.flags.includes("在庫切れ"));
  const low = skuLines.filter((l) => l.flags.includes("要補充"));
  if (out.length) actions.push(`在庫切れ：${out.map((l) => l.label).join("、")}（直近4週で売れている）`);
  if (low.length) actions.push(`補充を送る：${low.map((l) => `${l.label}（残り${l.weeksOfSupply}週分）`).join("、")}`);
  const adLoss = skuLines.filter((l) => l.flags.includes("広告赤字"));
  if (adLoss.length) actions.push(`広告を絞る：${adLoss.map((l) => l.label).join("、")}（広告の注文の粗利より広告費が多い）`);
  const badCampaigns = campaigns.filter((c) => c.spendUsd >= 5 && (c.roas ?? 0) < 1);
  if (badCampaigns.length) actions.push(`キャンペーンを見直す：${badCampaigns.map((c) => `${c.campaign}（ROAS ${(c.roas ?? 0).toFixed(1)}）`).join("、")}`);
  const outOfStockAds = skuLines.filter((l) => (l.flags.includes("在庫切れ") || l.flags.includes("要補充")) && l.adSpendUsd > 0);
  if (outOfStockAds.length) actions.push(`在庫が少ないのに広告が出ている：${outOfStockAds.map((l) => l.label).join("、")}`);
  const excess = skuLines.filter((l) => l.flags.includes("過剰"));
  if (excess.length) actions.push(`今は送らない（在庫が多い）：${excess.map((l) => l.label).join("、")}`);

  const unmapped = skuInfos
    .filter((i) => i.active && i.costJpy == null && rows.some((r) => r.sku === i.sku && last4.includes(r.weekStart)))
    .map((i) => ({ sku: i.sku, title: i.title }));
  if (unmapped.length) actions.push(`hubの商品にひも付ける（原価が入らず利益が出せない）：${unmapped.length}件`);

  return { settings: s, weeks, latestWeek, trend, skus: skuLines, campaigns, actions, unmapped };
}

// 日付（YYYY-MM-DD か M/D/YYYY）をその週の月曜（YYYY-MM-DD）にそろえる
export function toWeekStart(v: string): string | null {
  const t = v.trim();
  let y: number, m: number, d: number;
  let mt = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/.exec(t);
  if (mt) { y = +mt[1]; m = +mt[2]; d = +mt[3]; }
  else {
    mt = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(t);
    if (!mt) return null;
    m = +mt[1]; d = +mt[2]; y = +mt[3];
  }
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (Number.isNaN(dt.getTime())) return null;
  const dow = (dt.getUTCDay() + 6) % 7; // 月曜=0
  dt.setUTCDate(dt.getUTCDate() - dow);
  return dt.toISOString().slice(0, 10);
}
