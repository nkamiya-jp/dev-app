import { isSheetsConfigured, readSheetRanges } from "@/lib/google-sheets";
import { parseMarkets, parsePrices } from "@/lib/overseas-prices";

export const dynamic = "force-dynamic";

// GET /api/overseas-prices - Driveの海外価格表（市場と商品ごとの売値）
// シートのIDは環境変数 OVERSEAS_PRICE_SHEET_ID（Vercelのみ）
export async function GET() {
  const sheetId = process.env.OVERSEAS_PRICE_SHEET_ID;
  const missing: string[] = [];
  if (!isSheetsConfigured()) missing.push("GOOGLE_SA_JSON");
  if (!sheetId) missing.push("OVERSEAS_PRICE_SHEET_ID");
  if (missing.length > 0) {
    return Response.json({ configured: false, missing }, { status: 200 });
  }
  const sheetUrl = `https://docs.google.com/spreadsheets/d/${sheetId}/edit`;
  try {
    const [marketValues, priceValues] = await readSheetRanges(sheetId!, ["市場!A1:G50", "価格!A1:Z500"]);
    const markets = parseMarkets(marketValues);
    const rows = parsePrices(priceValues, markets);
    return Response.json({ configured: true, sheetUrl, markets, rows, fetchedAt: new Date().toISOString() });
  } catch (e) {
    return Response.json(
      { configured: true, sheetUrl, error: e instanceof Error ? e.message : "シートを読めませんでした" },
      { status: 502 },
    );
  }
}
