#!/bin/sh
# Builds libgeeknative_location for the host, Android ABIs, iOS, and wasm.
set -eu
ROOT="$(CDPATH= cd -- "$(dirname "$0")/.." && pwd)"
CORE="$ROOT/core"
TARGET="${CARGO_TARGET_DIR:-$CORE/target}"
NDK="${ANDROID_NDK_HOME:-${ANDROID_NDK_ROOT:-$HOME/Library/Android/sdk/ndk}}"
if [ -d "$NDK" ] && [ ! -x "$NDK/toolchains/llvm/prebuilt/"*"/bin" ]; then
  NDK="$(ls -d "$NDK"/*/ 2>/dev/null | sort | tail -1)"
  NDK="${NDK%/}"
fi
HOST="$(ls -d "$NDK"/toolchains/llvm/prebuilt/*/bin 2>/dev/null | head -1 || true)"

android_env() {
  triple="$1"
  case "$triple" in
    aarch64-linux-android) prefix=aarch64-linux-android ;;
    armv7-linux-androideabi) prefix=armv7a-linux-androideabi ;;
    x86_64-linux-android) prefix=x86_64-linux-android ;;
    *) echo "unknown android triple $triple" >&2; exit 1 ;;
  esac
  clang="$HOST/${prefix}24-clang"
  key="$(printf '%s' "$triple" | tr 'a-z-' 'A-Z_')"
  export "CARGO_TARGET_${key}_LINKER=$clang"
  export "CC_$(printf '%s' "$triple" | tr '-' '_')=$clang"
}

build_android() {
  [ -n "$HOST" ] || { echo "Android NDK not found" >&2; exit 1; }
  jni="$ROOT/android/geeknative-location/src/main/jniLibs"
  for triple in aarch64-linux-android armv7-linux-androideabi x86_64-linux-android; do
    android_env "$triple"
    cargo build --release --target "$triple" --manifest-path "$CORE/Cargo.toml"
    case "$triple" in
      aarch64-linux-android) abi=arm64-v8a ;;
      armv7-linux-androideabi) abi=armeabi-v7a ;;
      x86_64-linux-android) abi=x86_64 ;;
    esac
    mkdir -p "$jni/$abi"
    cp "$TARGET/$triple/release/libgeeknative_location.so" "$jni/$abi/"
  done
}

build_ios() {
  cargo build --release --target aarch64-apple-ios --manifest-path "$CORE/Cargo.toml"
  cargo build --release --target aarch64-apple-ios-sim --manifest-path "$CORE/Cargo.toml"
  hdr="$ROOT/ios/include"
  mkdir -p "$hdr"
  cat > "$hdr/geeknative_location.h" <<'EOF'
#pragma once
void *geeknative_location_new(void);
char *geeknative_location_handle(void *engine, const char *input);
char *geeknative_location_take_events(void *engine);
void geeknative_location_free(void *engine);
void geeknative_location_free_string(char *ptr);
EOF
  cat > "$hdr/module.modulemap" <<'EOF'
module GeekNativeLocationFFI {
    header "geeknative_location.h"
    export *
}
EOF
  out="$ROOT/ios/GeekNativeLocationFFI.xcframework"
  rm -rf "$out"
  xcodebuild -create-xcframework \
    -library "$TARGET/aarch64-apple-ios/release/libgeeknative_location.a" -headers "$hdr" \
    -library "$TARGET/aarch64-apple-ios-sim/release/libgeeknative_location.a" -headers "$hdr" \
    -output "$out"
}

build_wasm() {
  cargo build --release --target wasm32-unknown-unknown --manifest-path "$CORE/Cargo.toml"
  mkdir -p "$ROOT/web/wasm"
  cp "$TARGET/wasm32-unknown-unknown/release/geeknative_location.wasm" "$ROOT/web/wasm/"
  if command -v wasm-bindgen >/dev/null 2>&1; then
    wasm-bindgen --target bundler --out-dir "$ROOT/web/src/generated" \
      "$TARGET/wasm32-unknown-unknown/release/geeknative_location.wasm"
  fi
}

build_host() {
  cargo build --release --manifest-path "$CORE/Cargo.toml"
  cargo test --manifest-path "$CORE/Cargo.toml"
}

case "${1:-all}" in
  host) build_host ;;
  android) build_android ;;
  ios) build_ios ;;
  wasm) build_wasm ;;
  all) build_host; build_android; build_ios; build_wasm ;;
  *) echo "usage: $0 [host|android|ios|wasm|all]" >&2; exit 1 ;;
esac
