export type ProviderIdentity = { provider: string; gateway: string; network: string };
export type LifetimeMined = { mined_atoms: string; mined_blocks: string };
export type ProviderStats = { orders: string; truncated: boolean; receipted: string; executing: string; awaiting_acceptance: string; disputed: string; pouw: string };
export type OnlineProvider = { provider: string; workers: string; idle: string; queued: string; last_seen: string };

export function lastSeen(timestamp: string, now = Date.now()): string {
  if (!/^\d+$/.test(timestamp)) return '—';
  const elapsed = BigInt(Math.floor(now / 1000)) - BigInt(timestamp);
  if (elapsed < BigInt(1)) return 'Just now';
  if (elapsed < BigInt(60)) return `${elapsed} seconds ago`;
  if (elapsed < BigInt(3600)) return `${elapsed / BigInt(60)} minutes ago`;
  if (elapsed < BigInt(86400)) return `${elapsed / BigInt(3600)} hours ago`;
  return `${elapsed / BigInt(86400)} days ago`;
}
