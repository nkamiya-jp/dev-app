"use client";

// 海外価格：香港・ユーロ圏・USA などの売値を商品ごとに見る。
// 売値の正本は Drive の「海外価格表」。上代・原価は hub の商品マスタ（/api/price-list）の値を使う。
import { useCallback, useEffect, useMemo, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ExternalLink, RefreshCw } from "lucide-react";
import {
  codeKey,
  formatMoney,
  markdownPrice,
  type OverseasMarket,
  type OverseasPriceRow,
} from "@/lib/overseas-prices";

interface HubItem {
  productId: string;
  code: string | null;
  name: string;
  retailPrice: number;
  cost: number;
}

type ApiResponse =
  | { configured: false; missing: string[] }
  | { configured: true; sheetUrl: string; error: string }
  | { configured: true; sheetUrl: string; markets: OverseasMarket[]; rows: OverseasPriceRow[]; fetchedAt: string };

const yen = (n: number | null | undefined) => (n == null || !(n > 0) ? "—" : `¥${Math.round(n).toLocaleString()}`);

export default function OverseasPricesPage() {
  const [data, setData] = useState<ApiResponse | null>(null);
  const [hubItems, setHubItems] = useState<HubItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [oRes, pRes] = await Promise.all([fetch("/api/overseas-prices"), fetch("/api/price-list")]);
      const o = (await oRes.json().catch(() => null)) as ApiResponse | null;
      const p = (await pRes.json().catch(() => null)) as { items?: HubItem[] } | null;
      if (!o) throw new Error(`海外価格を読めませんでした（${oRes.status}）`);
      if (!pRes.ok || !p?.items) throw new Error(`hubの商品を読めませんでした（${pRes.status}）`);
      setData(o);
      setHubItems(p.items);
    } catch (e) {
      setError(e instanceof Error ? e.message : "読み込みに失敗しました");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const ready = data && data.configured && "markets" in data ? data : null;

  // hubの並び（価格表と同じ）で、シートにある商品だけを出す。hubに無い品番は最後に警告つきで出す。
  const table = useMemo(() => {
    if (!ready) return { rows: [] as { hub: HubItem | null; sheet: OverseasPriceRow }[] };
    const bySheet = new Map(ready.rows.map((r) => [codeKey(r.code), r]));
    const used = new Set<string>();
    const rows: { hub: HubItem | null; sheet: OverseasPriceRow }[] = [];
    for (const h of hubItems) {
      const k = codeKey(h.code);
      const s = bySheet.get(k);
      if (s && !used.has(k)) {
        rows.push({ hub: h, sheet: s });
        used.add(k);
      }
    }
    for (const s of ready.rows) {
      if (!used.has(codeKey(s.code))) rows.push({ hub: null, sheet: s });
    }
    return { rows };
  }, [ready, hubItems]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold">海外価格</h1>
          <p className="text-sm text-gray-500">
            売値はDriveの海外価格表、上代・原価はhubの商品マスタの値です。国内の値段は価格表を見てください。
          </p>
        </div>
        <div className="flex gap-2">
          {data && data.configured && (
            <a href={data.sheetUrl} target="_blank" rel="noreferrer">
              <Button variant="outline" size="sm">
                <ExternalLink className="w-4 h-4 mr-1" />
                Driveで直す
              </Button>
            </a>
          )}
          <Button variant="outline" size="sm" onClick={load} disabled={loading}>
            <RefreshCw className={`w-4 h-4 mr-1 ${loading ? "animate-spin" : ""}`} />
            読み直す
          </Button>
        </div>
      </div>

      {error && <div className="rounded border border-red-300 bg-red-50 p-3 text-sm text-red-700">{error}</div>}

      {data && !data.configured && (
        <div className="rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800">
          Driveの海外価格表を読む設定がまだです。Vercelの環境変数に {data.missing.join("、")} を入れてください。
        </div>
      )}

      {data && data.configured && "error" in data && (
        <div className="rounded border border-red-300 bg-red-50 p-3 text-sm text-red-700">{data.error}</div>
      )}

      {ready && (
        <>
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">市場</CardTitle>
            </CardHeader>
            <CardContent className="space-y-1 text-sm">
              {ready.markets.map((m) => (
                <div key={m.id}>
                  <span className="font-medium">{m.name}</span>
                  <span className="text-gray-500">
                    （{m.currency}、1{m.currency}＝{m.jpyPerUnit != null ? `${m.jpyPerUnit}円` : "円換算なし"}）
                  </span>
                  {m.markdownNote && <span className="ml-2">値引き：{m.markdownNote}</span>}
                  {m.note && <span className="ml-2 text-gray-500">{m.note}</span>}
                </div>
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardContent className="overflow-x-auto p-0">
              <table className="w-full text-sm">
                <thead className="bg-gray-50 text-xs text-gray-600">
                  <tr>
                    <th className="px-2 py-2 text-left" rowSpan={2}>商品</th>
                    <th className="px-2 py-2 text-right" rowSpan={2}>上代</th>
                    <th className="px-2 py-2 text-right" rowSpan={2}>原価</th>
                    {ready.markets.map((m) => (
                      <th key={m.id} className="border-l px-2 py-1 text-center" colSpan={4}>
                        {m.name}（{m.currency}）
                      </th>
                    ))}
                  </tr>
                  <tr>
                    {ready.markets.map((m) => (
                      <FragmentHeads key={m.id} />
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {table.rows.map(({ hub, sheet }) => (
                    <tr key={sheet.code} className="border-t align-top">
                      <td className="px-2 py-2">
                        <div className="font-medium">{hub?.name ?? sheet.name}</div>
                        <div className="text-xs text-gray-500">{sheet.code}</div>
                        {!hub && <div className="text-xs text-red-600">hubにこの品番がありません</div>}
                        {sheet.note && <div className="text-xs text-gray-500">{sheet.note}</div>}
                      </td>
                      <td className="px-2 py-2 text-right">{yen(hub?.retailPrice)}</td>
                      <td className="px-2 py-2 text-right">{yen(hub?.cost)}</td>
                      {ready.markets.map((m) => {
                        const price = sheet.prices[m.id];
                        const jpy = price != null && m.jpyPerUnit != null ? price * m.jpyPerUnit : null;
                        const vsRetail = jpy != null && hub && hub.retailPrice > 0 ? jpy / hub.retailPrice : null;
                        const costRatio = jpy != null && jpy > 0 && hub && hub.cost > 0 ? (hub.cost / jpy) * 100 : null;
                        return (
                          <MarketCells
                            key={m.id}
                            market={m}
                            price={price}
                            jpy={jpy}
                            vsRetail={vsRetail}
                            costRatio={costRatio}
                          />
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>
          <p className="text-xs text-gray-500">
            円換算＝売値×市場シートのレート。上代比＝円換算÷上代（税抜）。原価率＝hubの原価÷円換算（手数料・送料・関税は含めていません）。
          </p>
        </>
      )}
    </div>
  );
}

function FragmentHeads() {
  return (
    <>
      <th className="border-l px-2 py-1 text-right">売値</th>
      <th className="px-2 py-1 text-right">円換算</th>
      <th className="px-2 py-1 text-right">上代比</th>
      <th className="px-2 py-1 text-right">原価率</th>
    </>
  );
}

function MarketCells({
  market,
  price,
  jpy,
  vsRetail,
  costRatio,
}: {
  market: OverseasMarket;
  price: number | null;
  jpy: number | null;
  vsRetail: number | null;
  costRatio: number | null;
}) {
  if (price == null) {
    return (
      <>
        <td className="border-l px-2 py-2 text-right text-gray-300">—</td>
        <td className="px-2 py-2" />
        <td className="px-2 py-2" />
        <td className="px-2 py-2" />
      </>
    );
  }
  return (
    <>
      <td className="border-l px-2 py-2 text-right">
        <div className="font-medium">{formatMoney(price, market.currency)}</div>
        {market.markdowns.map((pct) => (
          <div key={pct} className="text-xs text-gray-500">
            {pct}%OFF {formatMoney(markdownPrice(price, pct), market.currency)}
          </div>
        ))}
      </td>
      <td className="px-2 py-2 text-right">{yen(jpy)}</td>
      <td className="px-2 py-2 text-right">{vsRetail != null ? `${vsRetail.toFixed(2)}倍` : "—"}</td>
      <td className="px-2 py-2 text-right">
        {costRatio != null ? `${costRatio.toFixed(1)}%` : "—"}
      </td>
    </>
  );
}
