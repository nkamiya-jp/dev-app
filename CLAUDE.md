@AGENTS.md

# HUB（社内システム・リポジトリ名 dev-app）作業ガイド

本番: https://hub.kamiya-craft.com ／ リポジトリ: nkamiya-jp/dev-app（main）
スタック: Next.js（改造版。AGENTS.md参照）＋ Prisma 7 + libsql ＋ Turso ＋ Vercel

## 最重要：DBは常に本番
- ローカル開発（localhost）も**本番のTurso DBに直結**している。localhost での書き込み検証は本番データを書き換える。
- データを変更するテストの前に対象をバックアップし、終わったら必ず元に戻す。ユーザーは同時に本番を使っている。
- DB接続には環境変数 `TURSO_DATABASE_URL` / `TURSO_AUTH_TOKEN` が必要（ローカルは `.env`、クラウドセッションは環境のシークレットに設定）。

## デプロイ
- `git push origin main` → Vercel が自動デプロイ。
- 反映確認: `curl -s https://hub.kamiya-craft.com/api/version` のビルドIDが最新コミットSHAと一致するか。
- DB（スキーマ・データ）の変更はデプロイ不要で即時反映される。

## スキーマ変更
- `prisma migrate` は使わない。`scripts/*.mjs`（@libsql/client で生SQL）で ALTER/CREATE し、その後 `npx prisma generate`。
- 実行は `node --env-file=.env scripts/xxx.mjs`。スクリプトは必ず `scripts/` 配下に置く（/tmp からは @libsql/client を解決できない）。
- SQLite は二重引用符が識別子扱い。文字列はシングルクォートかバインド引数で渡す。

## Turso の落とし穴
- 本番（Vercel）では大きな `prisma.$transaction` が **P2028 で落ちる**（ローカルでは通るので気づきにくい）。一括更新は「値が変わる行だけ」「対象を絞る」。
- 書き込み系APIはクライアント側で必ず `res.ok` を確認し、失敗を無言にしない。

## 認証（Googleログイン）
- @kamiya-craft.com のGoogleアカウントのみ（Google側は「内部」アプリ）。実装: `src/lib/auth.ts` / `src/middleware.ts` / `src/app/api/auth/*`。
- Vercel環境変数: `AUTH_SECRET` `GOOGLE_CLIENT_ID` `GOOGLE_CLIENT_SECRET` `ALLOWED_EMAIL_DOMAIN`（個別許可は任意で `ALLOWED_EMAILS`）。未設定なら認証OFF（ロックアウトしない設計）。
- 本番ページはログインが必要なので自動ブラウザ確認はできない。UIはローカル（認証OFF）で検証し、本番はビルドID確認＋ユーザー確認。

## 受注の取り込み（Slack・AI）
- **2026-11-25 から停止中**（NAO判断）。`src/lib/features.ts` の `SLACK_ORDER_IMPORT_ENABLED` が false の間、`/api/slack/events` は何も保存せず200を返し、ボードの「Slackから登録」・確認待ちは非表示。コードとDBの OrderDraft はそのまま残している。
- 受注進捗ボード `/orders/board`。受注の進捗は `Order.stage`（received/production/preparing/shipped/cancelled）。従来の `status` とは API で相互同期。
- Slack #受注 の投稿は `/api/slack/events`（署名検証あり・ログイン不要）で `OrderDraft`（確認待ち）に保存。登録すると投稿に ✅。
- 投稿の明細化は `src/lib/order-parse.ts`（Claude `claude-opus-5-5`・構造化出力）。担当者が確定した「書き方→商品」は `ProductAlias` に記録して次回の読み取りに使う。
- 環境変数: `ANTHROPIC_API_KEY`、`SLACK_SIGNING_SECRET`、`SLACK_BOT_TOKEN`（任意で `SLACK_ORDER_CHANNEL_ID`）。いずれもVercelのみに設定（ローカルには無い）。

## 原価計算
- 正は `src/lib/product-cost.ts` の `calcCostBreakdown`。合計原価 = 制作費＋裁断費＋生地費＋資材費＋梱包資材費＋仕入＋販管費。**内職(workerCost)は含めない**。
- 制作費は固定4工程（口金/貼り/縫製/その他）。書き込みは `/api/products/production-step`（名前でupsert＋重複を畳む）を使う。重複すると制作費が倍になる。
- 仕入品（series=purchase）は 仕入単価＋販管費 のみ。
- 商品の並びは `compareProductOrder`（シリーズ順→シリーズ内sortOrder）を全画面の基準にする。

## OEM（顧客専用の商品）
- 構成は「顧客 ┗ OEM商品」。`Product.ownerContactId` が入っている商品が OEM。商品一覧（既定）・価格表・原価比較には出さず、受注・顧客取扱商品ではその顧客にだけ出す。製造・出荷には普通に乗る。
- 単価 ＝ 原価（制作費・販管費込み。梱包資材は既定で除く）× 倍率、10円単位に切り上げ。倍率は普段の注文量で決めて固定（標準×1.5、500個以上×1.4。設定 `oem-settings`）。ディレクション費・営業費の上乗せはしない。
- リピートが多いので、「この単価で決定」で `Product.oemPrice` と依頼主の顧客別価格に入れ、以後の受注はその単価で入る。決めた時の原価を控え、粗利率が下限（25%）を下回ったら顧客画面・商品画面で知らせる。
- 計算は `src/lib/oem.ts`、サーバー側は `src/lib/oem-server.ts`。

## PWA
- `public/sw.js` の `CACHE_NAME`（crm-vN）を上げると、有効化時に開いているタブを自動リロードして最新版を配る。UIを大きく変えたら上げる。
- localhost でもSWが古いバンドルを掴むことがある。検証時はSW解除＋キャッシュ削除してから確認する。

## 経営ボード（社長ページ）
- 社長ページ上部の「経営ボード」（今日・ロードマップ・PJT・タスク・予定）。もとは claude.ai のアーティファクト「神谷商会 経営ボード」で、データの形はそのまま移した。
- データは `CeoDoc` テーブル（collection＋docId＋JSON）。コレクション名は `src/lib/ceo/store.ts` の `CEO_COLLECTIONS`。テーブルは `ensureCeoTables()` が初回に作る（`scripts/ceo/add_ceo_tables.mjs` でも作れる）。予定だけは会社カレンダー（`CompanyEvent`、公開範囲「社長のみ」）に入れる。
- API は `/api/ceo/*`（board / docs/[collection]/[id] / events / import）。必ず `denyUnlessCeo` を通す：ログイン中の社長、または `Authorization: Bearer <CEO_API_TOKEN>`（Vercel の環境変数。未設定ならこの経路は閉じる。Claude（Duet）から書き込むためのもの）。
- 取り込みは画面の「データ取り込み」か `POST /api/ceo/import`。同じ id は上書き・変化なしは飛ばす・予定は同じ日＋同じタイトルを飛ばすので、何度流してもよい。
- このリポジトリは公開なので、経営ボードの中身（取り込み用JSONなど）は絶対にコミットしない。
