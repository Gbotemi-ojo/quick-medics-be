import test from 'node:test';
import assert from 'node:assert/strict';
import { FIXED_DRUG_IMAGES } from '../db/fixedDrugImages';

const BLOCKED_HOSTS = ['lookaside.instagram.com', 'lookaside.fbsbx.com', 'via.placeholder.com'];

test('FIXED_DRUG_IMAGES has unique positive IDs and only valid, non-blocked URLs or empty string', () => {
  assert.ok(FIXED_DRUG_IMAGES.length > 0, 'Should contain verified image updates');
  const seen = new Set<number>();

  for (const item of FIXED_DRUG_IMAGES) {
    assert.ok(Number.isInteger(item.id) && item.id > 0, `Invalid drug ID: ${item.id}`);
    assert.equal(seen.has(item.id), false, `Duplicate drug ID: ${item.id}`);
    seen.add(item.id);

    if (item.imageUrl !== '') {
      const parsed = new URL(item.imageUrl);
      assert.ok(['http:', 'https:'].includes(parsed.protocol), `Bad protocol: ${item.imageUrl}`);
      const host = parsed.hostname.toLowerCase();
      for (const blocked of BLOCKED_HOSTS) {
        assert.notEqual(host, blocked, `Blocked host leaked into fixed images: ${item.imageUrl}`);
      }
    }
  }
});
