import { NextRequest } from "next/server";
import { forbidden, getViewer, unauthorized } from "@/lib/viewer";
import { updateAmzUsSku } from "@/lib/amazon-us-server";

export const dynamic = "force-dynamic";

// PATCH /api/amazon-us/skus  { sku, productId?, fbaFeeUsd?, active? }  出品と hub の商品のひも付け
export async function PATCH(request: NextRequest) {
  const v = await getViewer();
  if (!v) return unauthorized();
  if (!v.isAccounting) return forbidden("ひも付けは社長・経理だけができます");
  const body = await request.json().catch(() => null);
  if (!body || typeof body.sku !== "string") return Response.json({ error: "sku がありません" }, { status: 400 });
  try {
    const row = await updateAmzUsSku(body.sku, {
      productId: body.productId === undefined ? undefined : body.productId ?? null,
      fbaFeeUsd: body.fbaFeeUsd === undefined ? undefined : body.fbaFeeUsd === null || body.fbaFeeUsd === "" ? null : Number(body.fbaFeeUsd),
      active: body.active === undefined ? undefined : !!body.active,
    });
    return Response.json(row);
  } catch {
    return Response.json({ error: "このSKUは見つかりません" }, { status: 404 });
  }
}
