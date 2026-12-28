import { useEffect, useState } from 'react';
import { bech32m, hex } from '@scure/base';
import { sites } from '@/lib/sites';
import { atomsToBomx } from '@/lib/client';

type Model = { name: string; manifest: string; price_in_per_1k: number; price_out_per_1k: number };
type Provider = { provider: string; workers: number; idle: number; queued: number };

async function read(path: string, signal: AbortSignal) {
  const response = await fetch(`${sites.gateway}/v1/${path}`, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]), credentials: 'omit', cache: 'no-store',
  });
  if (response.status === 429) throw new Error('Rate limit reached. Try again in a minute.');
  if (!response.ok) throw new Error('Gateway unavailable.');
  return response.json();
}

export function Gateway() {
  const [models, setModels] = useState<Model[]>([]);
  const [providers, setProviders] = useState<Provider[]>([]);
  const [modelStatus, setModelStatus] = useState('Loading models…');
  const [providerStatus, setProviderStatus] = useState('Checking availability…');

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function loadModels() {
      const info: { models: Model[] } = await read('info', signal);
      const entries = await Promise.all(info.models.map(async model => {
        if (!/^[0-9a-f]{96}$/i.test(model.manifest)) throw new Error('Invalid manifest ID.');
        const manifest = await read(`models/${model.manifest}/manifest`, signal);
        if (manifest.name !== model.name || ![manifest.price_in_per_1k, manifest.price_out_per_1k].every(n => Number.isSafeInteger(n) && n >= 0)) throw new Error('Invalid model pricing.');
        return { ...manifest, manifest: model.manifest };
      }));
      setModels(entries);
      setModelStatus(entries.length ? '' : 'No models listed.');
    }
    loadModels().catch(error => { if (!signal.aborted) setModelStatus(error.message); });
    read('providers', signal).then((rows: Provider[]) => {
      setProviders(rows.map(row => ({ ...row, provider: bech32m.encode('dbx', [0, ...bech32m.toWords(hex.decode(row.provider))]) })));
      setProviderStatus(rows.length ? '' : 'No providers online.');
    }).catch(error => { if (!signal.aborted) setProviderStatus(error.message); });
    return () => controller.abort();
  }, []);

  return <>
    <section className="panel">
      <div className="panel-heading"><h2>Models</h2><span>BOMX per 1,000 tokens</span></div>
      {modelStatus ? <p className="bridge-section">{modelStatus}</p> :
        <div className="table-wrap"><table><thead><tr><th>Model</th><th>Input</th><th>Output</th></tr></thead>
          <tbody>{models.map(model => <tr key={model.manifest}>
            <td><a href={`${sites.gateway}/v1/models/${model.manifest}/manifest`}>{model.name}</a></td>
            <td>{atomsToBomx(String(model.price_in_per_1k))}</td><td>{atomsToBomx(String(model.price_out_per_1k))}</td>
          </tr>)}</tbody></table></div>}
    </section>
    <section className="panel">
      <div className="panel-heading"><h2>Online providers</h2><a href={sites.provider}>Provider network ↗</a></div>
      {providerStatus ? <p className="bridge-section">{providerStatus}</p> :
        <div className="table-wrap"><table className="provider-table"><thead><tr><th>Provider</th><th>Workers</th><th>Idle</th><th>Queued</th></tr></thead>
          <tbody>{providers.map(row => <tr key={row.provider}>
            <td><a href={`${sites.explorer}/provider/${row.provider}`} title={row.provider}>{row.provider.slice(0,12)}…{row.provider.slice(-8)}</a></td>
            <td data-label="Workers">{row.workers}</td><td data-label="Idle">{row.idle}</td><td data-label="Queued">{row.queued}</td>
          </tr>)}</tbody></table></div>}
    </section>
  </>;
}
