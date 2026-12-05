# GateCamLive for iPhone and Android

This folder wraps the web app in `../gatecam` as a real app with [Capacitor](https://capacitorjs.com).
You only edit the web app. This folder copies it in each time you build.

- App ID (permanent, used by both stores): `com.paytonpitts.gatecamlive`
- Subscriptions: RevenueCat (`@revenuecat/purchases-capacitor`), already wired up in the web app

## One-time setup (laptop or the athletics Mac)

1. Install **Node.js** (LTS) from nodejs.org.
2. Get the code: `git clone https://github.com/paytonpittspv/paytonpittspv.github.io` then `cd paytonpittspv.github.io/gatecam-native`
3. Install Capacitor and RevenueCat:
   ```
   npm install @capacitor/core @capacitor/cli @capacitor/android @capacitor/ios @revenuecat/purchases-capacitor
   ```
   Then the high-speed camera (240 fps on iPhone and iPad):
   ```
   npm install ./plugins/gcl-camera
   ```
4. Create the native projects (once):
   ```
   node scripts/copy-web.mjs
   npx cap add android
   npx cap add ios        # Mac only
   npm run sync
   npm run icons          # app icon and splash screen from assets/
   ```

## Android (any Windows or Mac laptop)

1. Install **Android Studio**.
2. `npm run android` opens the project in Android Studio.
3. Plug in the Android phone (USB debugging on) and press **Run** to test.
4. For Google Play: **Build > Generate Signed App Bundle**, create a new upload key, and **back up the key file and password somewhere safe**. Losing it means you can't ship updates easily.
5. Upload the `.aab` file to Play Console > Testing > Closed testing.

## iPhone (Mac only)

1. Install **Xcode** from the App Store.
2. `npm run ios` opens the project in Xcode.
3. In **Signing & Capabilities**, pick your Apple Developer team.
4. Plug in an iPhone and press **Run** to test. For TestFlight: **Product > Archive > Distribute App**.

## High-speed camera (iPhone and iPad)

The camera inside a web view stops at about 60 fps. `plugins/gcl-camera` is a small native plugin that opens its own
camera screen, records one rep at the fastest rate the lens allows (up to 240 fps, stabilisation off, focus locked
while recording) and hands the video back to the app, which times it frame by frame. In the app it shows up as
**Record 240 fps** next to the camera controls on the Live screen. It only appears in the iPhone/iPad app.

If it doesn't show up: run `npm install ./plugins/gcl-camera`, then `npm run sync`, then Run again in Xcode.

## Every time the web app changes

`npm run sync`, then build again in Android Studio or Xcode. Bump the version number in each store build.

## Before the first store build

- In `../gatecam/index.html`, fill `PRO_CFG.rcKeys` with the RevenueCat **public** SDK keys for iOS and Android.
- Test on a real device: camera gates, frame rate shown in the app, a Pro purchase in test mode, Restore purchases.
