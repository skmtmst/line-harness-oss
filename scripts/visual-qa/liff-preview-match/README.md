# お客さまのデザインの予約見本の照合

設定の予約タブは `apps/liff/preview` の隔離文書を読み、公開予約の実部品とCSSを使う。サロン/飲食はWorkerの共用入口、面談はLIFFアプリの `/booking`、イベントは配備用イベント入口。見本は認証・実データを持たず、全API応答はメモリ内。LINE SDKはこの束だけ無操作に置換し、通信・フォーム送信をCSPでも拒否する。

- `reference.tsx` は見本の起動処理を使わず、公開側の入口から独立して描く。応答の架空データだけ共用する。
- `measure.js` は段の順番/DOM数、位置と寸法、色、角丸、書体・文字サイズ、余白を実CSSから読む。
- `check.ego.js` は設定画面のiframeと独立した入口を390pxで比べ、4種類16段を撮影する。スクロールバー/時刻の残り時間以外を許容しない。
- `serve-policy.mjs` は配備用ヘッダーを適用し、同じ管理画面からだけ見本を埋め込めることを手元で確かめる。POSTは405で件数を数える。

## 手元での実行

Node22、依存の導入・共有パッケージbuild後に、共有build-lock経由で `pnpm --filter liff build:preview` と `pnpm --filter liff exec vite build --config vite.preview-qa.config.ts --outDir /tmp/preview-match-reference-assets` を実行する。見本の生成物はweb/public配下へ入り、webのpredev/prebuildでも自動生成される。生成物はGit管理しない。

空きポートを確認して、mock APIを4192、管理画面を4190（NEXT_PUBLIC_API_URL=http://127.0.0.1:4192）、独立した入口の静的配信を4193で起動する。独立した入口はVite devではCSSを読む順が本番と違うため、上記のビルド済みファイルを使う。配備ヘッダーの確認は、リポジトリ直下で `node scripts/visual-qa/liff-preview-match/serve-policy.mjs`（4194）。

ego-browserの同じTaskSpace内で、設定画面の見本 本店を選択し、予約タブを開く。別のタブで `http://127.0.0.1:4193/?kind=salon` を開く。次の定数を `check.ego.js` の前へ付けて `ego-browser nodejs` に渡す。

```js
const SPACE_ID = 46;
const HOST_PAGE = 'p2', REFERENCE_PAGE = 'p3'; // 実際に得たラベル
const OUTPUT = '/絶対パス/撮影先';
const MEASURE_SOURCE = '/リポジトリの絶対パス/scripts/visual-qa/liff-preview-match/measure.js';
```

ブラウザで任意の書き込みを作らないよう、スクリプトはlocalhostの指定ポート以外では停止する。比較画像とmeasurements.jsonは作業のRESULTに結びつける。実際の店に公開メニュー/枠がない場合、これを検証環境の撮影済みと数えない。
