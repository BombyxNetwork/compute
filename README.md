<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/readme/logo-dark.svg">
  <img src="assets/readme/logo-light.svg" width="96" height="96" alt="Bombyx logo">
</picture>

<h1>Bombyx Compute</h1>

**Buy and sell AI inference on Bombyx.**

[![Next.js](https://img.shields.io/badge/next.js-16-000000.svg)](console/package.json) [![OpenAI Batch compatible](https://img.shields.io/badge/OpenAI%20Batch-compatible-10a37f.svg)](https://docs.bombyx.network/guides/ai-service-customer) [![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](LICENSE)

[**Customer guide**](https://docs.bombyx.network/guides/ai-service-customer) · [Provider guide](https://docs.bombyx.network/guides/ai-service-provider) · [Website](https://bombyx.network)

</div>

## Why Bombyx Compute

<table>
<tr><td width="50%" valign="top"><b>OpenAI Batch compatible</b><br>Upload the JSONL you already use; the local <code>bombyx-client</code> bridge handles orders and settlement.</td><td width="50%" valign="top"><b>Quote before you pay</b><br>Every batch gets a quote, and paid submission is capped at the price you reviewed.</td></tr>
<tr><td width="50%" valign="top"><b>Pay for metered work</b><br>Review results and accept or dispute them at the metered amount.</td><td width="50%" valign="top"><b>One provider dashboard</b><br>Shares, rewards, payouts and worker setup in one place.</td></tr>
</table>

## Get started

<table>
<tr><th width="50%">Customer console</th><th width="50%">Provider dashboard</th></tr>
<tr><td valign="top">

```sh
cd console
npm ci
npm run dev
```

Upload batches, review quotes, pay, track progress, and accept or dispute results.

</td><td valign="top">

```sh
cd provider
npm ci
npm run dev
```

Follow shares, rewards and payouts, and copy worker setup commands.

</td></tr>
</table>

## License

Licensed under the [Apache License 2.0](LICENSE).
