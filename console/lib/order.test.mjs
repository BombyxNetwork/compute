import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GET } from '../app/api/orders/[id]/route.ts';

const id = 'ab'.repeat(48);
const order = { order_id: id, status: 'settled', events: [{ txid: 'cd'.repeat(48) }] };
const lookup = value => GET(new Request('http://localhost'), { params: Promise.resolve({ id: value }) });

test('a public order lookup requires a 48-byte hexadecimal ID', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', () => Response.json(order));
  for (const value of [id.slice(0, 64), id + '00', 'z'.repeat(96)]) {
    assert.equal((await lookup(value)).status, 400);
  }
  assert.equal(fetch.mock.callCount(), 0);
  assert.deepEqual(await (await lookup(id.toUpperCase())).json(), order);
});

test('rejects unrelated orders and malformed transaction links from the indexer', async t => {
  for (const patch of [{ order_id: '00'.repeat(48) }, { order_id: 1 }, { events: [{ txid: id.slice(0, 64) }] }]) {
    const fetch = t.mock.method(globalThis, 'fetch', () => Response.json({ ...order, ...patch }));
    assert.equal((await lookup(id)).status, 502);
    fetch.mock.restore();
  }
});
