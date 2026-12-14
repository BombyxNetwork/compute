'use client';

import { useEffect, useState } from 'react';
import type { Batch } from '@/lib/client';
import { errorMessage } from '@/lib/client';
import { decideReviewed, loadReview, pendingResult, readResultPreview, type Review, type ReviewRequest } from '@/lib/review';

export function BatchReview({ batchId, request, disabled, run, onDecided }: {
  batchId: string; request: ReviewRequest; disabled: boolean;
  run: (label: string, work: () => Promise<void>) => Promise<void>;
  onDecided: (batch: Batch) => Promise<void>;
}) {
  const [review, setReview] = useState<Review | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [confirming, setConfirming] = useState<'accept' | 'dispute' | null>(null);
  const [content, setContent] = useState<{ text: string; truncated: boolean } | null>(null);
  useEffect(() => {
    let stopped = false;
    loadReview(request, batchId).then(value => { if (!stopped) setReview(value); })
      .catch(cause => { if (!stopped) setError(errorMessage(cause)); })
      .finally(() => { if (!stopped) setLoading(false); });
    return () => { stopped = true; };
  }, [batchId, request]);

  async function refresh() {
    setError(''); setNotice(''); setConfirming(null); setContent(null);
    setReview(null);
    setReview(await loadReview(request, batchId));
  }
  async function showContent(download: boolean) {
    const response = await pendingResult(request, `batches/${encodeURIComponent(batchId)}/review/content`);
    if (!response) { setReview(null); setContent(null); setConfirming(null); return; }
    if (!download) { setContent(await readResultPreview(response)); return; }
    const url = URL.createObjectURL(await response.blob());
    const anchor = document.createElement('a');
    anchor.href = url; anchor.download = `${batchId}-review.jsonl`; anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function decide(action: 'accept' | 'dispute') {
    if (!review) return;
    if (confirming !== action) { setConfirming(action); return; }
    void run(action === 'accept' ? 'Confirming acceptance' : 'Confirming dispute', async () => {
      const result = await decideReviewed(request, review, action);
      setConfirming(null); setContent(null);
      if (result.status === 'empty') { setReview(null); setNotice('No result is waiting for acceptance.'); return; }
      if (result.status === 'changed') { setReview(result.review); setNotice('The result changed. Check the updated preview and confirm again.'); return; }
      setReview(null); setNotice(`${action === 'accept' ? 'Acceptance' : 'Dispute'} requested. Refreshing batch progress.`);
      await onDecided(result.batch);
    });
  }
  return <div className="bridge-quote">
    <h3>Pending result</h3>
    {error && <p className="validation" role="alert">{error}</p>}
    {notice && <p className="notice" role="status">{notice}</p>}
    {loading ? <p role="status">Loading review…</p> : !review && !error ? <p role="status">No result is waiting for acceptance.</p> : null}
    <button className="secondary" disabled={disabled || loading} onClick={() => void run('Refreshing review', refresh)}>Refresh review</button>
    {review && <>
      <dl>
        <dt>micro_batch</dt><dd>{review.micro_batch}</dd>
        <dt>lines [start, end)</dt><dd>{review.lines.start} – {review.lines.end}</dd>
        <dt>request_counts</dt><dd>total {review.request_counts.total} / completed {review.request_counts.completed} / failed {review.request_counts.failed}</dd>
        <dt>input_tokens / output_tokens</dt><dd>{review.input_tokens} / {review.output_tokens}</dd>
        <dt>metered (atoms)</dt><dd>{review.metered}</dd>
        <dt>authorized_price (atoms)</dt><dd>{review.authorized_price}</dd>
        <dt>receipt_cumulative (atoms)</dt><dd>{review.receipt_cumulative}</dd>
        <dt>deliver_by (block height)</dt><dd>{review.deliver_by}</dd>
      </dl>
      <div className="bridge-actions">
        <button className="secondary" disabled={disabled} onClick={() => void run('Loading pending results', () => showContent(false))}>View result</button>
        <button className="secondary" disabled={disabled} onClick={() => void run('Downloading pending results', () => showContent(true))}>Download full JSONL</button>
      </div>
      {content && <><pre>{content.text || '(empty result)'}</pre>{content.truncated && <p>Only the first 256 KiB is shown. Download the JSONL for the full result.</p>}</>}
      {confirming === 'accept' && <p>Sign this micro-batch receipt and pay its metered amount. The preview is fetched again before acceptance; changed values require another confirmation.</p>}
      {confirming === 'dispute' && <p>Reject the current micro-batch. The bridge retires this order and monitors for onchain delivery; a dispute can spend the configured deposit. This requires manual-accept mode.</p>}
      <div className="bridge-actions">
        <span>receipt_cumulative: <code>{review.receipt_cumulative}</code> atoms · metered: <code>{review.metered}</code> atoms</span>
        <button className="primary" disabled={disabled} onClick={() => decide('accept')}>{confirming === 'accept' ? 'Confirm acceptance' : 'Accept result'}</button>
        <button className="secondary" disabled={disabled} onClick={() => decide('dispute')}>{confirming === 'dispute' ? 'Confirm dispute' : 'Reject and dispute'}</button>
        {confirming && <button className="secondary" disabled={disabled} onClick={() => setConfirming(null)}>Back</button>}
      </div>
    </>}
  </div>;
}
