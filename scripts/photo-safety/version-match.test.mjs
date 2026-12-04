import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import {
  evaluateActionVersionMatch,
  evaluateInventoryMetadataMatch,
} from './version-match.mjs';

test('stage 1 matches original photo when D1 expected metadata and R2 head agree without leaking keys', () => {
  const res = evaluateInventoryMetadataMatch({
    kind: 'original',
    keyState: 'resolved',
    resolvedKey: 'nen-photo-original/secret-path.jpg',
    expected: {
      key: 'nen-photo-original/secret-path.jpg',
      byteSize: 2048,
      contentType: 'image/jpeg',
    },
    actual: {
      etag: '"etag-v1"',
      size: 2048,
      contentType: 'image/jpeg; charset=binary',
    },
  });
  assert.deepEqual(res, {
    status: 'match',
    safeToProceed: true,
    version: { etag: 'etag-v1', size: 2048 },
  });
  assert.equal(JSON.stringify(res).includes('secret-path'), false);
});

test('stage 1 matches derivative only when review_version, key, size and MIME all agree', () => {
  const matched = evaluateInventoryMetadataMatch({
    kind: 'review',
    keyState: 'resolved',
    resolvedKey: 'nen-photo-review/p1-v2.jpg',
    expected: {
      key: 'nen-photo-review/p1-v2.jpg',
      byteSize: 512,
      contentType: 'image/jpeg',
      reviewVersion: 2,
      derivativeSourceVersion: 2,
    },
    actual: { etag: 'rev-etag-2', size: 512, contentType: 'image/jpeg' },
  });
  assert.equal(matched.status, 'match');
  assert.equal(matched.safeToProceed, true);

  const staleDerivative = evaluateInventoryMetadataMatch({
    kind: 'review',
    keyState: 'resolved',
    resolvedKey: 'nen-photo-review/p1-v2.jpg',
    expected: {
      key: 'nen-photo-review/p1-v2.jpg',
      byteSize: 512,
      contentType: 'image/jpeg',
      reviewVersion: 2,
      derivativeSourceVersion: 1,
    },
    actual: { etag: 'rev-etag-1', size: 512, contentType: 'image/jpeg' },
  });
  assert.equal(staleDerivative.status, 'mismatch');
  assert.equal(staleDerivative.safeToProceed, false);
});

test('stage 1 fails closed when expected metadata, key, object, or R2 metadata is missing', () => {
  const missingSize = evaluateInventoryMetadataMatch({
    kind: 'original',
    keyState: 'resolved',
    resolvedKey: 'nen-photo-original/p1.jpg',
    expected: { key: 'nen-photo-original/p1.jpg', byteSize: null, contentType: 'image/jpeg' },
    actual: { etag: 'e1', size: 100, contentType: 'image/jpeg' },
  });
  assert.equal(missingSize.status, 'expected_missing');
  assert.equal(missingSize.safeToProceed, false);

  const missingDerivativeRow = evaluateInventoryMetadataMatch({
    kind: 'public',
    keyState: 'resolved',
    resolvedKey: 'nen-photo-public/p1.jpg',
    expected: null,
    actual: { etag: 'e1', size: 100, contentType: 'image/jpeg' },
  });
  assert.equal(missingDerivativeRow.status, 'expected_missing');
  assert.equal(missingDerivativeRow.safeToProceed, false);

  const unresolved = evaluateInventoryMetadataMatch({
    kind: 'review',
    keyState: 'unresolved',
    expected: null,
    actual: null,
  });
  assert.equal(unresolved.status, 'unresolved_key');
  assert.equal(unresolved.safeToProceed, false);

  const absentOriginal = evaluateInventoryMetadataMatch({
    kind: 'original',
    keyState: 'absent',
    expected: null,
    actual: null,
  });
  assert.equal(absentOriginal.status, 'expected_missing');
  assert.equal(absentOriginal.safeToProceed, false);

  const absentOptionalDerivative = evaluateInventoryMetadataMatch({
    kind: 'public',
    keyState: 'absent',
    expected: null,
    actual: null,
  });
  assert.equal(absentOptionalDerivative.status, 'not_applicable');
  assert.equal(absentOptionalDerivative.safeToProceed, true);

  const missingObject = evaluateInventoryMetadataMatch({
    kind: 'original',
    keyState: 'resolved',
    resolvedKey: 'nen-photo-original/p1.jpg',
    expected: { key: 'nen-photo-original/p1.jpg', byteSize: 100, contentType: 'image/jpeg' },
    actual: null,
  });
  assert.equal(missingObject.status, 'object_missing');
  assert.equal(missingObject.safeToProceed, false);

  const missingR2Etag = evaluateInventoryMetadataMatch({
    kind: 'original',
    keyState: 'resolved',
    resolvedKey: 'nen-photo-original/p1.jpg',
    expected: { key: 'nen-photo-original/p1.jpg', byteSize: 100, contentType: 'image/jpeg' },
    actual: { etag: '', size: 100, contentType: 'image/jpeg' },
  });
  assert.equal(missingR2Etag.status, 'metadata_missing');
  assert.equal(missingR2Etag.safeToProceed, false);

  const missingR2Mime = evaluateInventoryMetadataMatch({
    kind: 'original',
    keyState: 'resolved',
    resolvedKey: 'nen-photo-original/p1.jpg',
    expected: { key: 'nen-photo-original/p1.jpg', byteSize: 100, contentType: 'image/jpeg' },
    actual: { etag: 'e1', size: 100, contentType: null },
  });
  assert.equal(missingR2Mime.status, 'metadata_missing');
  assert.equal(missingR2Mime.safeToProceed, false);
});

test('stage 1 fails closed on key, size, or MIME mismatch', () => {
  const keyMismatch = evaluateInventoryMetadataMatch({
    kind: 'review',
    keyState: 'resolved',
    resolvedKey: 'nen-photo-review/old.jpg',
    expected: {
      key: 'nen-photo-review/new.jpg',
      byteSize: 100,
      contentType: 'image/jpeg',
      reviewVersion: 1,
      derivativeSourceVersion: 1,
    },
    actual: { etag: 'e1', size: 100, contentType: 'image/jpeg' },
  });
  assert.equal(keyMismatch.status, 'mismatch');
  assert.equal(keyMismatch.safeToProceed, false);

  const sizeMismatch = evaluateInventoryMetadataMatch({
    kind: 'original',
    keyState: 'resolved',
    resolvedKey: 'nen-photo-original/p1.jpg',
    expected: { key: 'nen-photo-original/p1.jpg', byteSize: 100, contentType: 'image/jpeg' },
    actual: { etag: 'e1', size: 101, contentType: 'image/jpeg' },
  });
  assert.equal(sizeMismatch.status, 'mismatch');
  assert.equal(sizeMismatch.safeToProceed, false);

  const mimeMismatch = evaluateInventoryMetadataMatch({
    kind: 'original',
    keyState: 'resolved',
    resolvedKey: 'nen-photo-original/p1.jpg',
    expected: { key: 'nen-photo-original/p1.jpg', byteSize: 100, contentType: 'image/jpeg' },
    actual: { etag: 'e1', size: 100, contentType: 'image/png' },
  });
  assert.equal(mimeMismatch.status, 'mismatch');
  assert.equal(mimeMismatch.safeToProceed, false);
});

test('stage 2 permits action only when expected inventory ETag and size match current R2 head', () => {
  assert.deepEqual(
    evaluateActionVersionMatch({
      expected: { etag: '"abc123"', size: 4096 },
      actual: { etag: 'abc123', size: 4096 },
    }),
    { status: 'version_matched', safeToProceed: true },
  );

  // 期待版欠落・不正はすべて安全側で中止
  for (const badExpected of [null, undefined, {}, { etag: '', size: 4096 }, { etag: 'abc123', size: -1 }, { etag: 'abc123', size: 1.5 }]) {
    assert.deepEqual(
      evaluateActionVersionMatch({
        expected: badExpected,
        actual: { etag: 'abc123', size: 4096 },
      }),
      { status: 'expected_version_missing', safeToProceed: false },
    );
  }

  // 処置直前の R2 不在・メタデータ欠落は安全側で中止
  assert.deepEqual(
    evaluateActionVersionMatch({
      expected: { etag: 'abc123', size: 4096 },
      actual: null,
    }),
    { status: 'actual_object_missing', safeToProceed: false },
  );
  assert.deepEqual(
    evaluateActionVersionMatch({
      expected: { etag: 'abc123', size: 4096 },
      actual: { etag: '', size: 4096 },
    }),
    { status: 'actual_metadata_missing', safeToProceed: false },
  );

  // 棚卸し後の差し替え（ETag 不一致 / size 不一致）は安全側で中止
  assert.deepEqual(
    evaluateActionVersionMatch({
      expected: { etag: 'abc123', size: 4096 },
      actual: { etag: 'xyz999', size: 4096 },
    }),
    { status: 'version_mismatch', safeToProceed: false },
  );
  assert.deepEqual(
    evaluateActionVersionMatch({
      expected: { etag: 'abc123', size: 4096 },
      actual: { etag: 'abc123', size: 4097 },
    }),
    { status: 'version_mismatch', safeToProceed: false },
  );
});
