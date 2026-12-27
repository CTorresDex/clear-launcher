#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../.."
version=$(awk -F '"' '/^version = / { print $2; exit }' build/Cargo.toml)
export MACOSX_DEPLOYMENT_TARGET=13.0
out="$PWD/ui/.release/macos"
mkdir -p "$out"
stage=$(mktemp -d "$out/build.XXXXXX")
app="$stage/root/Applications/Clear Launcher.app"
bin="$app/Contents/MacOS"
res="$app/Contents/Resources"
mkdir -p "$bin" "$res/web/assets" "$stage/Clear.iconset"
cp ui/web/{app.js,art.js,commands.js,icons.js,index.html,style.css} "$res/web/"
cp ui/web/assets/{lucide-LICENSE.txt,valley.png} "$res/web/assets/"
cat > "$app/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>com.github.ctorresdex.clear-launcher</string>
<key>CFBundleName</key><string>Clear Launcher</string>
<key>CFBundleExecutable</key><string>ClearLauncher</string>
<key>CFBundleIconFile</key><string>Clear.icns</string>
<key>CFBundleVersion</key><string>$version</string>
<key>CFBundleShortVersionString</key><string>$version</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleInfoDictionaryVersion</key><string>6.0</string>
<key>CFBundleDevelopmentRegion</key><string>es</string>
<key>LSMinimumSystemVersion</key><string>$MACOSX_DEPLOYMENT_TARGET</string>
<key>NSHighResolutionCapable</key><true/>
<key>NSBonjourServices</key><array><string>_clear-launcher._tcp</string></array>
<key>NSLocalNetworkUsageDescription</key><string>Conecta y comparte instalaciones de juego con otros equipos de tu red local.</string>
</dict></plist>
PLIST
plutil -lint "$app/Contents/Info.plist"
swift ui/macos/Icon.swift "$stage/icon.png"
for size in 16 32 128 256 512; do
    sips -z "$size" "$size" "$stage/icon.png" --out "$stage/Clear.iconset/icon_${size}x${size}.png" >/dev/null
    double=$((2*size))
    sips -z "$double" "$double" "$stage/icon.png" --out "$stage/Clear.iconset/icon_${size}x${size}@2x.png" >/dev/null
done
iconutil -c icns "$stage/Clear.iconset" -o "$res/Clear.icns"

for arch in arm64 x86_64; do
    swiftc -swift-version 5 -O -target "$arch-apple-macosx$MACOSX_DEPLOYMENT_TARGET" \
        ui/macos/main.swift -o "$stage/ui-$arch"
done
lipo -create "$stage/ui-arm64" "$stage/ui-x86_64" -output "$bin/ClearLauncher"
cargo build --locked --release --features bundled --manifest-path build/Cargo.toml \
    --target aarch64-apple-darwin --target x86_64-apple-darwin --target-dir "$out/cargo"
lipo -create "$out"/cargo/{aarch64,x86_64}-apple-darwin/release/clear-launcher -output "$bin/clear-launcher"
for exe in "$bin/ClearLauncher" "$bin/clear-launcher"; do
    lipo "$exe" -verify_arch arm64 x86_64
done
codesign --force --sign - --timestamp=none "$bin/clear-launcher"
codesign --force --sign - --timestamp=none "$app"
codesign --verify --deep --strict --verbose "$app"
pkgbuild --analyze --root "$stage/root" "$stage/components.plist"
/usr/libexec/PlistBuddy -c 'Set :0:BundleIsRelocatable false' "$stage/components.plist"
pkgbuild --root "$stage/root" --identifier com.github.ctorresdex.clear-launcher.pkg \
    --version "$version" --component-plist "$stage/components.plist" --install-location / \
    "$out/ClearLauncher-macOS-universal.pkg"
ditto -c -k --keepParent "$app" "$out/ClearLauncher-macOS-universal.zip"
cd "$out"
shasum -a 256 ClearLauncher-macOS-universal.{pkg,zip} > SHA256SUMS-macOS.txt
cat SHA256SUMS-macOS.txt
