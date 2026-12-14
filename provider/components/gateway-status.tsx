'use client';

import { useEffect, useState } from 'react';
import { amount, exactJSON } from '@/lib/pool';
import { lastSeen, type LifetimeMined, type OnlineProvider, type ProviderIdentity, type ProviderStats } from '@/lib/status';

type Snapshot = { identity: ProviderIdentity; stats: ProviderStats; providers: OnlineProvider[] };

export function GatewayStatus({ refresh }: { refresh: number }) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [configured, setConfigured] = useState(true);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [lifetime, setLifetime] = useState<LifetimeMined | null>(null);
  const [lifetimeError, setLifetimeError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setConfigured(true); setError(''); setSnapshot(null); setLifetime(null); setLifetimeError('');
    async function read(resource: string) {
      const response = await fetch(`/api/status?resource=${resource}`, { signal: controller.signal, cache: 'no-store' });
      const value = exactJSON(await response.text());
      if (!response.ok) throw new Error(`HTTP ${response.status}: ${value.error}`);
      return value;
    }
    async function load() {
      try {
        const identity = await read('identity');
        if (controller.signal.aborted) return;
        setConfigured(identity.configured !== false);
        if (identity.configured === false) return;
        void read(`mined&address=${encodeURIComponent(identity.provider)}`).then(value => {
          if (!controller.signal.aborted) setLifetime(value);
        }).catch(err => {
          if (!controller.signal.aborted) setLifetimeError(err instanceof Error ? err.message : 'Could not read lifetime mining income.');
        });
        const [stats, providers] = await Promise.all([read('stats'), read('providers')]);
        if (!controller.signal.aborted) setSnapshot({ identity, stats, providers });
      } catch (err) {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : 'Could not read provider status.');
      } finally { if (!controller.signal.aborted) setLoading(false); }
    }
    void load();
    return () => controller.abort();
  }, [refresh]);
  if (!configured) return <section className="panel telemetry"><div className="panel-heading"><div><h2>Provider gateway status</h2><p>Start the local <code>bombyx-gw provider status-serve</code> reader. Set both <code>PROVIDER_STATUS_URL</code> (for example, http://127.0.0.1:23126) and <code>PROVIDER_STATUS_TOKEN</code> (the contents of &lt;dir&gt;/status.token) in this site’s server environment. The token stays on the server.</p></div></div></section>;
  if (error) return <div className="notice" role="alert"><span>Provider status unavailable</span><p>{error}</p></div>;
  if (loading || !snapshot) return <p className="footnote" role="status">Reading provider gateway status…</p>;
  const { identity, stats, providers } = snapshot;
  return <div className="gateway-status">
    <section className="panel telemetry"><div className="panel-heading"><div><h2>Service income</h2><p>{stats.orders} orders · {identity.network} · gateway {identity.gateway}</p>{stats.truncated && <p role="status">Only the first 10,000 orders are included.</p>}</div></div><div className="activity-stats gateway-income">{[
      ['Receipted', stats.receipted], ['Executing', stats.executing], ['Awaiting acceptance', stats.awaiting_acceptance], ['Disputed', stats.disputed],
    ].map(([label, value]) => <div key={label}><small>{label}</small><strong>{amount(value)} BOMX</strong><small>{value} atoms</small></div>)}</div></section>
    <section className="panel telemetry"><div className="panel-heading"><div><h2>PoUW income</h2><p>Unspent: current unspent coinbase. Lifetime: explorer index totals, including spent outputs.</p></div></div><div className="activity-stats gateway-income"><div><small>Unspent</small><strong>{amount(stats.pouw)} BOMX</strong><small>{stats.pouw} atoms</small></div><div><small>Lifetime mined</small>{lifetimeError ? <><strong>unavailable</strong><small>{lifetimeError}</small></> : lifetime ? <><strong>{amount(lifetime.mined_atoms)} BOMX</strong><small>{lifetime.mined_blocks} blocks mined</small></> : <strong>Loading…</strong>}</div></div></section>
    <section className="panel telemetry"><div className="panel-heading"><div><h2>Online providers</h2><p>Your provider: <code className="provider-address">{identity.provider}</code></p></div></div><div className="table-wrap"><table><thead><tr><th>Provider</th><th>Workers</th><th>Idle</th><th>Queued</th><th>Last seen</th></tr></thead><tbody>{providers.map(provider => <tr key={provider.provider} className={provider.provider === identity.provider ? 'own-provider' : undefined}><td><code title={provider.provider}>{provider.provider.slice(0, 12)}…{provider.provider.slice(-8)}</code>{provider.provider === identity.provider && <span className="pill">You</span>}</td><td>{provider.workers}</td><td>{provider.idle}</td><td>{provider.queued}</td><td title={`Unix seconds: ${provider.last_seen}`}>{lastSeen(provider.last_seen)}</td></tr>)}</tbody></table></div>{providers.length === 0 && <p className="footnote empty-workers">No online providers.</p>}</section>
  </div>;
}
