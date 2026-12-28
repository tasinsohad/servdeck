# Servdeck Mobile App (Capacitor)

Android (`android/`) and iOS (`ios/`) wrappers for Servdeck (`app.servdeck.staff`), for waiters, kitchen staff, and managers.

## What the app adds on top of the web app
- **Native cell-phone call ringer (`ServdeckRinger`):** Plays a looping dual-tone ringtone (`servdeck_ring.wav`) on Android's ringtone audio stream + vibrates continuously without waiting for a browser tap, plus posts a high-priority incoming-call lock-screen alert (`servdeck_help_calls`).
- **Waiter on-shift background service (`ServdeckShiftService`, Android):** Checks for calls every 4 seconds, in the database directly, and asks the site only every 5 minutes or for a new call. Keeps CPU wake-lock + Wi-Fi lock active while a waiter is **On shift**, so table help calls still arrive if the phone screen turns off in their pocket.
- **Kitchen keep-awake (`NativeAppSetup`):** Prevents the screen from sleeping on the kitchen board.
- **Opens the live site by itself:** `https://www.servdeck.xyz` is built in (`capacitor.config.ts`); nobody types an address. If the site moves to another domain, change it there and in `mobile/www/*.html` and install the new app: after a redirect to another host, pages can't ring or show alerts.

## Building an Android APK locally
Requires **JDK 21** and the **Android SDK** (or **Android Studio**):

```bash
npm run android:apk
# Output: android/app/build/outputs/apk/debug/app-debug.apk
```

To try it against a server on your computer: `CAPACITOR_SERVER_URL=http://192.168.0.105:3000 npm run android:apk` (`http://10.0.2.2:3000` in the emulator).

Or open the project in Android Studio:

```bash
npm run android:open
```

## Releasing a new version for download
The website's **Download for Android** button serves `public/downloads/servdeck.apk`.

1. Raise `versionCode` and `versionName` in `android/app/build.gradle`.
2. `npm run android:release` builds the signed app and puts it there.
3. Commit it and deploy the site. Phones don't update by themselves: people download and install the new version over the old one.

Signing needs `android/servdeck-release.jks` and `android/keystore.properties`, which are never committed. **Keep a backup of both:** without them, a new version can't be installed over the old one.

## Building on GitHub Actions (cloud APK without local Android Studio)
If you want GitHub Actions to build `app-debug.apk` automatically, copy `mobile/ci/build-android.yml` to `.github/workflows/build-android.yml` and push using a GitHub token that includes the `workflow` scope (or add it via GitHub's web UI).

## Building iOS
Requires a Mac with full **Xcode** installed:

```bash
npx cap sync ios
npm run ios:open
```
