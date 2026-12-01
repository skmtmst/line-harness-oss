import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { SQL, FIELDS, counts } from './approval-notifications-staging-readonly.mjs';

test('fixed SQL is the reviewed SELECT-only SQL', () => {
  assert.deepEqual(SQL.map(s => createHash('sha256').update(s).digest('hex')), [
    '467e43839648cb84654944a338f8df1a2bbe79f361e014eea9080e05d5a3e378',
    '5db9842c114248e27d7567eb27bfbd1dcffa31fa27ecc1d54f3fc3f830172c4b',
  ]);
  for (const sql of SQL) {
    assert.match(sql, /^WITH\s/i);
    assert.doesNotMatch(sql.replace(/'[^']*'/g, "''"), /\b(INSERT|UPDATE|DELETE|DROP|ALTER|PRAGMA|REPLACE|CREATE)\b/i);
    assert.equal((sql.match(/;/g) || []).length, 1);
  }
});
test('only numeric counts are emitted, never personal data or account IDs', () => {
  for (const fields of FIELDS) {
    const row = Object.fromEntries(fields.map(field => [field, 1]));
    Object.assign(row, { name: 'private', email: 'private', line_user_id: 'private', body: 'private', metadata: 'private', line_account_id: 'private' });
    assert.deepEqual(counts([row], fields), [Object.fromEntries(fields.map(field => [field, 1]))]);
    assert.throws(() => counts([{ ...row, [fields[0]]: 'private' }], fields));
  }
});

test('classification and anonymous account labels are validated', async () => {
  const { formatRows } = await import('./approval-notifications-staging-readonly.mjs');
  const row = { line_account_id: 'secret-id', role: 'owner', access_level: 'full', has_broadcast_approve: 0, quarantined_notification_count: 2, quarantined_center_visible_count: 1, visible_staff_count: 1, staff_with_read_count: 0, name: 'private' };
  const result = formatRows([row, { ...row, role: 'staff' }], 1);
  assert.equal(result[0].account, 'account_1');
  assert.equal(result[1].account, 'account_1');
  assert.equal(result[0].role, 'owner');
  assert.doesNotMatch(JSON.stringify(result), /secret-id|private/);
  assert.throws(() => formatRows([{ ...row, role: 'private' }], 1));
  const first = { target_scope: 'quarantined_unknown_approval', classification_reason: 'broadcast_not_found', notification_count: 1, center_visible_count: 1, affected_account_count: 1, read_record_count: 0 };
  assert.equal(formatRows([first], 0)[0].classification_reason, 'broadcast_not_found');
  assert.throws(() => formatRows([{ ...first, classification_reason: 'private' }], 0));
});
