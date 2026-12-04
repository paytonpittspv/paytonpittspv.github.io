// Adds the camera permission to the Android and iPhone projects. Safe to run more than once.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const root = join(dirname(fileURLToPath(import.meta.url)), "..");

const manifest = join(root, "android/app/src/main/AndroidManifest.xml");
if (existsSync(manifest)) {
  let m = readFileSync(manifest, "utf8");
  const add = [
    '<uses-permission android:name="android.permission.CAMERA" />',
    '<uses-feature android:name="android.hardware.camera" android:required="true" />',
  ].filter(l => !m.includes(l.split('"')[1]));
  if (add.length) { m = m.replace("</manifest>", "    " + add.join("\n    ") + "\n</manifest>"); writeFileSync(manifest, m); }
  console.log("Android: camera permission " + (add.length ? "added" : "already there"));
}

const plist = join(root, "ios/App/App/Info.plist");
if (existsSync(plist)) {
  let p = readFileSync(plist, "utf8");
  if (!p.includes("NSCameraUsageDescription")) {
    p = p.replace(/<dict>/, `<dict>\n\t<key>NSCameraUsageDescription</key>\n\t<string>GateCamLive uses the camera as a timing gate to time runs and measure steps. Video stays on your phone.</string>`);
    writeFileSync(plist, p);
  }
  console.log("iPhone: camera permission text set");
}
