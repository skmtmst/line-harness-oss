/*
  開店準備の進み具合（札の数・はじめにやること）が見ている保存の道。
  ここに当たる保存が成功した時だけ、札を「確認中…」にして読み直す。
  受信箱の返信・配信・予約の受付など、進み具合が見ていない保存では札を変えない。
  道を足す時は setup-chip-progress.md の一覧も合わせる。
*/
const SETUP_PROGRESS_PATH_PREFIXES: readonly string[] = [
  /* LINEアカウント：追加・接続確認・稼働と停止・削除・Webhook・予約ページ */
  '/api/line-accounts',
  /* 利用機能・業種（スタイル・初期設定の適用・会員・業種のメニュー） */
  '/api/settings/features',
  '/api/dashboard/style',
  /* 共通の属性：タグ・友だち情報欄 */
  '/api/tags',
  '/api/tag-groups',
  '/api/friend-fields',
  /* 友だち追加：ルール・受け皿とシナリオへの振り分け */
  '/api/friend-add-rules',
  '/api/entry-routes',
  /* シナリオ（テスト送信による最初の1通を含む） */
  '/api/scenarios',
  /* 最初の1通・開店準備の非表示 */
  '/api/getting-started/first-message',
  '/api/getting-started/dismiss',
  /* リッチメニュー */
  '/api/rich-menu-groups',
  '/api/rich-menus',
  /* 飲食店：店舗・卓・メニュー・Googleの接続と営業時間・予約受付時間・予約ページ・予約枠・来店フォロー */
  '/api/restaurant-test/stores',
  '/api/restaurant-test/store-context',
  '/api/restaurant-test/tables',
  '/api/restaurant-test/floors',
  '/api/restaurant-test/menus',
  '/api/restaurant-test/menu',
  '/api/restaurant-test/opening-hours',
  '/api/restaurant-test/google',
  '/api/restaurant-test/reservation-link',
  '/api/restaurant-test/inventory',
  '/api/restaurant-test/inventory-rules',
  '/api/restaurant-test/followups',
  /* サロン・面談：メニュー・担当者・割り当て */
  '/api/booking/admin/menus',
  '/api/booking/admin/staff',
  '/api/booking/admin/staff-menus',
  /* 教室：クラスと開催日時 */
  '/api/events/admin',
  /* EC：ストアの接続・注文を受け取る設定 */
  '/api/ec-commerce/connector',
]

/** この保存が開店準備の進み具合に関わるか。道が分からない合図は、取りこぼさないよう関わるものとして扱う。 */
export function affectsSetupProgress(path: string | null | undefined): boolean {
  if (!path) return true
  return SETUP_PROGRESS_PATH_PREFIXES.some(prefix => path === prefix || path.startsWith(`${prefix}/`))
}
