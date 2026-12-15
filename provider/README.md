# Bombyx Provider

Independent Next.js + Tailwind provider workspace. `npm run dev` serves http://127.0.0.1:3007. Validate with `npm run typecheck` and `npm run build`.

The public dashboard reads provider summaries and order totals from the explorer, live capacity from the gateway and mining activity from the pool. Set `NEXT_PUBLIC_EXPLORER_URL`, `NEXT_PUBLIC_GATEWAY_URL` and `NEXT_PUBLIC_POOL_URL` before building to override the defaults. The setup command uses `NEXT_PUBLIC_GATEWAY_ENDPOINT` and `NEXT_PUBLIC_POOL_ENDPOINT`.

Configuring `PROVIDER_STATUS_URL` or `BOMBYX_POOL_HTTP_URL` selects the local operator dashboard. `/?demo` or Explore demo opens explicitly illustrative data. Overview exposes accepted shares, work, pending/matured credits, owed/in-flight/paid amounts, blocks and allocations. Rewards filters payout statuses. Worker setup copies reference or encrypted-pool command templates without running them. Connection accepts a public provider address only.

## Local read-only pool integration

Set `BOMBYX_POOL_HTTP_URL` only if a loopback HTTP development pool is already available. The server accepts only HTTP loopback URLs from the environment, disallows redirects, and reads fixed `/v1/info`, `/v1/stats`, `/v1/blocks`, `/v1/payouts` and `/v1/miner/{address}` JSON paths. No signing or mutation endpoints are exposed. Amounts use the frozen `*_atoms` string fields and BigInt formatting; U256 work/rates retain their `0x` hex representation. Numeric counts and cursors are preserved as strings before parsing. Block and payout pages use independent `before` cursors and a shared `limit` (10–100); block pages retain all same-height records returned by the API.

The normal pool transport is ML-KEM encrypted and cannot be read through this adapter. Configure the pool’s read-only `--public-listen 127.0.0.1:PORT` endpoint for this adapter. This site does not enable plaintext mode, weaken transport, or start workers. The 900-second pool/miner hashrate windows and individual worker rows come from the API. Worker rates use independent observation spans and may not sum to the total. Compute service revenue is separate. Service activity links to the separate compute console.

All source, dependencies and static assets are in `provider/`. No publication or production access is included.

Payout rows expand into the exact fee, transaction identifier and recipient allocations. Rewards remain scoped to a selected provider; no account selected produces a connection prompt. The selected public provider address is retained in this browser’s localStorage so a refresh restores the read-only lookup. It is never a wallet credential.

## Local provider gateway statistics

Run `bombyx-gw provider status-serve` for the provider identity, then configure `PROVIDER_STATUS_URL=http://127.0.0.1:23126` and `PROVIDER_STATUS_TOKEN` from `<dir>/status.token` in the Next server environment. Never prefix the token variable with `NEXT_PUBLIC_`. No token is accepted from or sent to the browser. Missing either setting displays setup instructions.

`/api/status?resource=identity|stats|providers` forwards only the three fixed GET paths to loopback HTTP, with redirects disabled. Successful responses retain their original bytes; the browser quotes numeric JSON tokens before parsing, then formats atom strings with BigInt. Upstream errors retain their status; connection failures return 502. Service income and PoUW income appear separately; PoUW is current unspent coinbase, not lifetime earnings. Gateway data always comes from this local reader, including when pool demo mode is enabled.

Run the focused regression tests with `node --experimental-strip-types --test lib/*.test.mjs`.
