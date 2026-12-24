// Copies the web app from ../gatecam into www/, the folder Capacitor bundles into the app.
import { cpSync, rmSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = join(root, "..", "gatecam"), dest = join(root, "www");
rmSync(dest, { recursive: true, force: true });
mkdirSync(dest, { recursive: true });
cpSync(src, dest, { recursive: true, filter: p => !p.endsWith("sw.js") }); // no offline cache inside the app
// Test builds use RevenueCat's Test Store key, so buying works without a store. Only a store build
// (GCL_STORE_BUILD=1) keeps the real keys. A release build with the test key crashes on purpose.
const store = process.env.GCL_STORE_BUILD === "1", page = join(dest, "index.html");
if (!store) {
  const html = readFileSync(page, "utf8"), out = html.replace(/rcKeys:\{[^}]*\}/, "rcKeys:{ios:'', android:''}");
  if (!/rcKeys:\{ios:'', android:''\}/.test(out)) throw new Error("rcKeys not found in index.html");
  writeFileSync(page, out);
}
console.log(`Copied ../gatecam into www/ (${store ? "store" : "test"} build)`);
