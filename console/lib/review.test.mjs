import assert from 'node:assert/strict';
import { test } from 'node:test';
import { acceptReviewed, decideReviewed, ClientHttpError, loadReview, pendingResult, readResultPreview } from './review.ts';
import { GET } from '../app/api/client/[...path]/route.ts';

const review = {
  object: 'batch.review', batch_id: 'batch-1', order: 'order-1', seq: 7, micro_batch: 2,
  lines: { start: 20, end: 30 }, request_counts: { total: 10, completed: 9, failed: 1 },
  input_tokens: 100, output_tokens: 200, metered: '9007199254740993', authorized_price: '9007199254740999',
  receipt_cumulative: '18446744073709551615', deliver_by: 120, unit: 'atom',
};

test('acceptance re-fetches the preview and only then posts, preserving exact atoms', async () => {
  const calls = [];
  const request = async (path, init) => {
    calls.push([path, init?.method || 'GET']);
    return Response.json(path.endsWith('/accept') ? { id: 'batch-1' } : review);
  };
  assert.equal((await loadReview(request, 'batch-1')).receipt_cumulative, '18446744073709551615');
  calls.length = 0;
  assert.deepEqual(await acceptReviewed(request, review), { status: 'accepted', batch: { id: 'batch-1' } });
  assert.deepEqual(calls, [['batches/batch-1/review', 'GET'], ['batches/batch-1/accept', 'POST']]);
});

test('accept posts exactly the seen preview; a 409 from the bridge becomes a new confirmation', async () => {
  let body;
  const ok = async (path, init) => { if (path.endsWith('/accept')) { body = init.body; return Response.json({ id: 'batch-1' }); } return Response.json(review); };
  await acceptReviewed(ok, review);
  assert.equal(body, '{"order":"order-1","seq":7,"receipt_cumulative":"18446744073709551615","metered":"9007199254740993"}');
  const next = { ...review, seq: 8, micro_batch: 3 };
  let reads = 0;
  const raced = async (path) => {
    if (path.endsWith('/accept')) throw new ClientHttpError(409, 'review changed: the micro-batch under review moved on; fetch the review again');
    return Response.json(reads++ === 0 ? review : next);
  };
  assert.deepEqual(await acceptReviewed(raced, review), { status: 'changed', review: next });
});

test('changed amounts or micro-batch identity require a new confirmation, never POST', async () => {
  for (const changed of [
    { metered: '9007199254740994' }, { receipt_cumulative: '18446744073709551616' },
    { authorized_price: '9007199254741000' }, { seq: 8 }, { micro_batch: 3 }, { deliver_by: 121 },
    { input_tokens: 101 }, { request_counts: { total: 10, completed: 8, failed: 2 } },
  ]) {
    const calls = [];
    const next = { ...review, ...changed };
    const request = async (path, init) => { calls.push(init?.method || 'GET'); return Response.json(next); };
    assert.deepEqual(await acceptReviewed(request, review), { status: 'changed', review: next });
    assert.deepEqual(calls, ['GET']);
  }
});

test('dispute re-fetches the same preview before POST with exactly the four seen fields', async () => {
  const calls = [];
  const request = async (path, init) => {
    calls.push([path, init?.method || 'GET']);
    if (init?.method === 'POST') {
      assert.equal(new Headers(init.headers).get('Content-Type'), 'application/json');
      assert.equal(init.body, '{"order":"order-1","seq":7,"receipt_cumulative":"18446744073709551615","metered":"9007199254740993"}');
      return Response.json({ id: 'batch-1' });
    }
    return Response.json(review);
  };
  assert.deepEqual(await decideReviewed(request, review, 'dispute'), { status: 'disputed', batch: { id: 'batch-1' } });
  assert.deepEqual(calls, [['batches/batch-1/review', 'GET'], ['batches/batch-1/dispute', 'POST']]);
});

test('dispute never POSTs when reviewed amounts or identity change', async () => {
  for (const changed of [
    { metered: '9007199254740994' }, { receipt_cumulative: '18446744073709551616' },
    { authorized_price: '9007199254741000' }, { order: 'order-2' }, { seq: 8 },
  ]) {
    const calls = [];
    const next = { ...review, ...changed };
    const request = async (path, init) => { calls.push([path, init?.method || 'GET']); return Response.json(next); };
    assert.deepEqual(await decideReviewed(request, review, 'dispute'), { status: 'changed', review: next });
    assert.deepEqual(calls, [['batches/batch-1/review', 'GET']]);
  }
});

test('dispute reloads review after 409 and returns changed or empty', async () => {
  for (const next of [{ ...review, metered: '9007199254740994' }, null]) {
    const calls = [];
    let reads = 0;
    const request = async (path, init) => {
      calls.push([path, init?.method || 'GET']);
      if (init?.method === 'POST') throw new ClientHttpError(409, 'review changed: metered amount changed');
      if (reads++ === 0) return Response.json(review);
      if (!next) throw new ClientHttpError(400, 'no result is awaiting review');
      return Response.json(next);
    };
    assert.deepEqual(await decideReviewed(request, review, 'dispute'), next ? { status: 'changed', review: next } : { status: 'empty' });
    assert.deepEqual(calls, [['batches/batch-1/review', 'GET'], ['batches/batch-1/dispute', 'POST'], ['batches/batch-1/review', 'GET']]);
  }
});

test('dispute treats no pending result at GET or POST as empty and propagates other errors', async () => {
  for (const stage of ['GET', 'POST']) {
    const calls = [];
    const request = async (path, init) => {
      const method = init?.method || 'GET';
      calls.push(method);
      if (method === stage) throw new ClientHttpError(400, 'no result is awaiting review');
      return Response.json(review);
    };
    assert.deepEqual(await decideReviewed(request, review, 'dispute'), { status: 'empty' });
    assert.deepEqual(calls, stage === 'GET' ? ['GET'] : ['GET', 'POST']);
    for (const error of [new ClientHttpError(400, 'invalid result'), new ClientHttpError(502, 'gateway unavailable')]) {
      await assert.rejects(decideReviewed(async (path, init) => {
        if ((init?.method || 'GET') === stage) throw error;
        return Response.json(review);
      }, review, 'dispute'), error);
    }
  }
});

test('no pending result is an empty state, while other errors prevent acceptance', async () => {
  const gone = async () => { throw new ClientHttpError(400, 'no result is awaiting review'); };
  assert.equal(await loadReview(gone, 'batch-1'), null);
  assert.deepEqual(await acceptReviewed(gone, review), { status: 'empty' });
  assert.equal(await pendingResult(gone, 'batches/batch-1/review/content'), null);
  for (const error of [new ClientHttpError(400, 'invalid result'), new ClientHttpError(502, 'gateway unavailable')]) {
    await assert.rejects(acceptReviewed(async () => { throw error; }, review), error);
  }
  const calls = [];
  assert.deepEqual(await acceptReviewed(async (path, init) => {
    calls.push(init?.method || 'GET');
    if (init?.method === 'POST') return gone();
    return Response.json(review);
  }, review), { status: 'empty' });
  assert.deepEqual(calls, ['GET', 'POST']);
});

test('review refuses numeric atom fields and mismatched batches', async () => {
  for (const changed of [{ metered: 9007199254740992 }, { batch_id: 'batch-other' }, { unit: 'BOMX' }]) {
    await assert.rejects(loadReview(async () => Response.json({ ...review, ...changed }), 'batch-1'), /invalid review/);
  }
});

test('JSONL preview caps the stream and cancels further reading; small UTF-8 remains exact', async () => {
  let cancelled = false;
  const stream = new ReadableStream({
    start(controller) { controller.enqueue(new TextEncoder().encode('0123456789')); },
    cancel() { cancelled = true; },
  });
  assert.deepEqual(await readResultPreview(new Response(stream), 5), { text: '01234', truncated: true });
  assert.equal(cancelled, true);
  const text = '{"text":"Hello 🌍"}\n';
  assert.deepEqual(await readResultPreview(new Response(text)), { text, truncated: false });
});

test('client proxy allows only the review GET paths and preserves content bytes and 400', async () => {
  const originalFetch = globalThis.fetch;
  const originalBase = process.env.CLIENT_API_URL;
  process.env.CLIENT_API_URL = 'http://127.0.0.1:8090';
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push([String(url), init]);
    return new Response('{"text":"Hello 🌍"}\n', { headers: { 'Content-Type': 'application/jsonl' } });
  };
  const get = path => GET(new Request(`http://localhost:3006/api/client/${path}`, { headers: { Authorization: 'Bearer test-only' } }), { params: Promise.resolve({ path: path.split('/') }) });
  try {
    assert.equal((await get('batches/batch-1/review')).status, 200);
    assert.equal(await (await get('batches/batch-1/review/content')).text(), '{"text":"Hello 🌍"}\n');
    assert.deepEqual(calls.map(([url]) => url), ['http://127.0.0.1:8090/v1/batches/batch-1/review', 'http://127.0.0.1:8090/v1/batches/batch-1/review/content']);
    assert.equal(calls[0][1].redirect, 'error');
    assert.equal((await get('batches/batch-1/review/other')).status, 404);
    globalThis.fetch = async () => Response.json({ error: { message: 'no result is awaiting review' } }, { status: 400 });
    const response = await get('batches/batch-1/review');
    assert.equal(response.status, 400);
    assert.equal((await response.json()).error.message, 'no result is awaiting review');
  } finally {
    globalThis.fetch = originalFetch;
    if (originalBase === undefined) delete process.env.CLIENT_API_URL;
    else process.env.CLIENT_API_URL = originalBase;
  }
});
