# DialBridge Android Companion

Ready-to-build Kotlin Android Studio project pre-configured for your DialBridge room.

- **Room ID:** `rm_dialbridge`
- **Pairing Code:** `000000`
- **Default Server URL:** `https://ais-pre-yrhplz6i7d3rnwolf2pjmn-1047984745197.asia-southeast1.run.app`

## Option 1: Build a Real APK in the Cloud (No Android Studio Required)
1. Upload this extracted folder to a new private GitHub repository.
2. Open the **Actions** tab on GitHub and run **Build Android Debug APK** (runs automatically on push to `main`).
3. Download `dialbridge-debug-apk` from the completed workflow **Artifacts** section.
4. Transfer `app-debug.apk` to your Android phone and install it (enable *Install unknown apps* if prompted).

## Option 2: Build Locally in Android Studio
1. Open this folder in **Android Studio** (Koala / Ladybug or newer).
2. Let Gradle sync finish (requires JDK 17).
3. Select **Build > Build Bundle(s) / APK(s) > Build APK(s)**.
4. Find the compiled APK at `app/build/outputs/apk/debug/app-debug.apk`.

## Option 3: Build via Command Line
```bash
gradle assembleDebug
```

## First Run on Your Android Phone
1. Grant Phone, Call Log, SMS, and Notification permissions.
2. Disable battery optimization for **DialBridge Companion** so the foreground room service stays active.
3. Paste an API key generated from **DialBridge Web Console > API & Webhooks**.
4. Tap **Start Bridge Service**.
