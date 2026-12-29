# Android app

A [Trusted Web Activity](https://developer.chrome.com/docs/android/trusted-web-activity) that shows
https://magyarul.nyolc.cc in Chrome, without an address bar. It holds no code and no features of its
own: what changes on the site changes in the app. Built with [Bubblewrap](https://github.com/GoogleChromeLabs/bubblewrap).

- `twa-manifest.json`: everything the package is made from (id `cc.nyolc.magyarul`, name, colours,
  icons, version, the signing certificate's fingerprint).
- `build.sh`: builds `build/magyarul.apk` (to install) and `build/magyarul.aab` (for the Play store).
  `build/` is generated and not in git.
- `../app/static/.well-known/assetlinks.json`: the site's side of the link. `app/e2e/assetlinks.spec.ts`
  keeps it in step with `twa-manifest.json`.

## Tools, all under `~/.local/share/magyarul-android/`

Nothing is installed system-wide. `MAGYARUL_ANDROID_HOME` points elsewhere if wanted.

| Folder or file | What | Get it with |
|---|---|---|
| `cli/` | Bubblewrap 1.28.1 | `npm install --prefix cli @bubblewrap/cli@1.28.1` |
| `jdk/jdk-17.0.11+9/` | Temurin JDK 17 | the [Adoptium release](https://github.com/adoptium/temurin17-binaries/releases/tag/jdk-17.0.11%2B9); check its sha256 |
| `sdk/` | Android command-line tools, then `platform-tools`, `platforms;android-36`, `build-tools;36.1.0` | `sdkmanager` |
| `bubblewrap-config.json` | `{"jdkPath": "…/jdk/jdk-17.0.11+9", "androidSdkPath": "…/sdk"}` | write it |
| `sdk/bin`, `sdk/lib` | Links to `cmdline-tools/latest/`, where Bubblewrap looks for `sdkmanager` | `ln -s` |
| `upload-keystore.jks` | The signing key (folder 700, file 600) | see below |

## The signing key

`upload-keystore.jks`, alias `upload`, certificate `CN=Magyarul`. Its password is the password store
entry `learninghungarian/android-upload-keystore`; `build.sh` reads it into an environment variable.
**Back both up.** A lost key means a new fingerprint here and in `assetlinks.json`, and, once
published, asking Google to reset the upload key.

## Build

```bash
android/build.sh
```

It fetches the icons from the live site, so it needs the internet. For a new version, raise
`appVersionCode` and `appVersion` in `twa-manifest.json` first.

## Test on an emulator

The desktop's graphics card and speakers are not used: the virtual device renders in software and has
no audio. `sdkmanager "emulator" "system-images;android-35;google_apis;x86_64"`, then create it with
`ANDROID_AVD_HOME=…/magyarul-android/avd avdmanager create avd -n magyarul -d pixel_6 -k "system-images;android-35;google_apis;x86_64"`,
and set in its `config.ini`:

```
hw.gpu.enabled=yes
hw.gpu.mode=swiftshader_indirect
hw.audioInput=no
hw.audioOutput=no
```

```bash
source ~/.claude/silent-audio/silent-audio-env.sh
export ANDROID_HOME=~/.local/share/magyarul-android/sdk ANDROID_SDK_ROOT=~/.local/share/magyarul-android/sdk
export ANDROID_AVD_HOME=~/.local/share/magyarul-android/avd
$ANDROID_HOME/emulator/emulator -avd magyarul -no-window -no-audio -no-boot-anim -gpu swiftshader_indirect
adb install android/build/magyarul.apk
```

The live site serves the fingerprint, so the app opens without an address bar. A package signed with
another key, which the site does not list, shows one. To see such a build full screen on the
**test device only**, switch off the check for this one address (Chrome's
[test switch](https://developer.chrome.com/docs/android/trusted-web-activity/integration-guide)) and
restart Chrome:

```bash
adb shell "echo '_ --disable-digital-asset-link-verification-for-url=https://magyarul.nyolc.cc' > /data/local/tmp/chrome-command-line"
adb shell am set-debug-app --persistent com.android.chrome
adb shell am force-stop com.android.chrome
```

Remove it again with `adb shell rm /data/local/tmp/chrome-command-line`.

## Left for publishing

Checked on 2026-12-29, without the test switch: the live `assetlinks.json` is served, Android reports
`magyarul.nyolc.cc: verified` (`adb shell pm get-app-links cc.nyolc.magyarul`) and there is no address bar
([screenshots](../docs/screens/Z06/live/)).

1. A Google Play developer account (US$25 once; a new personal account needs a closed test with 12
   testers for 14 days before production).
2. Play App Signing gives the store build a second certificate. Add its SHA-256 fingerprint (Play
   Console, App integrity) to `assetlinks.json`, or the app installed from the store shows the address bar.
3. Store listing: description, screenshots, feature graphic, privacy policy address
   (`https://magyarul.nyolc.cc/about`), the data safety form, content rating.

iPhone: no app; the assessment is in issue #192.
