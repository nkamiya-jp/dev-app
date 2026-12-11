import { NextRequest } from "next/server";
import { forbidden, getViewer, unauthorized } from "@/lib/viewer";
import { saveAmzUsSettings } from "@/lib/amazon-us-server";

export const dynamic = "force-dynamic";

// PUT /api/amazon-us/settings  為替・US送料・補充/過剰の週数
export async function PUT(request: NextRequest) {
  const v = await getViewer();
  if (!v) return unauthorized();
  if (!v.isAccounting) return forbidden("設定は社長・経理だけが変えられます");
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") return Response.json({ error: "内容がありません" }, { status: 400 });
  return Response.json(await saveAmzUsSettings(body));
}
