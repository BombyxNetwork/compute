import assert from 'node:assert/strict';
import test from 'node:test';
import {
  endpointForKind,
  filterAndSortModels,
  formatLatency,
  formatSuccessRate,
} from './catalog.ts';

const sample = [
  {
    name: 'qwen3.5-4b',
    manifest: 'a'.repeat(96),
    kind: 'chat',
    tier: 'official',
    price_in_per_1k: 2000,
    price_out_per_1k: 8000,
    online_providers: 2,
    supports_forbid_plain: true,
    min_median_latency_secs: 6,
  },
  {
    name: 'community-coder',
    manifest: 'b'.repeat(96),
    kind: 'chat',
    tier: 'community',
    price_in_per_1k: 1000,
    price_out_per_1k: 3000,
    online_providers: 1,
    supports_forbid_plain: false,
    min_median_latency_secs: 3,
  },
  {
    name: 'bge-embed',
    manifest: 'c'.repeat(96),
    kind: 'embedding',
    tier: 'official',
    price_in_per_1k: 500,
    online_providers: 1,
    supports_forbid_plain: true,
    min_median_latency_secs: 1,
  },
];

test('filterAndSortModels filters by tier, kind, and privacy and sorts by price or latency', () => {
  const community = filterAndSortModels(sample, { tier: 'community', kind: 'all', privacyOnly: false, sort: 'name' });
  assert.deepEqual(community.map(m => m.name), ['community-coder']);

  const privateOnly = filterAndSortModels(sample, { tier: 'all', kind: 'all', privacyOnly: true, sort: 'latency' });
  assert.deepEqual(privateOnly.map(m => m.name), ['bge-embed', 'qwen3.5-4b']);

  const byPrice = filterAndSortModels(sample, { tier: 'all', kind: 'chat', privacyOnly: false, sort: 'price' });
  assert.deepEqual(byPrice.map(m => m.name), ['community-coder', 'qwen3.5-4b']);
});

test('formatting helpers and endpoint resolution handle null and non-chat kinds', () => {
  assert.equal(formatSuccessRate(null), '—');
  assert.equal(formatSuccessRate(9950), '99.5%');
  assert.equal(formatLatency(null), '—');
  assert.equal(formatLatency(12), '12s');
  assert.equal(formatLatency(125), '2m 5s');
  assert.equal(endpointForKind('embedding'), '/v1/embeddings');
  assert.equal(endpointForKind('rerank'), '/v1/rerank');
  assert.equal(endpointForKind('chat'), '/v1/chat/completions');
});
