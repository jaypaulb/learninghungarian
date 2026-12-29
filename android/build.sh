#!/usr/bin/env bash
# Builds the Android package from twa-manifest.json into android/build/ (not in git).
# What it needs and where: README.md.
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
tools="${MAGYARUL_ANDROID_HOME:-$HOME/.local/share/magyarul-android}"
build="$here/build"
keystore="$tools/upload-keystore.jks"
build_tools="$tools/sdk/build-tools/36.1.0"
bubblewrap=("$tools/cli/node_modules/.bin/bubblewrap")
config="--config=$tools/bubblewrap-config.json"

export JAVA_HOME="$tools/jdk/jdk-17.0.11+9"
export PATH="$JAVA_HOME/bin:$PATH"
export GRADLE_USER_HOME="$tools/gradle"
export GRADLE_OPTS="-Dorg.gradle.daemon=false"

rm -rf "$build"
mkdir -p "$build"
cp "$here/twa-manifest.json" "$build/"
cd "$build"
"${bubblewrap[@]}" update --skipVersionUpgrade --manifest="$build/twa-manifest.json" "$config"
"${bubblewrap[@]}" build --skipSigning --manifest="$build/twa-manifest.json" "$config"

# Signed here and not by Bubblewrap, which puts the password on the tools' command lines.
MAGYARUL_KS_PASS="$(pass show learninghungarian/android-upload-keystore | head -n 1)"
export MAGYARUL_KS_PASS
"$build_tools/apksigner" sign --ks "$keystore" --ks-key-alias upload \
  --ks-pass env:MAGYARUL_KS_PASS --key-pass env:MAGYARUL_KS_PASS \
  --out magyarul.apk app-release-unsigned-aligned.apk
jarsigner -keystore "$keystore" -storepass:env MAGYARUL_KS_PASS -keypass:env MAGYARUL_KS_PASS \
  -signedjar magyarul.aab app/build/outputs/bundle/release/app-release.aab upload >/dev/null
unset MAGYARUL_KS_PASS

"$build_tools/apksigner" verify --print-certs magyarul.apk | grep 'SHA-256'
ls -l "$build/magyarul.apk" "$build/magyarul.aab"
