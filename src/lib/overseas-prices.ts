// 海外の販売価格（香港・ユーロ圏・USA など）
// 正本は Google Drive のスプレッドシート（NAO 2026-12-15「データはDriveに」）。hubは読んで表示するだけ。
//   「市場」シート：市場ID | 名前 | 通貨 | 1通貨あたりの円 | 値引き(%をカンマ区切り) | 値引きの段取り | メモ
//   「価格」シート：hub品番 | 商品名 | <市場IDごとの列…> | メモ
// 値段そのものはリポジトリに書かない（公開リポジトリのため）。

export interface OverseasMarket {
  id: string;            // HK / EU / US（価格シートの列名と同じ）
  name: string;          // 香港 / ユーロ圏 / USA
  currency: string;      // HKD / EUR / USD
  jpyPerUnit: number | null; // 1通貨あたりの円（円換算に使う）
  markdowns: number[];   // 値引き率 % の段階（例: [30, 50]）
  markdownNote: string;  // 値引きの段取りの説明
  note: string;
}

export interface OverseasPriceRow {
  code: string;                              // hub品番（前後の空白は除いた値）
  name: string;                              // シート上の商品名（確認用）
  prices: Record<string, number | null>;     // 市場ID → 現地通貨の売値
  note: string;
}

export interface OverseasPriceData {
  markets: OverseasMarket[];
  rows: OverseasPriceRow[];
}

const str = (v: unknown) => (v == null ? "" : String(v).trim());

function numOrNull(v: unknown): number | null {
  if (v == null || v === "") return null;
  const n = typeof v === "number" ? v : Number(String(v).replace(/[^\d.\-]/g, ""));
  return Number.isFinite(n) && String(v).trim() !== "" ? n : null;
}

export function parseMarkets(values: unknown[][]): OverseasMarket[] {
  const markets: OverseasMarket[] = [];
  for (const row of values.slice(1)) {
    const id = str(row[0]);
    if (!id) continue;
    markets.push({
      id,
      name: str(row[1]) || id,
      currency: str(row[2]).toUpperCase(),
      jpyPerUnit: numOrNull(row[3]),
      markdowns: str(row[4])
        .split(/[,、\s]+/)
        .map((s) => Number(s.replace(/%/g, "")))
        .filter((n) => Number.isFinite(n) && n > 0 && n < 100),
      markdownNote: str(row[5]),
      note: str(row[6]),
    });
  }
  return markets;
}

export function parsePrices(values: unknown[][], markets: OverseasMarket[]): OverseasPriceRow[] {
  const header = (values[0] ?? []).map(str);
  const marketIds = new Set(markets.map((m) => m.id));
  const colOf = new Map<string, number>();
  header.forEach((h, i) => {
    if (marketIds.has(h)) colOf.set(h, i);
  });
  const noteCol = header.findIndex((h) => h === "メモ");

  const rows: OverseasPriceRow[] = [];
  for (const row of values.slice(1)) {
    const code = str(row[0]);
    if (!code) continue;
    const prices: Record<string, number | null> = {};
    for (const m of markets) {
      const c = colOf.get(m.id);
      prices[m.id] = c == null ? null : numOrNull(row[c]);
    }
    rows.push({ code, name: str(row[1]), prices, note: noteCol >= 0 ? str(row[noteCol]) : "" });
  }
  return rows;
}

// hubの品番と突き合わせるときのキー（前後の空白・大文字小文字の違いは同じとみなす）
export const codeKey = (code: string | null | undefined) => (code ?? "").trim().toLowerCase();

// 値引き後の値段（小数1桁に丸める。円なら整数）
export function markdownPrice(price: number, pct: number): number {
  return Math.round(price * (1 - pct / 100) * 10) / 10;
}

const SYMBOLS: Record<string, string> = { HKD: "HK$", EUR: "€", USD: "$", JPY: "¥", GBP: "£" };

export function formatMoney(value: number | null | undefined, currency: string): string {
  if (value == null) return "—";
  const sym = SYMBOLS[currency];
  const n = value.toLocaleString(undefined, { maximumFractionDigits: 2 });
  return sym ? `${sym}${n}` : `${n} ${currency}`;
}
