# bunnyjellycat Android APK

Lightweight native Android WebView wrapper for `https://rpc.bunnyjellycat.my.id`.

## Features
- Loads `https://rpc.bunnyjellycat.my.id` directly (all web updates reflect automatically without reinstalling the APK)
- Minimal monochrome **bunnyjellycat** adaptive launcher icon (`mipmap-anydpi-v26`)
- Android 15 (`targetSdk 35`) edge-to-edge & keyboard inset handling
- Dynamic status/navigation bar sync with Light and Dark dashboard themes
- Persistent login cookies (`CookieManager`), `<input type="file">` upload picker, HTTP & `blob:` downloads to Android `Downloads/`
- Hardware Back navigation (history first, double-tap to exit) and clean offline retry screen

## Build Locally (Windows PowerShell)
Requires JDK 17+ (`javac`, `keytool`) and Android SDK (`platforms;android-35`, `build-tools;35.0.0`):

```powershell
powershell -ExecutionPolicy Bypass -File .\android\build-apk.ps1
```

Outputs a signed APK to `%USERPROFILE%\Downloads\bunnyjellycat.apk` (and `android\build\bunnyjellycat.apk`, both gitignored).
