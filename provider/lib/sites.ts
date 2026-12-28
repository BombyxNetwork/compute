import devnetServices from '../../site-shared/devnet-services.json';

export const sites = {
  home: process.env.NEXT_PUBLIC_HOME_URL || 'https://bombyx.network',
  docs: process.env.NEXT_PUBLIC_DOCS_URL || 'https://docs.bombyx.network',
  explorer: process.env.NEXT_PUBLIC_EXPLORER_URL || 'https://explorer.devnet.bombyx.network',
  explorerApi: (process.env.NEXT_PUBLIC_EXPLORER_API || 'https://explorer-api.devnet.bombyx.network').replace(/\/$/, ''),
  console: process.env.NEXT_PUBLIC_CONSOLE_URL || 'https://console.devnet.bombyx.network',
  gateway: process.env.NEXT_PUBLIC_GATEWAY_URL || 'https://gateway.devnet.bombyx.network',
  pool: process.env.NEXT_PUBLIC_POOL_URL || 'https://pool.devnet.bombyx.network',
  gatewayEndpoint: process.env.NEXT_PUBLIC_GATEWAY_ENDPOINT || 'gateway.devnet.bombyx.network:18470',
  poolEndpoint: process.env.NEXT_PUBLIC_POOL_ENDPOINT || 'pool.devnet.bombyx.network:18460',
};

function socket(endpoint: string) {
  const [host, port] = endpoint.split(':');
  return `$(dig +short A ${host} | grep -E '^[0-9.]+$' | head -n 1):${port}`;
}

export const command = `bombyx-gw provider work --network bombyx-devnet-pouw \\
  --gateway "${socket(sites.gatewayEndpoint)}" --key prov.key --dir prov.d \\
  --manifest qwen3.5-2b/manifest.json \\
  --cmd "bombyx-worker run --model \\"\\$BOMBYX_MODEL_DIR\\" \\
  --pool ${socket(sites.poolEndpoint)} --pool-id ${devnetServices.pool} \\
  --key miner.key --worker rig-a"`;
