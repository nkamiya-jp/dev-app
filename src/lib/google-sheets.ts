// Google スプレッドシートの読み取り（サービスアカウント・読み取り専用）
// 環境変数（Vercelのみ。リポジトリには書かない）
//   GOOGLE_SA_JSON … サービスアカウントの鍵ファイル（JSON）の中身をそのまま
// 読みたいシートは、サービスアカウントのメールアドレス（client_email）に「閲覧者」で共有しておく。
import { createSign } from "crypto";

interface ServiceAccount {
  client_email: string;
  private_key: string;
}

function loadServiceAccount(): ServiceAccount | null {
  const raw = process.env.GOOGLE_SA_JSON;
  if (!raw) return null;
  try {
    const j = JSON.parse(raw) as Partial<ServiceAccount>;
    if (!j.client_email || !j.private_key) return null;
    // 環境変数に貼ると改行が \n の文字になることがあるので戻す
    return { client_email: j.client_email, private_key: j.private_key.replace(/\\n/g, "\n") };
  } catch {
    return null;
  }
}

export function isSheetsConfigured(): boolean {
  return loadServiceAccount() != null;
}

const b64url = (input: Buffer | string) =>
  Buffer.from(input).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

let cachedToken: { token: string; expiresAt: number } | null = null;

async function getAccessToken(sa: ServiceAccount): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  if (cachedToken && cachedToken.expiresAt - 60 > now) return cachedToken.token;

  const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = b64url(
    JSON.stringify({
      iss: sa.client_email,
      scope: "https://www.googleapis.com/auth/spreadsheets.readonly",
      aud: "https://oauth2.googleapis.com/token",
      iat: now,
      exp: now + 3600,
    }),
  );
  const signer = createSign("RSA-SHA256");
  signer.update(`${header}.${claim}`);
  const signature = b64url(signer.sign(sa.private_key));
  const assertion = `${header}.${claim}.${signature}`;

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }),
    cache: "no-store",
  });
  const j = (await res.json().catch(() => null)) as { access_token?: string; expires_in?: number; error_description?: string; error?: string } | null;
  if (!res.ok || !j?.access_token) {
    throw new Error(`Googleの認証に失敗しました（${j?.error_description || j?.error || res.status}）`);
  }
  cachedToken = { token: j.access_token, expiresAt: now + (j.expires_in ?? 3600) };
  return j.access_token;
}

// 複数の範囲をまとめて読む。セルの値は表示形式ではなく元の値（数値は数値）で返す。
export async function readSheetRanges(spreadsheetId: string, ranges: string[]): Promise<unknown[][][]> {
  const sa = loadServiceAccount();
  if (!sa) throw new Error("GOOGLE_SA_JSON が設定されていません");
  const token = await getAccessToken(sa);
  const params = new URLSearchParams({ valueRenderOption: "UNFORMATTED_VALUE" });
  for (const r of ranges) params.append("ranges", r);
  const res = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values:batchGet?${params}`,
    { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" },
  );
  const j = (await res.json().catch(() => null)) as { valueRanges?: { values?: unknown[][] }[]; error?: { message?: string } } | null;
  if (!res.ok) {
    const hint = res.status === 403 || res.status === 404 ? "（シートがサービスアカウントに共有されているか確認してください）" : "";
    throw new Error(`シートを読めませんでした：${j?.error?.message || res.status}${hint}`);
  }
  return (j?.valueRanges ?? []).map((v) => v.values ?? []);
}
