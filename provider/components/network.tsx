'use client';

import { useEffect, useState } from 'react';
import { devnetAddress } from '@/lib/address.mjs';
import { PoolBlocksChart } from '@/components/pool-blocks-chart';
import { amount, exactJSON, type Miner, type Page, type PoolBlock, type Stats } from '@/lib/pool';
import { lastSeen, type OnlineProvider } from '@/lib/status';
import { command, sites } from '@/lib/sites';

type Summary = { address: string; orders: string; earned_atoms: string; closed: string };
type Orders = { orders: string; closed: string; settled_atoms: string };

function useRead<T>(url: string, refresh: number) {
  const [result, setResult] = useState<{ data?: T; status?: string }>({});
  useEffect(() => {
    const controller = new AbortController();
    setResult({ status: 'Loading…' });
    async function load() {
      const response = await fetch(url, {
        cache: 'no-store', credentials: 'omit', signal: AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]),
      });
      if (response.status === 404 && url.includes('/api/provider/')) return { status: 'No orders for this address yet.' };
      if (response.status === 429) return { status: 'Rate limit reached. Try again in a minute.' };
      if (!response.ok) throw new Error();
      return { data: exactJSON(await response.text()) as T };
    }
    load().then(value => { if (!controller.signal.aborted) setResult(value); })
      .catch(() => { if (!controller.signal.aborted) setResult({ status: 'Currently unavailable' }); });
    return () => controller.abort();
  }, [url, refresh]);
  return result;
}

function Account({ address, refresh, online, status }: { address: string; refresh: number; online?: OnlineProvider; status?: string }) {
  const summary = useRead<Summary>(`${sites.explorerApi}/api/provider/${address}`, refresh);
  const miner = useRead<Miner>(`${sites.pool}/v1/miner/${address}`, refresh);
  return <section className="panel telemetry" aria-live="polite">
    <div className="panel-heading"><div><h2>Provider activity</h2>
      <p><a className="provider-address" href={`${sites.explorer}/address/${address}`}>{address} ↗</a></p></div></div>
    <div className="activity-stats">
      <div><small>Gateway</small><strong className="work-value">{status || (online ? 'Online' : 'Offline')}</strong>
        {online && <small>{online.workers} {online.workers === '1' ? 'worker' : 'workers'} · {online.idle} idle · {online.queued} queued</small>}</div>
      <div><small>Service earnings · BOMX</small><strong className="work-value">{summary.status || amount(summary.data?.earned_atoms)}</strong>
        {summary.data && <small>{summary.data.orders} orders · {summary.data.closed} closed</small>}</div>
      <div><small>Pool payouts · BOMX</small><strong className="work-value">{miner.status || amount(miner.data?.paid_atoms)}</strong>
        {miner.data && <small>{miner.data.shares} shares · {amount(miner.data.pending_atoms)} pending</small>}</div>
    </div>
  </section>;
}

export function Network() {
  const [refresh, setRefresh] = useState(0);
  const [address, setAddress] = useState('');
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');
  const index = useRead<{providers: Summary[]; truncated: boolean}>(`${sites.explorerApi}/api/providers`, refresh);
  const orders = useRead<Orders>(`${sites.explorerApi}/api/order-stats`, refresh);
  const gateway = useRead<OnlineProvider[]>(`${sites.gateway}/v1/providers`, refresh);
  const pool = useRead<Stats>(`${sites.pool}/v1/stats`, refresh);
  const blocks = useRead<Page<{ blocks: PoolBlock[] }>>(`${sites.pool}/v1/blocks?limit=60`, refresh);
  const online = new Map(gateway.data?.map(row => [devnetAddress(row.provider), row]));
  const indexed = new Map(index.data?.providers.map(row => [row.address, row]));
  const addresses = Array.from(new Set([...online.keys(), ...indexed.keys()])).filter((key): key is string => Boolean(key));
  const total = (field: 'workers' | 'idle' | 'queued') => gateway.data?.reduce((sum, item) => sum + Number(item[field]), 0);
  function select(value: string) {
    const normalized = devnetAddress(value.trim());
    setError(normalized ? '' : 'Enter a valid dbx1 address or a 64-character hexadecimal provider ID.');
    setAddress(normalized || '');
    if (normalized) setDraft(normalized);
  }
  return <div className="workspace public-network">
    <a className="skip" href="#main">Skip to content</a>
    <aside className="sidebar">
      <a className="brand" href={sites.home}><span className="brand-icon"/>bombyx</a>
      <div className="workspace-name"><span className="workspace-mark">P</span><div>Provider workspace<small>Network activity</small></div></div>
      <nav aria-label="Provider network"><a href="#main">Overview</a><a href="#lookup">Find a provider</a><a href="#setup">Become a provider</a></nav>
      <div className="sidebar-links"><a href={sites.console}>Compute console</a><a href={sites.explorer}>Block explorer</a><a href={`${sites.docs}/guides/ai-service-provider`}>Documentation</a></div>
    </aside>
    <div className="main-shell"><main id="main">
      <div className="page-heading"><div><p className="eyebrow">PROVIDER WORKSPACE</p><h1>Provider network</h1>
        <p>Check available compute, settled orders and mining activity.</p></div>
        <button className="secondary-button" onClick={() => setRefresh(n => n + 1)}>Refresh snapshot</button>
      </div>
      <section className="panel telemetry"><div className="activity-stats">
        <div><small>Online workers</small><strong>{gateway.status || total('workers')}</strong>
          {gateway.data && <small>{total('idle')} idle · {total('queued')} queued</small>}</div>
        <div><small>Service orders</small><strong>{orders.status || orders.data?.orders}</strong>
          {orders.data && <small>{orders.data.closed} closed · {amount(orders.data.settled_atoms)} BOMX settled</small>}</div>
        <div><small>Pool shares</small><strong>{pool.status || pool.data?.shares}</strong>
          {pool.data && <small>{pool.data.hashrate.miners} active {pool.data.hashrate.miners === '1' ? 'miner' : 'miners'} · {pool.data.blocks.pending} blocks pending</small>}</div>
      </div></section>
      <PoolBlocksChart
        blocks={blocks.data?.blocks ?? []}
        highlightAddress={address || undefined}
        loading={blocks.status === 'Loading…'}
        title={address ? 'Provider block credits' : 'Pool block activity'}
        subtitle={address
          ? `Per-block BOMX credited to ${address.slice(0, 12)}…${address.slice(-8)} across recent pool blocks`
          : 'Recent Devnet pool blocks · select a provider below to inspect per-block BOMX credits'}
      />
      <section className="panel telemetry connection-form" id="lookup">
        <form onSubmit={event => { event.preventDefault(); select(draft); }}>
          <label htmlFor="provider-address">Provider address</label>
          <input id="provider-address" value={draft} onChange={event => { setDraft(event.target.value); setError(''); setAddress(''); }} placeholder="dbx1…" spellCheck={false} required/>
          <button className="primary-button">Find provider</button>
        </form>
        {error && <p role="alert">{error}</p>}
      </section>
      {address && <Account key={address} address={address} refresh={refresh} online={online.get(address)} status={gateway.status}/>}
      <section className="panel telemetry">
        <div className="panel-heading"><div><h2>Providers</h2>
          <p>{index.status ? `Order index · ${index.status}` : index.data?.truncated ? 'Showing a subset of indexed providers.' : 'Select an address to see its activity.'}</p></div></div>
        <div className="table-wrap"><table className="provider-table"><thead><tr><th>Address</th><th>Workers</th><th>Idle</th><th>Queued</th><th>Last seen</th><th>Orders</th></tr></thead>
          <tbody>{addresses.map(id => {
            const row = online.get(id);
            return <tr key={id}><td><a href="#lookup" title={id} onClick={() => select(id)}>{id.slice(0,12)}…{id.slice(-8)}</a></td>
              <td data-label="Workers">{row?.workers ?? '—'}</td><td data-label="Idle">{row?.idle ?? '—'}</td><td data-label="Queued">{row?.queued ?? '—'}</td>
              <td data-label="Last seen">{row ? lastSeen(row.last_seen) : '—'}</td><td data-label="Orders">{indexed.get(id)?.orders ?? '—'}</td></tr>;
          })}</tbody></table></div>
        {!addresses.length && index.data && gateway.data && <p className="footnote empty-workers">No providers listed.</p>}
      </section>
      <section className="panel telemetry connection-form" id="setup">
        <h2>Become a provider</h2>
        <p>Serve qwen3.5-2b or qwen3.5-4b on a CPU, one --manifest per model. Prepare your model, keys and worker, then connect to {sites.gatewayEndpoint} and {sites.poolEndpoint}. This command uses dig to resolve both hosts.</p>
        <a className="secondary-button" href={`${sites.docs}/guides/ai-service-provider`}>AI service provider guide ↗</a>
        <div className="code-box"><pre>{command}</pre></div>
      </section>
    </main></div>
  </div>;
}
