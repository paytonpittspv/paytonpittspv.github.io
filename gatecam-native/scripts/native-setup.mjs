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
  const keys = [
    ["NSCameraUsageDescription", "GateCamLive uses the camera as a timing gate to time runs and measure steps. Video stays on your phone."],
    ["NSPhotoLibraryAddUsageDescription", "GateCamLive saves the clips you make to your Photos when you tap Save."],
  ];
  let changed = false;
  for (const [k, v] of keys) if (!p.includes(k)) { p = p.replace(/<dict>/, `<dict>\n\t<key>${k}</key>\n\t<string>${v}</string>`); changed = true; }
  if (changed) writeFileSync(plist, p);
  console.log("iPhone: camera and save-to-Photos permission text set");
}

// the high-speed camera (120/240 fps on iPhone and iPad) is a small plugin in plugins/gcl-camera
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
if (!(pkg.dependencies && pkg.dependencies["gcl-camera"])) {
  console.log("\n  High-speed camera not installed yet. Run this once, then npm run sync again:\n    npm install ./plugins/gcl-camera\n");
} else console.log("High-speed camera plugin: installed");
