import type { Batch } from './client';

export type Review = {
  object: 'batch.review'; batch_id: string; order: string; seq: number; micro_batch: number;
  lines: { start: number; end: number }; request_counts: { total: number; completed: number; failed: number };
  input_tokens: number; output_tokens: number; metered: string; authorized_price: string;
  receipt_cumulative: string; deliver_by: number; unit: 'atom';
};
export type ReviewRequest = (path: string, init?: RequestInit) => Promise<Response>;
export class ClientHttpError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}
export async function pendingResult(request: ReviewRequest, path: string, init?: RequestInit) {
  try { return await request(path, init); }
  catch (error) {
    if (error instanceof ClientHttpError && error.status === 400 && error.message === 'no result is awaiting review') return null;
    throw error;
  }
}
export async function loadReview(request: ReviewRequest, batchId: string): Promise<Review | null> {
  const response = await pendingResult(request, `batches/${encodeURIComponent(batchId)}/review`);
  if (!response) return null;
  const review: Review = await response.json();
  if (review.batch_id !== batchId || review.unit !== 'atom' ||
      [review.metered, review.authorized_price, review.receipt_cumulative].some(value => typeof value !== 'string' || !/^\d+$/.test(value))) {
    throw new Error('The bridge returned an invalid review or atom amount.');
  }
  return review;
}
export function sameReview(a: Review, b: Review) {
  return a.batch_id === b.batch_id && a.order === b.order && a.seq === b.seq && a.micro_batch === b.micro_batch &&
    a.lines.start === b.lines.start && a.lines.end === b.lines.end &&
    a.request_counts.total === b.request_counts.total && a.request_counts.completed === b.request_counts.completed && a.request_counts.failed === b.request_counts.failed &&
    a.input_tokens === b.input_tokens && a.output_tokens === b.output_tokens && a.deliver_by === b.deliver_by &&
    a.metered === b.metered && a.authorized_price === b.authorized_price && a.receipt_cumulative === b.receipt_cumulative;
}
export async function decideReviewed(request: ReviewRequest, expected: Review, action: 'accept' | 'dispute') {
  const review = await loadReview(request, expected.batch_id);
  if (!review) return { status: 'empty' as const };
  if (!sameReview(expected, review)) return { status: 'changed' as const, review };
  let response: Response | null;
  try {
    response = await pendingResult(request, `batches/${encodeURIComponent(expected.batch_id)}/${action}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ order: review.order, seq: review.seq, receipt_cumulative: review.receipt_cumulative, metered: review.metered }),
    });
  } catch (error) {
    if (!(error instanceof ClientHttpError && error.status === 409)) throw error;
    const latest = await loadReview(request, expected.batch_id);
    return latest ? { status: 'changed' as const, review: latest } : { status: 'empty' as const };
  }
  if (!response) return { status: 'empty' as const };
  return { status: action === 'accept' ? 'accepted' as const : 'disputed' as const, batch: await response.json() as Batch };
}
export function acceptReviewed(request: ReviewRequest, expected: Review) {
  return decideReviewed(request, expected, 'accept');
}

export async function readResultPreview(response: Response, limit = 256 * 1024) {
  const reader = response.body?.getReader();
  if (!reader) return { text: '', truncated: false };
  const decoder = new TextDecoder();
  let text = '', size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return { text: text + decoder.decode(), truncated: false };
      const take = Math.min(value.length, limit - size);
      text += decoder.decode(value.subarray(0, take), { stream: true });
      size += take;
      if (size === limit) { await reader.cancel(); return { text: text + decoder.decode(), truncated: true }; }
    }
  } finally { reader.releaseLock(); }
}
