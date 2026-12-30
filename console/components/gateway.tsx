import { useEffect, useState } from 'react';
import { bech32m, hex } from '@scure/base';
import { sites } from '@/lib/sites';
import { atomsToBomx } from '@/lib/client';
import {
  type CatalogModel,
  type CatalogProvider,
  type ModelKind,
  type ModelTier,
  filterAndSortModels,
  formatLatency,
  formatSuccessRate,
} from '@/lib/catalog';

type InfoModel = {
  name: string;
  manifest: string;
  kind?: ModelKind;
  tier?: ModelTier;
  owner?: string;
  price_in_per_1k?: number;
  price_out_per_1k?: number;
  price_per_call?: number;
  online_providers?: number;
  supports_forbid_plain?: boolean;
  min_median_latency_secs?: number | null;
};

type RawProvider = {
  provider: string;
  workers: number;
  idle: number;
  queued: number;
  last_seen?: number;
  supports_forbid_plain?: boolean;
  manifests?: string[];
  metrics?: CatalogProvider['metrics'];
};

async function read(path: string, signal: AbortSignal) {
  const response = await fetch(`${sites.gateway}/v1/${path}`, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]), credentials: 'omit', cache: 'no-store',
  });
  if (response.status === 429) throw new Error('Rate limit reached. Try again in a minute.');
  if (!response.ok) throw new Error('Gateway unavailable.');
  return response.json();
}

function validPrice(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

export function Gateway() {
  const [models, setModels] = useState<CatalogModel[]>([]);
  const [providers, setProviders] = useState<CatalogProvider[]>([]);
  const [modelStatus, setModelStatus] = useState('Loading models…');
  const [providerStatus, setProviderStatus] = useState('Checking availability…');
  const [tier, setTier] = useState<'all' | ModelTier>('all');
  const [kind, setKind] = useState<'all' | ModelKind>('all');
  const [privacyOnly, setPrivacyOnly] = useState(false);
  const [sort, setSort] = useState<'name' | 'price' | 'latency'>('name');

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function loadModels() {
      const info: { models: InfoModel[] } = await read('info', signal);
      const entries = await Promise.all(info.models.map(async model => {
        if (!/^[0-9a-f]{96}$/i.test(model.manifest)) throw new Error('Invalid manifest ID.');
        const manifest = await read(`models/${model.manifest}/manifest`, signal);
        const mKind: ModelKind = model.kind ?? (manifest.kind === 'embedding' || manifest.kind === 'rerank' ? manifest.kind : manifest.tool ? 'tool' : 'chat');
        if (manifest.name !== model.name) throw new Error('Invalid model manifest.');
        if (mKind === 'chat' && (!validPrice(manifest.price_in_per_1k) || !validPrice(manifest.price_out_per_1k))) throw new Error('Invalid model pricing.');
        if ((mKind === 'embedding' || mKind === 'rerank') && !validPrice(manifest.price_in_per_1k)) throw new Error('Invalid model pricing.');
        if (mKind === 'tool' && !validPrice(manifest.price_per_call)) throw new Error('Invalid model pricing.');
        return {
          name: manifest.name,
          manifest: model.manifest,
          kind: mKind,
          tier: model.tier === 'community' ? 'community' : 'official',
          owner: model.owner,
          price_in_per_1k: manifest.price_in_per_1k,
          price_out_per_1k: manifest.price_out_per_1k,
          price_per_call: manifest.price_per_call,
          online_providers: typeof model.online_providers === 'number' ? model.online_providers : 0,
          supports_forbid_plain: Boolean(model.supports_forbid_plain),
          min_median_latency_secs: typeof model.min_median_latency_secs === 'number' ? model.min_median_latency_secs : null,
        } satisfies CatalogModel;
      }));
      setModels(entries);
      setModelStatus(entries.length ? '' : 'No models listed.');
    }
    loadModels().catch(error => { if (!signal.aborted) setModelStatus(error.message); });
    read('providers', signal).then((rows: RawProvider[]) => {
      setProviders(rows.map(row => ({
        provider: bech32m.encode('dbx', [0, ...bech32m.toWords(hex.decode(row.provider))]),
        workers: row.workers,
        idle: row.idle,
        queued: row.queued,
        last_seen: row.last_seen,
        supports_forbid_plain: row.supports_forbid_plain !== false,
        manifests: Array.isArray(row.manifests) ? row.manifests : [],
        metrics: row.metrics ?? null,
      })));
      setProviderStatus(rows.length ? '' : 'No providers online.');
    }).catch(error => { if (!signal.aborted) setProviderStatus(error.message); });
    return () => controller.abort();
  }, []);

  const visibleModels = filterAndSortModels(models, { tier, kind, privacyOnly, sort });

  return <>
    <section className="panel">
      <div className="panel-heading"><h2>Models</h2><span>BOMX per 1,000 tokens</span></div>
      {modelStatus ? <p className="bridge-section">{modelStatus}</p> : <>
        <div className="bridge-section" style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', alignItems: 'center' }}>
          <label>Tier{' '}
            <select aria-label="Filter by tier" value={tier} onChange={e => setTier(e.target.value as 'all' | ModelTier)}>
              <option value="all">All</option>
              <option value="official">Official</option>
              <option value="community">Community</option>
            </select>
          </label>
          <label>Type{' '}
            <select aria-label="Filter by type" value={kind} onChange={e => setKind(e.target.value as 'all' | ModelKind)}>
              <option value="all">All</option>
              <option value="chat">Chat</option>
              <option value="embedding">Embedding</option>
              <option value="rerank">Rerank</option>
            </select>
          </label>
          <label>Sort{' '}
            <select aria-label="Sort models" value={sort} onChange={e => setSort(e.target.value as 'name' | 'price' | 'latency')}>
              <option value="name">Name</option>
              <option value="price">Price</option>
              <option value="latency">Latency</option>
            </select>
          </label>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
            <input type="checkbox" checked={privacyOnly} onChange={e => setPrivacyOnly(e.target.checked)}/>
            Local ZK only (forbid plain shares)
          </label>
        </div>
        {!visibleModels.length ? <p className="bridge-section">No models match the active filters.</p> :
        <div className="table-wrap"><table><thead><tr><th>Model</th><th>Tier / Type</th><th>Input</th><th>Output</th><th>Latency</th><th>Privacy</th><th>Online</th></tr></thead>
          <tbody>{visibleModels.map(model => <tr key={model.manifest}>
            <td><a href={`${sites.gateway}/v1/models/${model.manifest}/manifest`}>{model.name}</a></td>
            <td><span className="tag">{model.tier}</span> <span className="tag">{model.kind}</span></td>
            <td>{typeof model.price_in_per_1k === 'number' ? atomsToBomx(String(model.price_in_per_1k)) : typeof model.price_per_call === 'number' ? `${atomsToBomx(String(model.price_per_call))}/call` : '—'}</td>
            <td>{typeof model.price_out_per_1k === 'number' ? atomsToBomx(String(model.price_out_per_1k)) : '—'}</td>
            <td>{formatLatency(model.min_median_latency_secs)}</td>
            <td>{model.supports_forbid_plain ? 'Local ZK' : 'Standard'}</td>
            <td>{model.online_providers}</td>
          </tr>)}</tbody></table></div>}
      </>}
    </section>
    <section className="panel">
      <div className="panel-heading"><h2>Online providers</h2><a href={sites.provider}>Provider network ↗</a></div>
      {providerStatus ? <p className="bridge-section">{providerStatus}</p> :
        <div className="table-wrap"><table className="provider-table"><thead><tr><th>Provider</th><th>Workers / Idle</th><th>Queued</th><th>Success</th><th>Median latency</th><th>Privacy</th><th>Models</th></tr></thead>
          <tbody>{providers.map(row => <tr key={row.provider}>
            <td><a href={`${sites.explorer}/provider/${row.provider}`} title={row.provider}>{row.provider.slice(0,12)}…{row.provider.slice(-8)}</a></td>
            <td data-label="Workers / Idle">{row.workers} / {row.idle}</td>
            <td data-label="Queued">{row.queued}</td>
            <td data-label="Success">{formatSuccessRate(row.metrics?.success_rate_bps)}</td>
            <td data-label="Median latency">{formatLatency(row.metrics?.median_latency_secs)}</td>
            <td data-label="Privacy">{row.supports_forbid_plain ? 'Forbid plain' : 'Plain only'}</td>
            <td data-label="Models">{row.manifests.length}</td>
          </tr>)}</tbody></table></div>}
    </section>
  </>;
}
