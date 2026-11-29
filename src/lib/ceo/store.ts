// 経営ボードの保存（CeoDoc）。アーティファクトの共有DBと同じ「コレクション／ドキュメント」の形で持つ。サーバー側専用
import { randomBytes } from "node:crypto";
import { prisma } from "@/lib/db";
import { ensureCeoTables } from "./ensure-tables";

export type DocData = Record<string, unknown>;
export interface CeoDocOut extends DocData { id: string; savedAt: string }

// 移行元のアーティファクトで使っていたコレクション（Amazonのレポート類は第2弾）
export const CEO_COLLECTIONS = [
  "tasks", "measures", "roadmap", "rmitems", "board", "config",
  "groadmap", "initiatives", "reviews", "pl", "products", "accounts", "makers", "posts", "milestones", "dlog",
] as const;
export const isCeoCollection = (c: string) => (CEO_COLLECTIONS as readonly string[]).includes(c);
export const isDocId = (s: string) => /^[A-Za-z0-9_\-.~:@+]{1,200}$/.test(s);

const isPlain = (v: unknown): v is DocData => !!v && typeof v === "object" && !Array.isArray(v);

// Firestore の update と同じく、入れ子のオブジェクトは中まで混ぜる。{"__delete__":true} はその項目を消す
export function deepMerge(base: DocData, patch: DocData): DocData {
  const out: DocData = { ...base };
  for (const [k, v] of Object.entries(patch)) {
    if (k === "id" || k === "savedAt") continue;
    if (isPlain(v) && v.__delete__ === true) delete out[k];
    else if (isPlain(v) && isPlain(out[k])) out[k] = deepMerge(out[k] as DocData, v);
    else out[k] = v;
  }
  return out;
}

function parse(s: string): DocData {
  try {
    const v = JSON.parse(s);
    return isPlain(v) ? v : {};
  } catch {
    return {};
  }
}

const out = (r: { docId: string; data: string; updatedAt: Date }): CeoDocOut => ({ ...parse(r.data), id: r.docId, savedAt: r.updatedAt.toISOString() });

export async function listDocs(collection: string): Promise<CeoDocOut[]> {
  await ensureCeoTables();
  const rows = await prisma.ceoDoc.findMany({ where: { collection }, orderBy: { docId: "asc" } });
  return rows.map(out);
}

export async function listMany(collections: string[]): Promise<Record<string, CeoDocOut[]>> {
  await ensureCeoTables();
  const rows = await prisma.ceoDoc.findMany({ where: { collection: { in: collections } }, orderBy: { docId: "asc" } });
  const res: Record<string, CeoDocOut[]> = Object.fromEntries(collections.map((c) => [c, []]));
  for (const r of rows) res[r.collection].push(out(r));
  return res;
}

export async function getDoc(collection: string, docId: string): Promise<CeoDocOut | null> {
  await ensureCeoTables();
  const r = await prisma.ceoDoc.findUnique({ where: { collection_docId: { collection, docId } } });
  return r ? out(r) : null;
}

export function newDocId(): string {
  return randomBytes(10).toString("base64url").toLowerCase().replace(/[^a-z0-9]/g, "x").slice(0, 20);
}

export async function setDoc(collection: string, docId: string, data: DocData): Promise<CeoDocOut> {
  await ensureCeoTables();
  const { id: _id, savedAt: _s, ...rest } = data;
  void _id; void _s;
  const json = JSON.stringify(rest);
  const r = await prisma.ceoDoc.upsert({
    where: { collection_docId: { collection, docId } },
    create: { collection, docId, data: json },
    update: { data: json },
  });
  return out(r);
}

export async function updateDoc(collection: string, docId: string, patch: DocData): Promise<CeoDocOut | null> {
  const cur = await getDoc(collection, docId);
  if (!cur) return null;
  const { id: _id, savedAt: _s, ...base } = cur;
  void _id; void _s;
  return setDoc(collection, docId, deepMerge(base, patch));
}

export async function deleteDoc(collection: string, docId: string): Promise<void> {
  await ensureCeoTables();
  await prisma.ceoDoc.deleteMany({ where: { collection, docId } });
}

export const isPlainObject = isPlain;
