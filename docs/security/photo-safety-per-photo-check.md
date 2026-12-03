> 文書：検証環境の写真ごとの安全確認（設計書）｜区分：設計案（レビュー待ち）｜最終確認：2026-12-04（日本時間）

# 検証環境の写真ごとの安全確認口（設計書）

## 1. 目的と位置づけ

安全確認の記録（`media_file_scans`）が「ちょうど 1 件かつ `clean` 1 件」になっていない古い投稿写真について、写真ごとの状態と R2 実体の版・存在を照合するための **検証環境専用の読み取り口** を設計する。

- **#338 の固定件数 API とは分離する**：#338（`/internal/staging-counts/*`）は「整数件数のみを返し、行や ID は一切返さない」境界を維持する。写真ごとの確認は目的と扱う情報が異なるため、独立した別の口・別の認証鍵で設計する。
- **従来の D1 API 読み取り鍵は使わない・復活させない**：Cloudflare の D1 API トークンは同一アカウント内の DB 1 つに権限を絞れず、本番 D1 に到達し得るため使用しない（`PHOTO_INVENTORY_D1_READ_TOKEN` 等の D1 読み取り鍵は復活させない）。
- **設計レビュー完了まで実装・workflow 実行は行わない**：本書は設計レビュー用の正本であり、検証専用の口の実装、PR #314 の workflow 書き換え、workflow の起動はすべて本設計書のレビュー通過後に別工程で実施する。

## 2. 検証専用の口の仕様（案）

### 入口と環境制限

- エンドポイント：`GET https://stg-api.musubo.jp/internal/staging-photo-safety/unverified`
- 環境境界（認証より前に判定し、1 つでも不一致なら 404 を返す）：
  - `DEPLOY_ENV === 'staging'`
  - `WORKER_NAME === 'nen-line-stg'`
  - `D1_DATABASE_ID === '00bd7aca-950b-4d67-b865-fd7427b9c43f'`（検証 D1）
  - `MEDIA_R2_BUCKET_NAME === 'nen-line-stg-images'`（検証 R2）
- 本番設定（`apps/worker/wrangler.toml`）には専用の認証鍵を設定せず、環境判定により本番では常に 404 で閉じる。
- メソッドは `GET` のみ。任意の SQL、クエリ文字列、リクエスト本文はすべて拒否（404）する。件数が上限を超える場合の分割取得が必要になっても、固定件数ページング用の検証済みカーソル以外はいかなる検索条件も受け付けない。

### 認証と鍵の要件

- 認証方式：`Authorization: Bearer <STAGING_PHOTO_CHECK_TOKEN>`
- 鍵の分離：#338 の `STAGING_COUNT_TOKEN` とは **別の専用 Secret** を使う（Worker secret と GitHub `staging` environment secret に同一値を登録）。
- 鍵の強度検査（起動時・要求時・クライアント実行前の 3 段階で必須）：
  - 32 文字以上、前後空白なし、空白・制御文字を含まないランダム文字列であること。
  - 未設定・32 文字未満・不正形式の場合は D1 にも R2 にも一切触れず必ず拒否する（要求時は 503、起動・設定検証およびクライアントスクリプトはエラー終了）。
  - 比較は SHA-256 ダイジェストの定数時間比較を行う。
- 応答ヘッダ：`Cache-Control: no-store`。クライアント側は `redirect: 'error'` で転送を禁止する。

### 取得する固定の写真情報だけ（読み取り専用）

- Worker 内の SQL はコードに固定した単一の `SELECT` のみとし、`DB.prepare(...).all()` だけを使用する（`INSERT` / `UPDATE` / `DELETE` / `exec` / `batch` は禁止）。
- 抽出対象は「`media_file_scans`（`subject_kind = 'photo'`、同一 `line_account_id`）の件数がちょうど 1 件かつ `clean = 1`・`pending = 0`・`rejected/quarantined = 0` を満たさない写真」に固定する。
- DB から読む列は再確認に必要な最小限のみとする：
  - 写真 ID（`id`）
  - スキャン状態の内訳件数（`scans`, `clean`, `pending`, `blocked`）
  - R2 照合用のキー候補（`r2_key`, `review_r2_key`, `public_r2_key`、および旧形式 URL から安全に抽出した相対キー）
- **投稿者情報・友だち情報・氏名・連絡先・メッセージ本文・コメント等の顧客個人情報は SQL で取得しない。**

## 3. R2 の版と存在の照合方式

### 第一案（推奨）：検証 Worker 内での `IMAGES.head()` 完結型

検証 Worker にバインドされた検証専用 R2 バケット（`IMAGES` = `nen-line-stg-images`）に対し、Worker 自身が `IMAGES.head(key)` のみを実行して存在と版を照合する。

1. **対照オブジェクト（コントロールキー）の確認**：最初に `PHOTO_INVENTORY_R2_CONTROL_KEY`（検証バケットに置いた既知の確認用オブジェクト）へ `IMAGES.head()` を行い、取得できなければ R2 参照系の異常とみなして処理を中断（503・fail-closed）する。これにより「接続障害をオブジェクト不在と誤認する事故」を防ぐ。
2. **写真ごとの版・存在照合**：対象写真ごとに `original` / `review` / `public` の 3 種別について `IMAGES.head(key)` だけを実行する（画像本体の `get` や書き込み `put`/`delete` は一切使わない）。
   - 実体あり：`{ exists: true, etag, size }`
   - キーはあるが R2 上に不在：`{ exists: false }`
   - キー未設定だが旧形式 URL のみ存在し安全にキー抽出できない：`{ unresolved: true }`
   - キー・URL ともに未設定：`null`
3. **保存場所（R2 キー・URL）を応答へ出さない**：R2 の照合を Worker 内で完結させることで、応答 JSON に `r2_key`・`review_r2_key`・`public_r2_key`・`review_image_url`・`public_image_url` の生パスを含めずに済む。返すのは `id`・スキャン件数内訳・種別ごとの版/存在結果（`versions`）のみとする。
4. **R2 S3 読み取り鍵の不要化**：GitHub Actions 側に R2 の S3 資格情報（`AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` 等）を登録する必要がなくなり、権限の露出面を最小化できる。

## 4. ログと平文成果物に残さないルール

- **Worker ログ**：共通ロガーに固定コード（例：`staging_photo_check.unverified`）、実行日時、HTTP ステータス、対象件数（整数）のみを記録する。写真 ID・R2 キー・URL・ETag・Bearer 鍵・DB/R2 の生エラー文言は一切出力しない。
- **GitHub Actions ログ・Step Summary**：標準出力および Step Summary に出すのは件数（例：`{ "count": N }`）と成否のみとする。写真 ID・保存場所（R2 キー／URL）・ETag・復号内容・秘密値は一切出力しない。
- **平文成果物の禁止**：クライアントスクリプトは応答をメモリ上で直接暗号化し、平文 JSON をファイルへ保存しない・Artifact にアップロードしない。暗号化後のバイナリのみ `0600` 権限で一時領域へ書き出してアップロードする。

## 5. 取得の権限・保存期間・暗号化した成果物の扱い

### 取得・実行権限

- **workflow 起動条件**：`workflow_dispatch` の手動起動のみ許可し、`github.repository == 'skmtmst/musubo'` かつ `github.ref == 'refs/heads/codex/development'` に限定する。`permissions: { contents: read }` の最小権限で実行し、`persist-credentials: false` とする。
- **実行・閲覧できる人**：GitHub の `staging` environment（オーナーおよび共同開発者の承認・管理対象）に紐づけ、Artifact のダウンロード権限もリポジトリの権限者に限定する。

### 暗号化した成果物の扱い

- **暗号方式**：AES-256-GCM（32 バイト専用鍵 `PHOTO_INVENTORY_ENCRYPTION_KEY`、実行ごとにランダム生成する 12 バイト IV、16 バイト認証タグ）で暗号化した単一ファイル（`photo-inventory.enc`）をアップロードする。
- **鍵の管理**：`PHOTO_INVENTORY_ENCRYPTION_KEY` は GitHub `staging` environment secret と復号権限者の安全な秘密保管庫だけで管理し、リポジトリ・Issue・PR・Slack・ログには一切書かない。
- **復号手順**：復号スクリプト（`scripts/photo-safety/decrypt-inventory.mjs`）は権限者の手元端末でのみ実行し、鍵は標準入力から渡してシェル履歴に残さない。復号した内容（写真 ID 等）を Issue・PR・Slack・平文ファイルへ転記しない。

### 保存期間と破棄

- **GitHub Actions Artifact**：`retention-days: 7` を上限として自動削除する。再確認作業が完了した時点で手動削除することを原則とする。
- **手元端末の一時復号データ**：再確認作業の終了後、当日中（作業完了直後）に手元端末から削除する。
- **専用口と鍵の閉鎖**：対象写真の再確認と処置が完了したら、Worker Secret と GitHub staging Secret から `STAGING_PHOTO_CHECK_TOKEN`（および不要になった `PHOTO_INVENTORY_ENCRYPTION_KEY` / `PHOTO_INVENTORY_R2_CONTROL_KEY`）を削除して口を閉じる。

## 6. 実装時に必須とする自動検査と配備後確認

本設計書のレビュー承認後、実装 PR では以下を自動試験で必ず検証する（守りを外すと試験が落ちることを確認する）：

1. 鍵の未設定・32 文字未満・空白入りが起動時・要求時・クライアント実行前で拒否され、D1・R2 に一切到達しないこと。
2. `DEPLOY_ENV !== 'staging'`・検証以外の D1 ID・検証以外の R2 バケット名で 404 となり、D1・R2 に到達しないこと。
3. 固定 `SELECT` と `IMAGES.head()` だけを使い、D1 書き込み・R2 `get`/`put`/`delete` を一切呼ばないこと。
4. コントロールオブジェクト不在時に fail-closed（503）で止まること。
5. Worker ログ・クライアント標準出力/エラー・Step Summary に写真 ID・R2 キー・URL・認証鍵が一切出ないこと。
6. `wrangler.staging.toml` の `DB` と `IMAGES` の実バインディングが検証専用であり、本番 `wrangler.toml` と異なること。

配備後の実バインディング確認手順（workflow 起動前に毎回実施）：

```sh
corepack pnpm exec wrangler versions view <version-id> --config apps/worker/wrangler.staging.toml
```

出力された実配備バインディングで `DB` の `database_id` が `00bd7aca-950b-4d67-b865-fd7427b9c43f`、`IMAGES` の `bucket_name` が `nen-line-stg-images` であることを確認し、取得できない・異なる場合は workflow を起動せず中止する。

## 7. 実施順序（ゲート）

1. **本 PR（設計書のみ）**：本設計書をレビューに提出する。コード変更・migration・workflow 実行は行わない。
2. **別 PR（専用口の実装）**：本設計書の承認後に検証専用口・クライアント・自動試験を実装する。
3. **検証配備と実バインディング確認**：検証 Worker へ配備し、`wrangler versions view` で D1・R2 バインディングを実測確認する。
4. **PR #314 workflow の更新と実行**：D1 API 鍵を完全に外し、検証専用口を呼ぶ形へ差し替えたうえで、承認のもと 1 回だけ起動する。
