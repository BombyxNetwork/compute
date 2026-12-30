import { copyFile, mkdir } from "node:fs/promises";
import path from "node:path";

const src = path.resolve("node_modules/@ferrochart/core/ferrochart_wasm_bg.wasm");
const destDir = path.resolve("public/wasm");
const dest = path.join(destDir, "ferrochart_wasm_bg.wasm");

await mkdir(destDir, { recursive: true });
await copyFile(src, dest);
