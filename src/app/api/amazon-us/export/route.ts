import { forbidden, getViewer, unauthorized } from "@/lib/viewer";
import { getAmzUsSummary, summaryToCsv } from "@/lib/amazon-us-server";

export const dynamic = "force-dynamic";

// GET /api/amazon-us/export  週次のまとめCSV（DriveのAI/US/amazon/weeklyに置き、毎週のレポートが読む）
export async function GET() {
  const v = await getViewer();
  if (!v) return unauthorized();
  if (v.isPart) return forbidden("売上の数字は表示できません");
  const s = await getAmzUsSummary(12);
  const name = `amazon-us-weekly_${s.latestWeek ?? "empty"}.csv`;
  return new Response("﻿" + summaryToCsv(s), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}"` },
  });
}
