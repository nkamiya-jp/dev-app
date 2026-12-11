import { NextRequest } from "next/server";
import { forbidden, getViewer, unauthorized } from "@/lib/viewer";
import { getAmzUsSummary, importAmzUs, parseAmzUsCsv } from "@/lib/amazon-us-server";

export const dynamic = "force-dynamic";

// GET /api/amazon-us  Amazon USA の週次の推移・直近週のSKU・キャンペーン・今週やること。売上の数字はパートには送らない
export async function GET(request: NextRequest) {
  const v = await getViewer();
  if (!v) return unauthorized();
  if (v.isPart) return forbidden("売上の数字は表示できません");
  const weeks = Math.min(52, Math.max(4, Number(request.nextUrl.searchParams.get("weeks")) || 12));
  try {
    return Response.json(await getAmzUsSummary(weeks));
  } catch (e) {
    console.error("amazon-us summary", e);
    const msg = e instanceof Error ? e.message : String(e);
    const noTable = /no such table/i.test(msg);
    return Response.json(
      { error: noTable ? "Amazon USAの表がまだありません（scripts/create_amazon_us_tables.mjs を実行してください）" : `読み込めませんでした：${msg.slice(0, 300)}` },
      { status: 500 },
    );
  }
}

// POST /api/amazon-us  週次テンプレートCSV（SKU用 か キャンペーン用）をそのまま本文で送る
export async function POST(request: NextRequest) {
  const v = await getViewer();
  if (!v) return unauthorized();
  if (!v.isAccounting) return forbidden("取り込みは社長・経理だけができます");
  const buf = await request.arrayBuffer();
  if (buf.byteLength === 0) return Response.json({ error: "ファイルが空です" }, { status: 400 });
  let parsed;
  try {
    parsed = parseAmzUsCsv(buf);
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "CSVを読めませんでした" }, { status: 400 });
  }
  return Response.json(await importAmzUs(parsed));
}
