import { NextRequest } from "next/server";
import { denyUnlessCeo } from "@/lib/ceo/access";
import { deleteDoc, getDoc, isCeoCollection, isDocId, isPlainObject, setDoc, updateDoc } from "@/lib/ceo/store";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ collection: string; id: string }> };

async function target(request: NextRequest, { params }: Ctx) {
  const deny = await denyUnlessCeo(request);
  if (deny) return { deny };
  const { collection, id } = await params;
  if (!isCeoCollection(collection) || !isDocId(id)) return { deny: Response.json({ error: "見つかりません" }, { status: 404 }) };
  return { collection, id };
}

// GET — 1件
export async function GET(request: NextRequest, ctx: Ctx) {
  const t = await target(request, ctx);
  if (t.deny) return t.deny;
  const doc = await getDoc(t.collection!, t.id!);
  return doc ? Response.json(doc) : Response.json({ error: "見つかりません" }, { status: 404 });
}

// PATCH — 一部だけ書き換え（入れ子も混ぜる。{"__delete__":true} で項目を消す）
export async function PATCH(request: NextRequest, ctx: Ctx) {
  const t = await target(request, ctx);
  if (t.deny) return t.deny;
  const body = await request.json().catch(() => null);
  if (!isPlainObject(body)) return Response.json({ error: "中身がJSONのオブジェクトではありません" }, { status: 400 });
  const doc = await updateDoc(t.collection!, t.id!, { ...body, updatedAt: new Date().toISOString() });
  return doc ? Response.json(doc) : Response.json({ error: "見つかりません" }, { status: 404 });
}

// PUT — 丸ごと置き換え（無ければ作る）
export async function PUT(request: NextRequest, ctx: Ctx) {
  const t = await target(request, ctx);
  if (t.deny) return t.deny;
  const body = await request.json().catch(() => null);
  if (!isPlainObject(body)) return Response.json({ error: "中身がJSONのオブジェクトではありません" }, { status: 400 });
  return Response.json(await setDoc(t.collection!, t.id!, body));
}

// DELETE — 削除
export async function DELETE(request: NextRequest, ctx: Ctx) {
  const t = await target(request, ctx);
  if (t.deny) return t.deny;
  await deleteDoc(t.collection!, t.id!);
  return Response.json({ ok: true });
}
