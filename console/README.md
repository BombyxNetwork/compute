# Bombyx Compute Console

Independent Next.js + Tailwind project. Start with `npm ci`, then `npm run dev` (127.0.0.1:3006). Copy `.env.example` to `.env.local` and configure the local services.

## Client bridge

The default **Live batches** workspace connects to `bombyx-client serve` using `docs/specs/client-api.md`. It supports model discovery, multipart OpenAI Batch JSONL upload (128 MiB maximum), uploaded-file selection, unsigned quotes, explicit paid submission, paginated batches, selected-batch progress polling, cancellation, manual acceptance/dispute, result/error downloads and billing. JSONL examples use each live model's ID. Quotes and billing remain decimal atom strings. Submission sets `metadata.max_price` to the reviewed quote using exact integer atom-to-BOMX conversion, so a later re-quote cannot authorize a higher price.

`CLIENT_API_URL` is a server-owned loopback URL (default `http://127.0.0.1:8090`); browser requests cannot select an upstream. Enter the client's `bx-…` API key in the connection form. The key is kept only in page memory and forwarded per request as `Authorization: Bearer`; no shared key is stored in the server environment, cookies, logs, or localStorage. Disconnecting or reloading clears it. POSTs require the console's own Origin. Redirects are rejected. Run this console on the same machine as the local bridge.

The bridge handles signing, encrypted gateway transport, order creation and settlement. **Submit paid batch** explicitly authorizes funded work. The `/accept` and `/dispute` controls are available at `review`; the bridge enforces `--manual-accept`. During `review`, the console loads the pending micro-batch summary and its exact atom amounts from `/v1/batches/{id}/review`. Pending JSONL can be previewed (first 256 KiB) or downloaded in full before acceptance or dispute. The acceptance and dispute controls repeat `receipt_cumulative` and `metered` verbatim; confirmation re-fetches the review and requires a new confirmation if its numbers or micro-batch identity changed. A 400 `no result is awaiting review` is an empty state. Both accept and dispute use two-step confirmation and their requests carry the confirmed `order`, `seq`, `receipt_cumulative` and `metered`; the bridge recomputes them and answers 409 if anything changed, which the console treats as a new preview needing confirmation. A timeout during submission requires refreshing the batch list before retrying.

## Local files and orders

The existing local workspace remains available for the worker `text`/`out` JSONL format, browser-saved drafts, local result matching and exports. This is distinct from the client bridge's OpenAI Batch format. Local imports are limited to 2 MiB; sample output is illustrative and does not run inference.

`EXPLORER_API_URL` points to the separate explorer indexer. Its read-only proxy remains GET `/api/orders/{96-character hex ID}` → GET `/api/order/{id}`. The explorer indexer defaults to port 8094; the client bridge uses 8090. Start the services on matching distinct ports. Site links remain configurable with `NEXT_PUBLIC_*_URL`.

## Checks

- `npm run build` uses Next's default Turbopack. In sandboxes that prohibit Turbopack's internal port binding, `npm run build -- --webpack` builds the same application without that requirement.
- `npm run typecheck` checks TypeScript.
- `node --experimental-strip-types --test lib/*.test.mjs` runs proxy, amount-cap, pending-preview, re-confirmation and bounded JSONL regressions (Node 22+).
- This project does not currently define a `lint` script or install a linter. Typechecking is not represented as lint.
