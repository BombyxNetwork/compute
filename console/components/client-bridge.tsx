'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { type Batch, type BatchList, type Billing, type ClientFile, type Model, type Quote, atomsToBomx, closeOrder, errorMessage } from '@/lib/client';
import { endpointForKind } from '@/lib/catalog';
import { Gateway } from './gateway';
import { clientPath, loopbackOrigin } from '@/lib/bridge.mjs';
import { sites, setup } from '@/lib/sites';
import { ClientHttpError } from '@/lib/review';
import { BatchReview } from './batch-review';

export function ClientBridge({ proxy }: { proxy: boolean }) {
  const storage = proxy ? 'bombyx-proxy' : 'bombyx-bridge';
  const [bridge, setBridge] = useState('http://127.0.0.1:8090');
  const [keyInput, setKeyInput] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [models, setModels] = useState<Model[]>([]);
  const [files, setFiles] = useState<ClientFile[]>([]);
  const [fileId, setFileId] = useState('');
  const [quote, setQuote] = useState<Quote | null>(null);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [batch, setBatch] = useState<Batch | null>(null);
  const [billing, setBilling] = useState<Billing | null>(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [action, setAction] = useState<'cancel' | null>(null);
  const [preview, setPreview] = useState('');
  const [forbidPlain, setForbidPlain] = useState(false);
  const activeKey = useRef('');

  useEffect(() => {
    const saved = sessionStorage.getItem(storage);
    if (saved) {
      const { url, key } = JSON.parse(saved);
      setBridge(url);
      setKeyInput(key);
    }
  }, [storage]);

  const request = useCallback(async (path: string, init: RequestInit = {}, key = apiKey) => {
    const [route, query] = path.split('?');
    const target = clientPath(init.method || 'GET', route, new URLSearchParams(query));
    if (!target) throw new Error('Unsupported client API route.');
    const origin = loopbackOrigin(bridge);
    if (!proxy && !origin) throw new Error('Enter a loopback bridge URL such as http://127.0.0.1:8090.');
    const headers = new Headers(init.headers);
    headers.set('Authorization', `Bearer ${key}`);
    if (typeof init.body === 'string') headers.set('Content-Type', 'application/json');
    const url = proxy ? `/api/client/${target}` : `${origin}/v1/${target}`;
    let response: Response;
    try {
      response = await fetch(url, { ...init, headers, cache: 'no-store', credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(60000) });
    } catch {
      throw new Error('Cannot reach the bridge. Check the URL, run bombyx-client serve and allow local network access. Refresh batches before retrying a submission.');
    }
    if (response.status === 429) throw new ClientHttpError(429, 'Too many requests. Wait a minute before trying again.');
    if (!response.ok) {
      const data = await response.json().catch(() => null);
      throw new ClientHttpError(response.status, data?.error?.message || `Client bridge returned HTTP ${response.status}.`);
    }
    return response;
  }, [apiKey, bridge, proxy]);

  async function run(label: string, work: () => Promise<void>) {
    if (busy) return;
    setBusy(label); setError(''); setNotice('');
    try { await work(); } catch (cause) { setError(errorMessage(cause)); } finally { setBusy(''); }
  }
  async function getBatches(after?: string, key = apiKey) {
    const data: BatchList = await (await request(`batches?limit=20${after ? `&after=${encodeURIComponent(after)}` : ''}`, {}, key)).json();
    setBatches(old => after ? [...old, ...data.data] : data.data);
    setCursor(data.has_more ? data.last_id || data.data.at(-1)?.id || null : null);
  }
  async function getBilling() { setBilling(await (await request('billing')).json()); }
  async function handleCloseOrder(order: string) {
    if (!window.confirm('Close this order? The bridge stops using it, closes it at the latest receipt and refunds the rest after the challenge period.')) return;
    await run('Closing order', async () => {
      await closeOrder(request, order);
      await getBilling();
    });
  }
  async function connect(event: React.FormEvent) {
    event.preventDefault();
    await run('Connecting', async () => {
      const key = keyInput.trim();
      if (!key.startsWith('bx-') || /\s/.test(key)) throw new Error('Enter the bx- key from bombyx-client keys create.');
      const modelData = await (await request('models', {}, key)).json();
      const [fileData, billingData, batchData] = await Promise.all([
        request('files', {}, key).then(r => r.json()),
        request('billing', {}, key).then(r => r.json()), request('batches?limit=20', {}, key).then(r => r.json()),
      ]);
      sessionStorage.setItem(storage, JSON.stringify({ url: bridge, key }));
      activeKey.current = key; setApiKey(key); setKeyInput(''); setModels(modelData.data); setFiles(fileData.data);
      setBilling(billingData); setBatches(batchData.data); setCursor(batchData.has_more ? batchData.last_id || batchData.data.at(-1)?.id || null : null);
      setNotice('Connected to your local client bridge.');
    });
  }
  function disconnect() {
    sessionStorage.removeItem(storage);
    activeKey.current = ''; setApiKey(''); setKeyInput(''); setModels([]); setFiles([]); setFileId(''); setQuote(null); setBatch(null); setBatches([]); setBilling(null); setCursor(null); setPreview(''); setAction(null); setError(''); setNotice('Disconnected. The API key has been cleared from this workspace.');
  }
  const selectedId = batch?.id;
  const activeBatch = batch && !['completed', 'failed', 'cancelled'].includes(batch.status);
  useEffect(() => {
    if (!apiKey || !selectedId || !activeBatch || busy) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const next: Batch = await (await request(`batches/${encodeURIComponent(selectedId)}`)).json();
        if (!stopped && activeKey.current === apiKey) {
          setBatch(next); setBatches(old => old.map(item => item.id === next.id ? next : item));
          if (['completed', 'failed', 'cancelled'].includes(next.status)) {
            const nextBilling: Billing = await (await request('billing')).json();
            if (activeKey.current === apiKey) setBilling(nextBilling);
          }
        }
      } catch (cause) { if (!stopped) {
          setError(errorMessage(cause));
          timer = setTimeout(poll, cause instanceof ClientHttpError && cause.status === 429 ? 60000 : 30000);
        }
        return;
      }
      if (!stopped) timer = setTimeout(poll, 3000);
    };
    timer = setTimeout(poll, 3000);
    return () => { stopped = true; clearTimeout(timer); };
  }, [apiKey, selectedId, activeBatch, busy, request]);

  async function uploadFile(file: File | undefined) {
    if (!file) return;
    await run('Uploading', async () => {
      if (file.size > 128 * 1024 * 1024) throw new Error('The client bridge accepts files up to 128 MiB.');
      const form = new FormData(); form.set('purpose', 'batch'); form.set('file', file);
      const result: ClientFile = await (await request('files', { method: 'POST', body: form })).json();
      setFiles(old => [result, ...old.filter(item => item.id !== result.id)]); setFileId(result.id); setQuote(null);
      setNotice(`Uploaded ${result.filename}. Request a quote before submitting.`);
    });
  }
  async function downloadFile(id: string) {
    await run('Downloading', async () => {
      const response = await request(`files/${encodeURIComponent(id)}/content`);
      const blob = await response.blob();
      const url = URL.createObjectURL(blob); const anchor = document.createElement('a');
      anchor.href = url; anchor.download = `${id}.jsonl`; anchor.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
      setPreview(blob.size <= 2 * 1024 * 1024 ? await blob.text() : 'Downloaded. Files larger than 2 MiB are not previewed in this page.');
    });
  }
  const disabled = Boolean(busy);
  return <div className="bridge-workspace">
    <div className="page-heading compact"><div><p className="eyebrow">Client bridge</p><h1>Run a batch.</h1><p>Upload OpenAI Batch JSONL, review the quote, and follow delivery and settlement.</p></div>{apiKey && <button className="secondary" disabled={disabled} onClick={disconnect}>Disconnect</button>}</div>
    {busy && <p className="notice" role="status">{busy}…</p>}{notice && <p className="notice" role="status">{notice}</p>}{error && <p className="validation" role="alert">{error}</p>}
    {!apiKey ? <>
      <section className="panel bridge-section">
        <h2>Connect your local client</h2>
        <p>{proxy ? 'This self-hosted console forwards requests to its configured local bridge.' : 'Your browser connects directly to the bridge on this computer.'} Settings stay in this tab until you disconnect or close it.</p>
        <form className="bridge-connect" onSubmit={connect}>
          {!proxy && <><label htmlFor="bridge-url">Bridge URL</label>
            <input id="bridge-url" type="url" disabled={disabled} required value={bridge} onChange={event => { setBridge(event.target.value); setKeyInput(''); }}/></>}
          <label htmlFor="client-api-key">Local API key</label>
          <input id="client-api-key" type="password" autoComplete="off" disabled={disabled} value={keyInput} onChange={event => setKeyInput(event.target.value)} required placeholder="bx-…"/>
          <button className="primary" disabled={disabled}>{busy || 'Connect'}</button>
          <button type="button" className="secondary" disabled={disabled} onClick={disconnect}>Clear key</button>
        </form>
        <details open={Boolean(error)}>
          <summary>Set up bombyx-client</summary>
          <p><a className="text-link" href={`${sites.docs}/guides/ai-service-customer`}>Install the client and prepare your wallet</a>. Use your own node, RPC cookie and wallet file. The command resolves {sites.gatewayEndpoint} with dig. Review the BOMX limits before starting.</p>
          <pre>{setup}</pre>
        </details>
      </section>
      <Gateway/>
    </> : <>
      <div className="connection-banner"><span className="connection-mark"/><p><strong>Client bridge connected.</strong> Submission can open a funded order and authorize paid computation. All monetary values below are decimal atom strings.</p></div>
      <section className="panel bridge-section"><h2>1. Upload and quote</h2><p>Use one request per line with <code>custom_id</code>, <code>method: POST</code>, <code>url: /v1/chat/completions</code>, and <code>body.model/messages</code>. The bridge validates the file and quotes against the model manifest.</p>
        <details><summary>Available models and example input</summary>{models.length ? models.map(model => <div key={model.id}><strong>{model.id}</strong><pre>{JSON.stringify({ custom_id: 'request-1', method: 'POST', url: '/v1/chat/completions', body: { model: model.id, messages: [{ role: 'user', content: 'Hello' }] } })}</pre><details><summary>Model details</summary><pre>{JSON.stringify(model, null, 2)}</pre></details></div>) : <p>No models are available from the gateway.</p>}</details>
        <div className="bridge-actions"><input type="file" accept=".jsonl,.txt,application/jsonl" aria-label="Upload OpenAI batch JSONL" disabled={disabled} onChange={event => { void uploadFile(event.target.files?.[0]); event.target.value = ''; }}/><button className="secondary" disabled={disabled} onClick={() => void run('Refreshing files', async () => setFiles((await (await request('files')).json()).data))}>Refresh files</button></div>
        <label htmlFor="client-input-file">Uploaded input file</label><select id="client-input-file" value={fileId} disabled={disabled} onChange={event => { setFileId(event.target.value); setQuote(null); }}><option value="">Select a batch input file</option>{files.filter(file => file.purpose === 'batch').map(file => <option key={file.id} value={file.id}>{file.filename} · {file.bytes} bytes · {file.id}</option>)}</select>
        <div className="bridge-actions"><button className="secondary" disabled={disabled || !fileId} onClick={() => void downloadFile(fileId)}>Download input</button><button className="primary" disabled={disabled || !fileId} onClick={() => void run('Quoting', async () => { setQuote(null); setQuote(await (await request('quotes', { method: 'POST', body: JSON.stringify({ input_file_id: fileId }) })).json()); })}>Get quote</button></div>
        {quote && <div className="bridge-quote"><h3>2. Review and submit</h3><dl><dt>Model</dt><dd>{quote.model}</dd><dt>Manifest</dt><dd><code>{quote.manifest}</code></dd><dt>Requests / micro-batches</dt><dd>{quote.lines} / {quote.micro_batches}</dd><dt>Input / maximum output tokens</dt><dd>{quote.input_tokens} / {quote.max_output_tokens}</dd><dt>Quoted maximum</dt><dd>{quote.max_price} atoms</dd></dl><label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', marginBottom: '0.75rem' }}><input type="checkbox" checked={forbidPlain} disabled={disabled} onChange={e => setForbidPlain(e.target.checked)}/>Forbid plain shares (require local ZK proof on provider)</label><p>Submitting authorizes paid work up to this quoted maximum. The client also enforces its configured spending limit.</p><button className="primary" disabled={disabled} onClick={() => void run('Submitting', async () => {
          const matchedModel = models.find(m => m.id === quote.model);
          const kind = (matchedModel?.bombyx as { kind?: string } | undefined)?.kind;
          const endpoint = endpointForKind(kind);
          const metadata: Record<string, string> = { max_price: atomsToBomx(quote.max_price) };
          if (forbidPlain) metadata.plain_shares = 'forbid';
          const result: Batch = await (await request('batches', { method: 'POST', body: JSON.stringify({ input_file_id: fileId, endpoint, completion_window: '24h', metadata }) })).json();
          setBatch(result); setBatches(old => [result, ...old.filter(item => item.id !== result.id)]); setQuote(null); setAction(null); setPreview(''); setNotice(`Submitted ${result.id}.`);
        })}>Submit paid batch</button></div>}
      </section>
      <section className="panel"><div className="panel-heading"><h2>Batch progress</h2><button disabled={disabled} onClick={() => void run('Refreshing batches', () => getBatches())}>Refresh batches</button></div><div className="table-wrap"><table><thead><tr><th>Batch</th><th>Status / phase</th><th>Completed / total</th><th>Quote / metered (atoms)</th></tr></thead><tbody>{batches.map(item => <tr key={item.id}><td><button className="text-link" disabled={disabled} onClick={() => void run('Loading batch', async () => { setBatch(await (await request(`batches/${encodeURIComponent(item.id)}`)).json()); setAction(null); setPreview(''); })}>{item.id}</button></td><td>{item.status} / {item.bombyx.phase}</td><td>{item.request_counts.completed} / {item.request_counts.total}</td><td>{item.bombyx.quote} / {item.bombyx.metered}</td></tr>)}</tbody></table></div>{!batches.length && <p className="bridge-section">No submitted batches.</p>}{cursor && <div className="bridge-actions"><button className="secondary" disabled={disabled} onClick={() => void run('Loading batches', () => getBatches(cursor))}>Load older batches</button></div>}</section>
      {batch && <section className="panel bridge-section"><h2>{batch.id}</h2><p role="status">{batch.status} · {batch.bombyx.phase}{activeBatch ? ' · refreshes every 3 seconds' : ''}</p><dl><dt>Completed / failed / total</dt><dd>{batch.request_counts.completed} / {batch.request_counts.failed} / {batch.request_counts.total}</dd><dt>Cap / quote / metered (atoms)</dt><dd>{batch.bombyx.max_price} / {batch.bombyx.quote} / {batch.bombyx.metered}</dd><dt>Order</dt><dd>{batch.bombyx.order ? <a className="text-link" href={`${sites.explorer}/order/${batch.bombyx.order}`}>{batch.bombyx.order}</a> : 'No current order'}</dd></dl>{batch.bombyx.last_error && <p className="validation" role="alert">{batch.bombyx.last_error}</p>}{batch.errors?.data?.map((item, i) => <p key={i} className="validation">{item.code}: {item.message}</p>)}<details><summary>Micro-batch progress and manifest</summary><pre>{JSON.stringify({ manifest: batch.bombyx.manifest, micro_batches: batch.bombyx.micro_batches }, null, 2)}</pre></details>
        <div className="bridge-actions">{activeBatch && <button className="secondary" disabled={disabled} onClick={() => setAction('cancel')}>Cancel remaining work</button>}{batch.output_file_id && <button className="primary" disabled={disabled} onClick={() => void downloadFile(batch.output_file_id!)}>Download results</button>}{batch.error_file_id && <button className="secondary" disabled={disabled} onClick={() => void downloadFile(batch.error_file_id!)}>Download errors</button>}</div>
        {activeBatch && batch.bombyx.phase === 'review' && <BatchReview key={`${batch.id}:${batch.bombyx.order}:${batch.bombyx.micro_batches.filter(item => item.metered !== null).length}`} batchId={batch.id} request={request} disabled={disabled} run={run} onDecided={async result => { setBatch(result); setBatches(old => old.map(item => item.id === result.id ? result : item)); setAction(null); await getBilling(); }}/>}
        {action && <div className="bridge-quote"><h3>Confirm {action}</h3><p>Stop future micro-batches. The current micro-batch finishes first; already accepted work remains charged and can be downloaded.</p><div className="bridge-actions"><button className="primary" disabled={disabled || !activeBatch} onClick={() => void run(`Sending ${action}`, async () => {
          const result: Batch = await (await request(`batches/${encodeURIComponent(batch.id)}/${action}`, { method: 'POST' })).json(); setBatch(result); setBatches(old => old.map(item => item.id === result.id ? result : item)); setAction(null); await getBilling();
        })}>Confirm {action}</button><button className="secondary" disabled={disabled} onClick={() => setAction(null)}>Back</button></div></div>}
      </section>}
      {preview && <section className="panel bridge-section"><h2>Downloaded file preview</h2><pre>{preview}</pre><button className="secondary" onClick={() => setPreview('')}>Clear preview</button></section>}
      {billing && <section className="panel"><div className="panel-heading"><h2>Billing · atoms</h2><button disabled={disabled} onClick={() => void run('Refreshing billing', getBilling)}>Refresh billing</button></div><div className="bridge-section"><dl><dt>Spendable wallet balance</dt><dd>{billing.wallet}</dd><dt>Settled</dt><dd>{billing.settled}</dd><dt>Authorized, unsettled</dt><dd>{billing.authorized_unsettled}</dd><dt>Refundable</dt><dd>{billing.refundable}</dd></dl><p>Refundable funds remain in orders. Closing an order refunds what is left after the challenge period.</p></div><div className="table-wrap"><table><thead><tr><th>Order</th><th>State</th><th>Budget</th><th>Settled</th><th>Authorized, unsettled</th><th>Refundable</th><th>Action</th></tr></thead><tbody>{billing.orders.map(order => <tr key={order.order}><td><a href={`${sites.explorer}/order/${order.order}`}>{order.order}</a></td><td>{order.disputing ? 'Disputing' : order.closing ? 'Closing' : order.retired ? 'Retired' : order.open ? 'Open' : 'Closed'}</td><td>{order.budget}</td><td>{order.settled}</td><td>{order.authorized_unsettled}</td><td>{order.refundable}</td><td>{order.open && !order.closing && !order.disputing && <button className="secondary" disabled={disabled} onClick={() => void handleCloseOrder(order.order)}>Close</button>}</td></tr>)}</tbody></table></div><div className="table-wrap"><table><thead><tr><th>Batch</th><th>Status</th><th>Quote (atoms)</th><th>Metered (atoms)</th></tr></thead><tbody>{billing.batches.map(item => <tr key={item.batch}><td>{item.batch}</td><td>{item.status}</td><td>{item.quote}</td><td>{item.metered}</td></tr>)}</tbody></table></div></section>}
    </>}
  </div>;
}
