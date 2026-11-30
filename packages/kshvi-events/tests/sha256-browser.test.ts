import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { sha256Hex } from '../src/sha256';
import { canonicalHash, canonicalJson, randomForKey, type SchedulerRandomKey } from '../src/scheduler/weighted-choice';

const EMPTY_SHA256 = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';

const key: SchedulerRandomKey = {
  algorithmVersion: 1,
  seed: 'seed',
  branchId: 'branch',
  snapshotHash: 'snap',
  templateSetVersion: 'templates',
  intervalIndex: 2,
  category: 'logistics',
  targetKey: 'blue/north',
  purpose: 'attempts',
  ordinal: 1,
};

it('браузерный SHA-256 совпадает с node:crypto', () => {
  expect(sha256Hex('')).toBe(EMPTY_SHA256);
  expect(sha256Hex('')).toBe(createHash('sha256').update('').digest('hex'));
  const sample = 'КШВИ';
  expect(sha256Hex(sample)).toBe(createHash('sha256').update(sample).digest('hex'));

  const digest = createHash('sha256').update(canonicalJson(key)).digest();
  const draw = randomForKey(key);
  expect(draw.digest).toBe(digest.toString('hex'));
  expect(draw.value).toBe(Number(digest.readBigUInt64BE(0) >> 11n) / 9_007_199_254_740_992);
  expect(canonicalHash(key)).toBe(digest.toString('hex'));
});

it('модули проведения не импортируют node:crypto', () => {
  for (const path of ['../src/scheduler/weighted-choice.ts', '../src/catalog-manifest.ts', '../src/sha256.ts']) {
    const source = readFileSync(new URL(path, import.meta.url), 'utf8');
    expect(source).not.toContain("from 'node:crypto'");
    expect(source).not.toContain('from "node:crypto"');
  }
});
