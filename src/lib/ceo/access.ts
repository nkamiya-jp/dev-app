// 経営ボードに触れてよいか。サーバー側専用
// ・ブラウザ：ログイン中の社長だけ（getViewer）
// ・Claude（Duet）などの外部：Authorization: Bearer <CEO_API_TOKEN>（Vercel の環境変数。未設定ならこの経路は閉じている）
import { timingSafeEqual } from "node:crypto";
import { forbidden, getViewer, unauthorized } from "@/lib/viewer";

function tokenOk(header: string | null): boolean {
  const expected = process.env.CEO_API_TOKEN || "";
  if (!expected || !header?.startsWith("Bearer ")) return false;
  const got = Buffer.from(header.slice(7).trim());
  const exp = Buffer.from(expected);
  return got.length === exp.length && timingSafeEqual(got, exp);
}

// 通ってよければ null、だめならそのまま返すレスポンス
export async function denyUnlessCeo(request: Request): Promise<Response | null> {
  if (tokenOk(request.headers.get("authorization"))) return null;
  const v = await getViewer();
  if (!v) return unauthorized();
  if (!v.isPresident) return forbidden("経営ボードは社長だけが見られます");
  return null;
}
