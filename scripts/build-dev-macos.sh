#!/usr/bin/env bash
# Keep the installed bundle intact until its replacement has a verified identity.
set -euo pipefail
cd "$(dirname "$0")/../desktop"
provenance=../scripts/dev-relay-provenance.sh
METERM_DEV_SIGNER_CN="$(bash "$provenance" --cn)"
METERM_DEV_TEAM_ID="$(bash "$provenance" --team-id)"
export METERM_DEV_SIGNER_CN METERM_DEV_TEAM_ID
identity="$(bash "$provenance" --identity)"
features=development-mobile-control,development-credential-recovery
config='{"identifier":"com.meterm.dev","productName":"MeTerm Dev","bundle":{"createUpdaterArtifacts":false}}'
target="$PWD/src-tauri/target"
name='MeTerm Dev.app'
dest="$target/debug/bundle/macos/$name"

# Build only the library for this target. Release builds keep Cargo's default
# crate type and Tauri's normal executable. Embed the built UI, not a dev URL.
npm run build
TAURI_CONFIG="$config" CARGO_TARGET_DIR="$target" cargo rustc --manifest-path src-tauri/Cargo.toml \
    --lib --crate-type cdylib --features "$features,tauri/custom-protocol" -- \
    -C link-arg=-Wl,-install_name,@executable_path/../Frameworks/libmeterm_lib.dylib
stage="$(mktemp -d "$target/.dev-package.XXXXXXXX")"
trap 'rm -rf -- "$stage"' EXIT
mkdir -p "$stage/debug" "$(dirname "$dest")"
library="$target/debug/libmeterm_lib.dylib"
xcrun clang -mmacosx-version-min=14.0 ../scripts/dev-main.c "$library" -o "$stage/debug/meterm"
# Refuse a link to the mutable Cargo output outside the signed bundle.
otool -L "$stage/debug/meterm" | grep -F '@executable_path/../Frameworks/libmeterm_lib.dylib (' >/dev/null || {
    echo 'Missing bundle-relative development library' >&2
    exit 1
}
CARGO_TARGET_DIR="$stage" npm run tauri bundle -- --debug --bundles app --no-sign --features "$features" --config "$config"
app="$stage/debug/bundle/macos/$name"
mkdir -p "$app/Contents/Frameworks"
cp "$library" "$app/Contents/Frameworks/"
codesign --force --timestamp=none --options runtime --sign "$identity" "$app/Contents/Frameworks/libmeterm_lib.dylib"
# Require same-team libraries in the dev bundle even when release builds support plugins.
cp src-tauri/Entitlements.plist "$stage/entitlements.plist"
/usr/libexec/PlistBuddy -c 'Delete :com.apple.security.cs.disable-library-validation' "$stage/entitlements.plist"
codesign --force --timestamp=none --options runtime --entitlements "$stage/entitlements.plist" \
    --sign "$identity" --identifier com.meterm.dev "$app"
codesign --verify --deep --strict \
    -R="identifier \"com.meterm.dev\" and anchor apple generic and certificate leaf[subject.OU] = \"$METERM_DEV_TEAM_ID\" and certificate leaf[subject.CN] = \"$METERM_DEV_SIGNER_CN\"" "$app"
team="$(codesign -dv --verbose=4 "$app/Contents/MacOS/meterm" 2>&1 | awk -F= '/^TeamIdentifier=/{print $2}')"
[[ "$team" == "$METERM_DEV_TEAM_ID" ]] || { echo 'Unexpected signing team' >&2; exit 1; }

# RENAME_SWAP moves the previous bundle into the private staging directory.
# Never remove the old app first or expose an unsigned executable at dest.
xcrun swift ../scripts/install-dev-macos.swift "$app" "$dest"
echo "Installed $dest"
