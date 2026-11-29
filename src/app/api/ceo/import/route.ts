import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { denyUnlessCeo } from "@/lib/ceo/access";
import { eventFromBoard } from "@/lib/ceo/events";
import { getDoc, isCeoCollection, isDocId, isPlainObject, setDoc } from "@/lib/ceo/store";
import { ensureStage3Tables } from "@/lib/roadmap/ensure-tables";

export const dynamic = "force-dynamic";

// POST /api/ceo/import — アーティファクトから書き出したデータをまとめて取り込む
// 形：{ "collections": { "tasks": [{ "id": "k01", ...}, ...], ..., "events": [...] } }
// 同じ id は上書き、予定は会社カレンダーに「社長のみ」で（同じ日・同じタイトルは飛ばす）。一括トランザクションは使わない（Turso の P2028 対策）
export async function POST(request: NextRequest) {
  const deny = await denyUnlessCeo(request);
  if (deny) return deny;
  const body = await request.json().catch(() => null);
  const cols = isPlainObject(body) && isPlainObject(body.collections) ? { ...body.collections } : null;
  if (!cols) return Response.json({ error: "collections がありません" }, { status: 400 });
  // 予定は collections の外（トップレベル）に置いてもよい
  if (!("events" in cols) && Array.isArray(body!.events)) cols.events = body!.events;

  const counts: Record<string, { written: number; unchanged: number; skipped: number }> = {};
  for (const [name, docs] of Object.entries(cols)) {
    if (!Array.isArray(docs)) continue;
    const c = (counts[name] = { written: 0, unchanged: 0, skipped: 0 });
    if (name === "events") {
      await ensureStage3Tables();
      for (const e of docs) {
        const r = isPlainObject(e) ? eventFromBoard(e) : { error: "x" };
        if ("error" in r) { c.skipped++; continue; }
        const dup = await prisma.companyEvent.findUnique({ where: { startDate_title: { startDate: r.data.startDate, title: r.data.title } } });
        if (dup) { c.unchanged++; continue; }
        await prisma.companyEvent.create({ data: r.data });
        c.written++;
      }
      continue;
    }
    if (!isCeoCollection(name)) { c.skipped += docs.length; continue; }
    for (const d of docs) {
      if (!isPlainObject(d) || !isDocId(String(d.id ?? ""))) { c.skipped++; continue; }
      const { id, ...data } = d;
      const cur = await getDoc(name, String(id));
      if (cur) {
        const { id: _i, savedAt: _s, ...curData } = cur;
        void _i; void _s;
        if (JSON.stringify(curData) === JSON.stringify(data)) { c.unchanged++; continue; }
      }
      await setDoc(name, String(id), data);
      c.written++;
    }
  }
  return Response.json({ ok: true, counts });
}
