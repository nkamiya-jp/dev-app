import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { denyUnlessCeo } from "@/lib/ceo/access";
import { listMany } from "@/lib/ceo/store";
import { ensureStage3Tables } from "@/lib/roadmap/ensure-tables";
import { addDays } from "@/lib/roadmap/portal";
import { todayJst } from "@/lib/roadmap/settings";

export const dynamic = "force-dynamic";

const RM_LANES_DEF = [
  { k: "co", name: "会社・数字" },
  { k: "brand", name: "ブランド・商品" },
  { k: "us", name: "海外" },
  { k: "team", name: "人・組織" },
];

// 目標タグの呼び名。中身は config/goaltags に置く（公開リポジトリに経営目標を書かないため）
const GOAL_TAGS_DEF = { p: "事業目標", m: "個人目標", b: "両方" };

// GET /api/ceo/board — 社長ページの経営ボード（ロードマップ・PJTステータス・タスク・PJT・予定）を一度に返す
export async function GET(request: NextRequest) {
  const deny = await denyUnlessCeo(request);
  if (deny) return deny;
  const today = todayJst();
  const d = await listMany(["tasks", "measures", "roadmap", "rmitems", "board", "config"]);
  await ensureStage3Tables();
  const events = await prisma.companyEvent.findMany({
    where: {
      startDate: { lte: addDays(today, 180) },
      OR: [{ endDate: { gte: today } }, { endDate: null, startDate: { gte: today } }],
    },
    orderBy: [{ startDate: "asc" }, { createdAt: "asc" }],
    take: 100,
  });
  const lanesCfg = d.config.find((c) => c.id === "roadmap")?.lanes;
  const lanes = Array.isArray(lanesCfg) && lanesCfg.length ? lanesCfg : RM_LANES_DEF;
  const tagsCfg = d.config.find((c) => c.id === "goaltags");
  const goalTags: Record<string, string> = { ...GOAL_TAGS_DEF };
  for (const k of Object.keys(GOAL_TAGS_DEF)) if (typeof tagsCfg?.[k] === "string" && tagsCfg[k]) goalTags[k] = tagsCfg[k] as string;
  return Response.json({
    today,
    lanes,
    goalTags,
    rows: d.roadmap,
    items: d.rmitems.filter((x) => String(x.row || "").startsWith("r")),
    cards: d.board,
    tasks: d.tasks,
    projects: d.measures,
    events,
  });
}
