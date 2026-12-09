/** LIFFに結び付く店が1つのときだけ、その店の既存の席予約入口を返す。 */
export async function restaurantBookingEntry(db: D1Database, accountId: string, liffId: string): Promise<string | null> {
  const stores = await db.prepare(`SELECT l.token FROM rt_stores s
    LEFT JOIN rt_reservation_links l ON l.store_id=s.id
    WHERE s.line_account_id=? AND s.status='active' LIMIT 2`)
    .bind(accountId).all<{ token: string | null }>();
  if (stores.results.length !== 1 || !stores.results[0]?.token) return null;
  return `/o?${new URLSearchParams({ liffId, page: 'restaurant', token: stores.results[0].token })}`;
}
