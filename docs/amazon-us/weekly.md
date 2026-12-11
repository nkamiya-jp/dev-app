# Amazon USA 週次（/amazon-us）

毎週の手直し（止める・強める・補充する）で Amazon USA の利益を伸ばすためのページ。
利益 = 売上 − Amazon手数料 − 広告費 − 原価（hub の商品の合計原価 ＋ 1個あたりのUS送料）。

**数字はこのリポジトリに置かない**（公開リポジトリ）。CSV はページから取り込み、Turso にだけ入る。

## はじめに一度だけ

1. テーブルを作る: `node --env-file=.env scripts/create_amazon_us_tables.mjs`
2. 最初のCSVを取り込んだら、「ひも付け・設定」で SKU ごとに hub の商品を選ぶ（原価が入る）
3. 同じ画面で 1ドル何円・US送料（1個・円）・補充/過剰の週数を入れる

## 週次テンプレートCSV（UTF-8、1行目が見出し）

週は月曜はじまり。`week_start` にはその週の日付ならどれでもよい（月曜にそろえて入る）。
列がない項目は今の値を残す。空欄の数値は 0（`fees_usd`・`available`・`inbound`・`daily_budget_usd` は空欄のまま）。

### SKU用

```
week_start,sku,asin,title,units_sold,sales_usd,fees_usd,available,inbound,ad_spend_usd,ad_sales_usd,ad_clicks,ad_orders
```

| 列 | 中身 | 取り先（Seller Central US / 広告コンソール US） |
|---|---|---|
| units_sold, sales_usd | その週の注文個数・注文売上 | ビジネスレポート「（子）商品別詳細ページ 売上・トラフィック」 |
| fees_usd | 紹介料＋FBA手数料の合計（分からなければ空欄＝見積もり） | ペイメント → レポートリポジトリ「期間別レポート」 |
| available, inbound | 週末時点の販売可能数・入荷中 | 在庫 → FBA在庫 |
| ad_spend_usd, ad_sales_usd, ad_clicks, ad_orders | 広告費・広告売上（7日）・クリック・注文 | スポンサープロダクト「広告商品」レポート |

### キャンペーン用

```
week_start,campaign,daily_budget_usd,spend_usd,sales_usd,clicks,orders
```

スポンサープロダクト「キャンペーン」レポート（その週）。

## 毎週の流れ

1. Mac の Cowork が月曜の朝に上の数字を集めて CSV を2つ作り、/amazon-us の「CSVを取り込む」で入れる
2. Cowork が「まとめCSV」を落として Drive の `AI/US/amazon/weekly/` に置く
3. Claude Duet の週次レポートがそのCSVを読み、「今週やること」を出す

### Cowork に貼る指示文

```
毎週月曜の朝に、Amazon USA の先週（月曜〜日曜）の数字を hub に入れてください。

1. Seller Central（米国）で次を見る。見るだけで、設定・出品・広告は一切変えない。
   - ビジネスレポート「（子）商品別詳細ページ 売上・トラフィック」先週分：SKUごとの注文個数・注文売上
   - 在庫 → FBA在庫：SKUごとの販売可能数・入荷中
   - ペイメント → レポートリポジトリ「期間別レポート」先週分：SKUごとの紹介料＋FBA手数料の合計（作れなければ空欄）
2. 広告コンソール（米国のアカウント。日本のアカウントではない）で先週分を見る。
   - スポンサープロダクト「広告商品」レポート：SKUごとの広告費・7日間の売上・クリック・注文
   - スポンサープロダクト「キャンペーン」レポート：キャンペーンごとの1日の予算・広告費・売上・クリック・注文
3. hub の /amazon-us の説明どおり、SKU用とキャンペーン用のCSVを作る（UTF-8、見出しは英語のまま、金額はドルの数字だけ）。
   week_start は先週の月曜の日付。
4. hub（https://hub.kamiya-craft.com/amazon-us）を開き「CSVを取り込む」で2つとも入れる。エラーが出たら内容を報告して止まる。
5. 同じページの「まとめCSV」を落とし、Google Drive の「AI/US/amazon/weekly」に置く（ファイル名はそのまま）。
6. メールは送らない。終わったら「取り込み完了、更新した行数」を一行で報告する。
```
