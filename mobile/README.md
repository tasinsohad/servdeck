# Servdeck Mobile App (Capacitor)

Android (`android/`) and iOS (`ios/`) wrappers for Servdeck (`app.servdeck.staff`), for waiters, kitchen staff, and managers.

## What the app adds on top of the web app
- **Native cell-phone call ringer (`ServdeckRinger`):** Plays a looping dual-tone ringtone (`servdeck_ring.wav`) on Android's ringtone audio stream + vibrates continuously without waiting for a browser tap, plus posts a high-priority incoming-call lock-screen alert (`servdeck_help_calls`).
- **Waiter on-shift background service (`ServdeckShiftService`, Android):** Keeps CPU wake-lock + Wi-Fi lock active while a waiter is **On shift**, so table help calls still arrive if the phone screen turns off in their pocket.
- **Kitchen keep-awake (`NativeAppSetup`):** Prevents the screen from sleeping on the kitchen board.
- **Any Servdeck server URL:** Pre-configure via `CAPACITOR_SERVER_URL=https://your-domain.com npx cap sync`, or install a generic build and enter your Servdeck URL on first launch.

## Building an Android APK locally
Requires **JDK 21** and the **Android SDK** (or **Android Studio**):

```bash
# Optional: bake your live Servdeck URL into the APK
export CAPACITOR_SERVER_URL=https://your-servdeck-domain.com

npm run android:apk
# Output: android/app/build/outputs/apk/debug/app-debug.apk
```

Or open the project in Android Studio:

```bash
npm run android:open
```

## Building on GitHub Actions (cloud APK without local Android Studio)
If you want GitHub Actions to build `app-debug.apk` automatically, copy `mobile/ci/build-android.yml` to `.github/workflows/build-android.yml` and push using a GitHub token that includes the `workflow` scope (or add it via GitHub's web UI).

## Building iOS
Requires a Mac with full **Xcode** installed:

```bash
npx cap sync ios
npm run ios:open
```
