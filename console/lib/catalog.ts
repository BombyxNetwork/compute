export type ModelKind = 'chat' | 'embedding' | 'rerank' | 'tool';
export type ModelTier = 'official' | 'community';

export type CatalogModel = {
  name: string;
  manifest: string;
  kind: ModelKind;
  tier: ModelTier;
  owner?: string;
  price_in_per_1k?: number;
  price_out_per_1k?: number;
  price_per_call?: number;
  online_providers: number;
  supports_forbid_plain: boolean;
  min_median_latency_secs: number | null;
};

export type ProviderMetrics = {
  batches_accepted: number;
  batches_delivered: number;
  batches_receipted: number;
  batches_disputed: number;
  success_rate_bps: number | null;
  median_latency_secs: number | null;
  p95_latency_secs: number | null;
};

export type CatalogProvider = {
  provider: string;
  workers: number;
  idle: number;
  queued: number;
  last_seen?: number;
  supports_forbid_plain: boolean;
  manifests: string[];
  metrics: ProviderMetrics | null;
};

export type ModelFilter = {
  tier: 'all' | ModelTier;
  kind: 'all' | ModelKind;
  privacyOnly: boolean;
  sort: 'name' | 'price' | 'latency';
};

export function modelSortPrice(m: CatalogModel): number {
  if (typeof m.price_per_call === 'number') return m.price_per_call;
  return (m.price_in_per_1k ?? 0) + (m.price_out_per_1k ?? 0);
}

export function filterAndSortModels(models: CatalogModel[], filter: ModelFilter): CatalogModel[] {
  const filtered = models.filter(m => {
    if (filter.tier !== 'all' && m.tier !== filter.tier) return false;
    if (filter.kind !== 'all' && m.kind !== filter.kind) return false;
    if (filter.privacyOnly && !m.supports_forbid_plain) return false;
    return true;
  });
  return filtered.sort((a, b) => {
    if (filter.sort === 'price') {
      const diff = modelSortPrice(a) - modelSortPrice(b);
      if (diff !== 0) return diff;
    } else if (filter.sort === 'latency') {
      const la = a.min_median_latency_secs ?? Number.MAX_SAFE_INTEGER;
      const lb = b.min_median_latency_secs ?? Number.MAX_SAFE_INTEGER;
      if (la !== lb) return la - lb;
    }
    return a.name.localeCompare(b.name) || a.manifest.localeCompare(b.manifest);
  });
}

export function formatSuccessRate(bps: number | null | undefined): string {
  if (typeof bps !== 'number' || !Number.isFinite(bps)) return '—';
  return `${(bps / 100).toFixed(1)}%`;
}

export function formatLatency(secs: number | null | undefined): string {
  if (typeof secs !== 'number' || !Number.isFinite(secs)) return '—';
  if (secs < 60) return `${secs}s`;
  const mins = Math.floor(secs / 60);
  const rem = secs % 60;
  return rem ? `${mins}m ${rem}s` : `${mins}m`;
}

export function endpointForKind(kind: string | undefined): string {
  if (kind === 'embedding') return '/v1/embeddings';
  if (kind === 'rerank') return '/v1/rerank';
  return '/v1/chat/completions';
}
