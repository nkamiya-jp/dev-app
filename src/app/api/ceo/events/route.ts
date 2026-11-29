import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { denyUnlessCeo } from "@/lib/ceo/access";
import { eventFromBoard } from "@/lib/ceo/events";
import { ensureStage3Tables } from "@/lib/roadmap/ensure-tables";
import { todayJst } from "@/lib/roadmap/settings";

export const dynamic = "force-dynamic";

// GET /api/ceo/events — 今日以降の会社カレンダー（社長のみの予定も含む）
export async function GET(request: NextRequest) {
  const deny = await denyUnlessCeo(request);
  if (deny) return deny;
  await ensureStage3Tables();
  const today = todayJst();
  const events = await prisma.companyEvent.findMany({
    where: { OR: [{ endDate: { gte: today } }, { endDate: null, startDate: { gte: today } }] },
    orderBy: [{ startDate: "asc" }, { createdAt: "asc" }],
    take: 300,
  });
  return Response.json({ events });
}

// POST /api/ceo/events — 予定を会社カレンダーに追加（既定は「社長のみ」）。Duet の「予定にいれて」の受け口
export async function POST(request: NextRequest) {
  const deny = await denyUnlessCeo(request);
  if (deny) return deny;
  await ensureStage3Tables();
  const r = eventFromBoard((await request.json().catch(() => ({}))) as Record<string, unknown>);
  if ("error" in r) return Response.json({ error: r.error }, { status: 400 });
  const dup = await prisma.companyEvent.findUnique({ where: { startDate_title: { startDate: r.data.startDate, title: r.data.title } } });
  if (dup) return Response.json({ error: "同じ日に同じタイトルの予定があります。", event: dup }, { status: 409 });
  const ev = await prisma.companyEvent.create({ data: r.data });
  return Response.json(ev, { status: 201 });
}
