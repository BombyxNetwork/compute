import devnetServices from '../../site-shared/devnet-services.json';

export const sites = {
 home: process.env.NEXT_PUBLIC_HOME_URL || 'https://bombyx.network',
 docs: process.env.NEXT_PUBLIC_DOCS_URL || 'https://docs.bombyx.network',
 explorer: process.env.NEXT_PUBLIC_EXPLORER_URL || 'https://explorer.devnet.bombyx.network',
 gateway: (process.env.NEXT_PUBLIC_GATEWAY_URL || 'https://gateway.devnet.bombyx.network').replace(/\/$/, ''),
 gatewayEndpoint: process.env.NEXT_PUBLIC_GATEWAY_ENDPOINT || 'gateway.devnet.bombyx.network:18470',
 provider: process.env.NEXT_PUBLIC_PROVIDER_URL || 'https://provider.devnet.bombyx.network',
};

export const setup = `bombyx-client keys create --data client.d --label console
bombyx-client serve --network bombyx-devnet-pouw --data client.d --key wallet.json:0 \\
  --rpc 127.0.0.1:18911 --rpc-cookie node.cookie \\
  --gateway "$(dig +short A ${sites.gatewayEndpoint.split(':')[0]} | head -n 1):${sites.gatewayEndpoint.split(':')[1]}" \\
  --provider ${devnetServices.provider} \\
  --arbitrator dbx1qsdgp8krgx673vz0u2tgvmsshfxjxxcandwqqd78nejn5q5gacywquzck2n \\
  --bond 2 --deposit 1 --max-penalty 1 --min-budget 8 --max-batch-price 6`;
