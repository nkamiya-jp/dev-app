"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ResponsiveContainer, ComposedChart, Bar, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend,
} from "recharts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Download, Upload, Settings2 } from "lucide-react";
import type { AmzUsFlag, AmzUsSettings, AmzUsSkuInfo, AmzUsSummary } from "@/lib/amazon-us";

type Summary = AmzUsSummary & { skuInfos: AmzUsSkuInfo[] };
interface ProductOption { id: string; name: string; code: string; size?: string | null }

const yen = (n: number | null | undefined) => (n == null ? "—" : `¥${Math.round(n).toLocaleString()}`);
const usd = (n: number | null | undefined) => (n == null ? "—" : `$${n.toLocaleString(undefined, { maximumFractionDigits: 2 })}`);
const pct = (n: number | null | undefined) => (n == null ? "—" : `${Math.round(n * 100)}%`);
const md = (w: string) => `${Number(w.slice(5, 7))}/${Number(w.slice(8, 10))}`;

const FLAG_STYLE: Record<AmzUsFlag, string> = {
  在庫切れ: "bg-red-600 text-white",
  要補充: "bg-orange-500 text-white",
  過剰: "bg-sky-600 text-white",
  広告赤字: "bg-rose-700 text-white",
  原価未設定: "bg-gray-400 text-white",
};

export default function AmazonUsPage() {
  const [data, setData] = useState<Summary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [products, setProducts] = useState<ProductOption[]>([]);
  const [showSetup, setShowSetup] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(() => {
    return fetch("/api/amazon-us")
      .then(async (res) => {
        const j = await res.json().catch(() => null);
        if (!res.ok) setError(j?.error ?? "読み込めませんでした");
        else setData(j);
      })
      .catch(() => setError("読み込めませんでした"));
  }, []);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (!showSetup || products.length) return;
    fetch("/api/products?oem=exclude").then((r) => (r.ok ? r.json() : [])).then((ps: ProductOption[]) => setProducts(ps));
  }, [showSetup, products.length]);

  async function importFiles(files: FileList | null) {
    if (!files?.length) return;
    const notes: string[] = [];
    for (const f of Array.from(files)) {
      const res = await fetch("/api/amazon-us", { method: "POST", body: await f.arrayBuffer() });
      const j = await res.json().catch(() => null);
      if (!res.ok) { notes.push(`${f.name}：${j?.error ?? "取り込めませんでした"}`); continue; }
      notes.push(`${f.name}：${j.kind === "sku" ? "SKU" : "キャンペーン"} ${j.written}行を更新（変わらず${j.unchanged}行${j.newSkus ? `、新しいSKU ${j.newSkus}件` : ""}）`);
    }
    setMessage(notes.join(" / "));
    if (fileRef.current) fileRef.current.value = "";
    load();
  }

  async function patchSku(sku: string, body: Record<string, unknown>) {
    const res = await fetch("/api/amazon-us/skus", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sku, ...body }) });
    if (!res.ok) { setMessage((await res.json().catch(() => null))?.error ?? "保存できませんでした"); return; }
    load();
  }

  async function saveSettings(patch: Partial<AmzUsSettings>) {
    const res = await fetch("/api/amazon-us/settings", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch) });
    if (!res.ok) { setMessage((await res.json().catch(() => null))?.error ?? "保存できませんでした"); return; }
    load();
  }

  if (error) return <div className="p-6 text-gray-500">{error}</div>;
  if (!data) return <div className="p-6 text-gray-400">読み込み中...</div>;

  const last = data.trend.at(-1);
  const prev = data.trend.at(-2);
  const diff = (a?: number, b?: number) => (a == null || b == null ? null : a - b);
  const chart = data.trend.map((t) => ({ week: md(t.weekStart), 売上: t.salesJpy, 広告費: t.adSpendJpy, 利益: t.profitJpy }));

  return (
    <div className="p-4 md:p-6 space-y-4 max-w-7xl">
      <div className="flex flex-wrap items-center gap-2 justify-between">
        <div>
          <h1 className="text-xl font-bold">Amazon USA 週次</h1>
          <p className="text-sm text-gray-500">
            {data.latestWeek ? `最新：${md(data.latestWeek)}の週（月曜はじまり）・1ドル${data.settings.fxJpyPerUsd}円で換算` : "まだ数字が入っていません。週次テンプレートのCSVを取り込んでください"}
          </p>
        </div>
        <div className="flex gap-2">
          <input ref={fileRef} type="file" accept=".csv,text/csv" multiple className="hidden" onChange={(e) => importFiles(e.target.files)} />
          <Button variant="outline" size="sm" onClick={() => fileRef.current?.click()}><Upload className="w-4 h-4 mr-1" />CSVを取り込む</Button>
          <Button variant="outline" size="sm" onClick={() => { window.location.href = "/api/amazon-us/export"; }}><Download className="w-4 h-4 mr-1" />まとめCSV</Button>
          <Button variant="outline" size="sm" onClick={() => setShowSetup((v) => !v)}><Settings2 className="w-4 h-4 mr-1" />ひも付け・設定</Button>
        </div>
      </div>
      {message && <div className="text-sm rounded border bg-amber-50 border-amber-200 px-3 py-2">{message}</div>}

      {data.latestWeek && (
        <>
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-base">今週やること</CardTitle></CardHeader>
            <CardContent>
              {data.actions.length ? (
                <ol className="list-decimal pl-5 space-y-1 text-sm">{data.actions.map((a) => <li key={a}>{a}</li>)}</ol>
              ) : <p className="text-sm text-gray-500">特に手を入れるところはありません。</p>}
            </CardContent>
          </Card>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {[
              { label: "売上", v: last?.salesJpy, d: diff(last?.salesJpy, prev?.salesJpy) },
              { label: "広告費", v: last?.adSpendJpy, d: diff(last?.adSpendJpy, prev?.adSpendJpy) },
              { label: "利益", v: last?.profitJpy, d: diff(last?.profitJpy, prev?.profitJpy) },
              { label: "販売数", v: last?.units, d: diff(last?.units, prev?.units), count: true },
            ].map((k) => (
              <Card key={k.label}>
                <CardContent className="pt-4">
                  <div className="text-xs text-gray-500">{k.label}</div>
                  <div className="text-2xl font-bold">{k.count ? `${k.v ?? 0}個` : yen(k.v)}</div>
                  {k.d != null && <div className={`text-xs ${k.d >= 0 ? "text-emerald-600" : "text-red-600"}`}>前週比 {k.d >= 0 ? "+" : ""}{k.count ? `${k.d}個` : yen(k.d)}</div>}
                </CardContent>
              </Card>
            ))}
          </div>
          {last && last.costMissingUnits > 0 && (
            <p className="text-xs text-gray-500">原価がひも付いていないSKUの{last.costMissingUnits}個分は、利益に原価が入っていません。</p>
          )}

          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-base">推移（直近{data.trend.length}週）</CardTitle></CardHeader>
            <CardContent className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={chart}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#eee" />
                  <XAxis dataKey="week" fontSize={12} />
                  <YAxis fontSize={12} tickFormatter={(v) => `${Math.round(Number(v) / 1000)}k`} />
                  <Tooltip formatter={(v) => yen(Number(v))} />
                  <Legend />
                  <Bar dataKey="売上" fill="#94a3b8" />
                  <Line dataKey="利益" stroke="#059669" strokeWidth={2} dot={false} />
                  <Line dataKey="広告費" stroke="#e11d48" strokeWidth={2} dot={false} />
                </ComposedChart>
              </ResponsiveContainer>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-base">SKUごと（{md(data.latestWeek)}の週）</CardTitle></CardHeader>
            <CardContent className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-xs text-gray-500 border-b">
                  <tr>
                    <th className="text-left py-1 pr-2">商品</th>
                    <th className="text-right px-2">販売数</th>
                    <th className="text-right px-2">4週平均</th>
                    <th className="text-right px-2">在庫</th>
                    <th className="text-right px-2">入荷中</th>
                    <th className="text-right px-2">何週分</th>
                    <th className="text-right px-2">利益</th>
                    <th className="text-right px-2">1個の利益</th>
                    <th className="text-right px-2">広告費</th>
                    <th className="text-right px-2">ACoS</th>
                    <th className="text-left pl-2">状態</th>
                  </tr>
                </thead>
                <tbody>
                  {data.skus.map((l) => (
                    <tr key={l.sku} className="border-b last:border-0">
                      <td className="py-1 pr-2"><div>{l.label}</div><div className="text-xs text-gray-400">{l.sku}</div></td>
                      <td className="text-right px-2">{l.units}</td>
                      <td className="text-right px-2">{l.units4wAvg}</td>
                      <td className="text-right px-2">{l.available ?? "—"}</td>
                      <td className="text-right px-2">{l.inbound ?? "—"}</td>
                      <td className="text-right px-2">{l.weeksOfSupply ?? "—"}</td>
                      <td className={`text-right px-2 ${(l.profitJpy ?? 0) < 0 ? "text-red-600" : ""}`}>{yen(l.profitJpy)}</td>
                      <td className="text-right px-2">{yen(l.profitPerUnitJpy)}</td>
                      <td className="text-right px-2">{usd(l.adSpendUsd)}</td>
                      <td className="text-right px-2">{pct(l.acos)}</td>
                      <td className="pl-2"><div className="flex flex-wrap gap-1">{l.flags.map((f) => <Badge key={f} className={FLAG_STYLE[f]}>{f}</Badge>)}</div></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>

          {data.campaigns.length > 0 && (
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-base">広告キャンペーン（{md(data.latestWeek)}の週）</CardTitle></CardHeader>
              <CardContent className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="text-xs text-gray-500 border-b">
                    <tr>
                      <th className="text-left py-1 pr-2">キャンペーン</th>
                      <th className="text-right px-2">1日の予算</th>
                      <th className="text-right px-2">広告費</th>
                      <th className="text-right px-2">広告売上</th>
                      <th className="text-right px-2">ROAS</th>
                      <th className="text-right px-2">ACoS</th>
                      <th className="text-right px-2">クリック</th>
                      <th className="text-right px-2">注文</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.campaigns.map((c) => (
                      <tr key={c.campaign} className="border-b last:border-0">
                        <td className="py-1 pr-2">{c.campaign}</td>
                        <td className="text-right px-2">{usd(c.dailyBudgetUsd)}</td>
                        <td className="text-right px-2">{usd(c.spendUsd)}</td>
                        <td className="text-right px-2">{usd(c.salesUsd)}</td>
                        <td className={`text-right px-2 ${(c.roas ?? 0) < 1 ? "text-red-600" : ""}`}>{c.roas == null ? "—" : c.roas.toFixed(1)}</td>
                        <td className="text-right px-2">{pct(c.acos)}</td>
                        <td className="text-right px-2">{c.clicks}</td>
                        <td className="text-right px-2">{c.orders}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </CardContent>
            </Card>
          )}
        </>
      )}

      {showSetup && (
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-base">ひも付け・設定</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-sm">
              {([
                ["fxJpyPerUsd", "1ドル何円"],
                ["shipJpyPerUnit", "US送料（1個・円）"],
                ["lowWeeks", "要補充：何週分を切ったら"],
                ["highWeeks", "過剰：何週分を超えたら"],
              ] as [keyof AmzUsSettings, string][]).map(([k, label]) => (
                <label key={k} className="flex flex-col gap-1">
                  <span className="text-xs text-gray-500">{label}</span>
                  <input
                    type="number"
                    defaultValue={data.settings[k]}
                    className="border rounded px-2 py-1"
                    onBlur={(e) => { const n = Number(e.target.value); if (n !== data.settings[k]) saveSettings({ [k]: n }); }}
                  />
                </label>
              ))}
            </div>
            <p className="text-xs text-gray-500">原価は hub の商品の合計原価に US送料を足したもの。手数料はCSVの fees_usd、なければ紹介料{Math.round(data.settings.referralRate * 100)}% ＋ SKUごとのFBA手数料で見積もります。</p>
            <table className="w-full text-sm">
              <thead className="text-xs text-gray-500 border-b">
                <tr>
                  <th className="text-left py-1 pr-2">SKU・出品名</th>
                  <th className="text-left px-2">hubの商品</th>
                  <th className="text-right px-2">原価</th>
                  <th className="text-right px-2">FBA手数料($/個)</th>
                  <th className="text-left pl-2">表示</th>
                </tr>
              </thead>
              <tbody>
                {data.skuInfos.map((s) => (
                  <tr key={s.sku} className="border-b last:border-0">
                    <td className="py-1 pr-2"><div className="text-xs text-gray-400">{s.sku}{s.asin ? ` / ${s.asin}` : ""}</div><div className="max-w-md truncate">{s.title ?? ""}</div></td>
                    <td className="px-2">
                      <select className="border rounded px-1 py-1 max-w-56" value={s.productId ?? ""} onChange={(e) => patchSku(s.sku, { productId: e.target.value || null })}>
                        <option value="">（未設定）</option>
                        {s.productId && !products.some((p) => p.id === s.productId) && <option value={s.productId}>{s.productName}</option>}
                        {products.map((p) => <option key={p.id} value={p.id}>{p.name}{p.size ? `（${p.size}）` : ""}</option>)}
                      </select>
                    </td>
                    <td className="text-right px-2">{yen(s.costJpy)}</td>
                    <td className="text-right px-2">
                      <input type="number" step="0.01" defaultValue={s.fbaFeeUsd ?? ""} className="border rounded px-1 py-1 w-20 text-right"
                        onBlur={(e) => { const v = e.target.value === "" ? null : Number(e.target.value); if (v !== s.fbaFeeUsd) patchSku(s.sku, { fbaFeeUsd: v }); }} />
                    </td>
                    <td className="pl-2"><input type="checkbox" checked={s.active} onChange={(e) => patchSku(s.sku, { active: e.target.checked })} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
