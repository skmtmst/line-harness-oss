import type { IndustryStyle, StyleBooking } from '@line-crm/shared';
import { eligible, instant, civilDate } from './style-analytics-core.js';
import { personMetrics } from './style-person-metrics.js';

/** スタッフ・店舗・メニューの権限で絞り済みの、アカウント内の行だけを使う。 */
export async function styleDashboardSidebar(
  db: D1Database,
  account: string,
  style: IndustryStyle,
  rows: StyleBooking[],
  timeZone: string,
  now: number,
  settings: Record<string, number>,
  staffId?: string,
  storeId?: string,
) {
  const today = civilDate(now, timeZone);
  const todayRows = rows.filter(
    (r) =>
      eligible(r) &&
      r.status !== 'no_show' &&
      civilDate(instant(r.startsAt), timeZone) === today,
  );
  const attention = [];
  if (style === 'restaurant') {
    const reservations = todayRows.filter((r) => r.kind === 'restaurant');
    const statements: D1PreparedStatement[] = [];
    const indices = reservations.map((r) => {
      const detail = statements.length;
      statements.push(db.prepare(
        `SELECT allergy_note allergy FROM rt_reservations WHERE id=? AND store_id IN(SELECT id FROM rt_stores WHERE line_account_id=?)`,
      ).bind(r.id, account));
      const fields = r.friendId ? statements.length : null;
      if (r.friendId) statements.push(db.prepare(
        `SELECT k.fixed_key,COALESCE(v.value,v.value_text,v.value_date) value FROM friend_field_values v JOIN friend_fixed_fields k ON k.field_id=v.field_id JOIN friends f ON f.id=v.friend_id WHERE f.line_account_id=? AND f.id=? AND k.fixed_key IN('allergy','anniversary')`,
      ).bind(account, r.friendId));
      return { detail, fields };
    });
    const results: D1Result[] = [];
    for (let offset = 0; offset < statements.length; offset += 80) {
      results.push(...await db.batch(statements.slice(offset, offset + 80)));
    }
    for (const [index, r] of reservations.entries()) {
      const lookup = indices[index]!;
      const detail = results[lookup.detail]?.results[0] as { allergy: string | null } | undefined;
      const fields = lookup.fields === null ? [] : results[lookup.fields]!.results as Array<{ fixed_key: string; value: string | null }>;
      const allergy =
        detail?.allergy ||
        fields.find((f) => f.fixed_key === 'allergy')?.value ||
        null;
      const anniversary = fields.find(
        (f) => f.fixed_key === 'anniversary',
      )?.value;
      const noShowHistory = rows.some(
        (p) =>
          p.personKey === r.personKey &&
          p.status === 'no_show' &&
          instant(p.startsAt) < instant(r.startsAt),
      );
      const isAnniversary =
        !!anniversary && anniversary.slice(5, 10) === today.slice(5);
      if (allergy || isAnniversary || noShowHistory)
        attention.push({
          id: r.id,
          name: r.name,
          friendId: r.friendId,
          startsAt: r.startsAt,
          allergy,
          anniversary: isAnniversary,
          noShowHistory,
        });
    }
  }
  // 待機者は担当未定なので、担当者で絞る場合は除き、他の担当の情報を漏らさない。
  const waitlist =
    style === 'restaurant' && !staffId
      ? (
          await db
            .prepare(
              `SELECT w.id,w.customer_name name,w.starts_at startsAt,w.guest_count partySize,w.status,w.store_id storeId FROM rt_seat_waitlist w JOIN rt_stores s ON s.id=w.store_id WHERE s.line_account_id=? AND (? IS NULL OR s.id=?) AND w.status IN('waiting','invited') ORDER BY w.starts_at,w.created_at,w.id`,
            )
            .bind(account, storeId ?? null, storeId ?? null)
            .all<{
              id: string;
              name: string;
              startsAt: string;
              partySize: number;
              status: string;
              storeId: string;
            }>()
        ).results.filter(
          (w) => civilDate(instant(w.startsAt), timeZone) === today,
        )
      : [];
  const noNextBooking =
    style === 'salon'
      ? personMetrics(
          rows,
          now - 30 * 86400000,
          now,
          now,
          settings,
        ).people.filter((p) => !p.nextBooking)
      : [];
  return { today, attention, waitlist, noNextBooking };
}
