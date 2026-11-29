import { NextRequest } from "next/server";
import { denyUnlessCeo } from "@/lib/ceo/access";
import { getDoc, isCeoCollection, isDocId, isPlainObject, listDocs, newDocId, setDoc } from "@/lib/ceo/store";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ collection: string }> };

// GET /api/ceo/docs/[collection] — 一覧
export async function GET(request: NextRequest, { params }: Ctx) {
  const deny = await denyUnlessCeo(request);
  if (deny) return deny;
  const { collection } = await params;
  if (!isCeoCollection(collection)) return Response.json({ error: "知らないコレクションです" }, { status: 404 });
  return Response.json({ docs: await listDocs(collection) });
}

// POST /api/ceo/docs/[collection] — 追加（id を渡さなければ自動で振る）
export async function POST(request: NextRequest, { params }: Ctx) {
  const deny = await denyUnlessCeo(request);
  if (deny) return deny;
  const { collection } = await params;
  if (!isCeoCollection(collection)) return Response.json({ error: "知らないコレクションです" }, { status: 404 });
  const body = await request.json().catch(() => null);
  if (!isPlainObject(body)) return Response.json({ error: "中身がJSONのオブジェクトではありません" }, { status: 400 });
  const id = body.id === undefined ? newDocId() : String(body.id);
  if (!isDocId(id)) return Response.json({ error: "id に使えない文字があります" }, { status: 400 });
  if (await getDoc(collection, id)) return Response.json({ error: "同じ id があります" }, { status: 409 });
  const doc = await setDoc(collection, id, { createdAt: new Date().toISOString(), ...body });
  return Response.json(doc, { status: 201 });
}
