/**
 * 検証環境の写真ごとの安全確認で使う R2 版一致判定（純粋関数）。
 *
 * - 第 1 段階（evaluateInventoryMetadataMatch）:
 *   D1 正本の期待メタデータ（サイズ・MIME・派生キー・review_version）と
 *   現時点の R2 head 結果を照合する。欠落や不一致は必ず安全側（safeToProceed: false）へ倒す。
 * - 第 2 段階（evaluateActionVersionMatch）:
 *   棚卸し時に暗号化成果物へ記録した期待版（etag / size）と
 *   処置直前の R2 head 結果を照合する。欠落や不一致は必ず安全側（safeToProceed: false）へ倒す。
 *
 * 応答オブジェクトには R2 キー・URL などの保存場所を含めない。
 */

function normalizeEtag(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim().replace(/^"|"$/g, '').trim();
  return trimmed.length > 0 ? trimmed : null;
}

function normalizeByteSize(value) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function normalizeMime(value) {
  if (typeof value !== 'string') return null;
  const normalized = value.split(';')[0].trim().toLowerCase();
  return normalized.length > 0 ? normalized : null;
}

function normalizeKey(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * 第 1 段階：D1 期待メタデータ vs 現時点 R2 実体の照合。
 *
 * @param {{
 *   kind: 'original' | 'review' | 'public',
 *   keyState: 'resolved' | 'absent' | 'unresolved',
 *   resolvedKey?: string | null,
 *   expected: {
 *     key?: string | null,
 *     byteSize?: number | null,
 *     contentType?: string | null,
 *     reviewVersion?: number | null,
 *     derivativeSourceVersion?: number | null,
 *   } | null,
 *   actual: {
 *     etag?: string | null,
 *     size?: number | null,
 *     contentType?: string | null,
 *   } | null,
 * }} input
 */
export function evaluateInventoryMetadataMatch(input) {
  const { kind, keyState, resolvedKey, expected, actual } = input;

  if (keyState === 'unresolved') {
    return { status: 'unresolved_key', safeToProceed: false, version: null };
  }

  if (keyState === 'absent') {
    if (kind === 'original') {
      return { status: 'expected_missing', safeToProceed: false, version: null };
    }
    const hasExpectedDerivative = Boolean(
      expected &&
        (normalizeKey(expected.key) !== null ||
          normalizeByteSize(expected.byteSize) !== null ||
          normalizeMime(expected.contentType) !== null ||
          expected.derivativeSourceVersion != null),
    );
    if (hasExpectedDerivative) {
      return { status: 'mismatch', safeToProceed: false, version: null };
    }
    return { status: 'not_applicable', safeToProceed: true, version: null };
  }

  if (actual === null) {
    return { status: 'object_missing', safeToProceed: false, version: null };
  }

  const actualEtag = normalizeEtag(actual?.etag);
  const actualSize = normalizeByteSize(actual?.size);
  if (actualEtag === null || actualSize === null) {
    return { status: 'metadata_missing', safeToProceed: false, version: null };
  }
  const version = { etag: actualEtag, size: actualSize };

  if (!expected) {
    return { status: 'expected_missing', safeToProceed: false, version };
  }

  const expectedKey = normalizeKey(expected.key);
  const expectedSize = normalizeByteSize(expected.byteSize);
  const expectedMime = normalizeMime(expected.contentType);
  const currentKey = normalizeKey(resolvedKey);

  if (kind !== 'original') {
    if (
      !Number.isSafeInteger(expected.reviewVersion) ||
      expected.reviewVersion <= 0 ||
      !Number.isSafeInteger(expected.derivativeSourceVersion) ||
      expected.derivativeSourceVersion <= 0
    ) {
      return { status: 'expected_missing', safeToProceed: false, version };
    }
    if (expected.derivativeSourceVersion !== expected.reviewVersion) {
      return { status: 'mismatch', safeToProceed: false, version };
    }
  }

  if (expectedKey === null || expectedSize === null || expectedMime === null || currentKey === null) {
    return { status: 'expected_missing', safeToProceed: false, version };
  }

  if (expectedKey !== currentKey) {
    return { status: 'mismatch', safeToProceed: false, version };
  }

  if (actualSize !== expectedSize) {
    return { status: 'mismatch', safeToProceed: false, version };
  }

  const actualMime = normalizeMime(actual.contentType);
  if (actualMime === null) {
    return { status: 'metadata_missing', safeToProceed: false, version };
  }
  if (actualMime !== expectedMime) {
    return { status: 'mismatch', safeToProceed: false, version };
  }

  return { status: 'match', safeToProceed: true, version };
}

/**
 * 第 2 段階：棚卸し時期待版（etag / size） vs 処置直前 R2 実体の照合。
 *
 * @param {{
 *   expected: { etag?: string | null, size?: number | null } | null | undefined,
 *   actual: { etag?: string | null, size?: number | null } | null | undefined,
 * }} input
 */
export function evaluateActionVersionMatch(input) {
  const expectedEtag = normalizeEtag(input.expected?.etag);
  const expectedSize = normalizeByteSize(input.expected?.size);
  if (expectedEtag === null || expectedSize === null) {
    return { status: 'expected_version_missing', safeToProceed: false };
  }

  if (input.actual === null) {
    return { status: 'actual_object_missing', safeToProceed: false };
  }

  const actualEtag = normalizeEtag(input.actual?.etag);
  const actualSize = normalizeByteSize(input.actual?.size);
  if (actualEtag === null || actualSize === null) {
    return { status: 'actual_metadata_missing', safeToProceed: false };
  }

  if (actualEtag !== expectedEtag || actualSize !== expectedSize) {
    return { status: 'version_mismatch', safeToProceed: false };
  }

  return { status: 'version_matched', safeToProceed: true };
}
