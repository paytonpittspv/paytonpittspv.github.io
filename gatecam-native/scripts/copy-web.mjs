// Copies the web app from ../gatecam into www/, the folder Capacitor bundles into the app.
import { cpSync, rmSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = join(root, "..", "gatecam"), dest = join(root, "www");
rmSync(dest, { recursive: true, force: true });
mkdirSync(dest, { recursive: true });
cpSync(src, dest, { recursive: true, filter: p => !p.endsWith("sw.js") }); // no offline cache inside the app
console.log("Copied ../gatecam into www/");
