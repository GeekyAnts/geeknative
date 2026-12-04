#!/bin/sh
# Builds and verifies the geeknative-location Rust crate and native platform plugins.
set -eu
ROOT="$(CDPATH= cd -- "$(dirname "$0")/.." && pwd)"
REPO="$(CDPATH= cd -- "$ROOT/.." && pwd)"
GRADLEW="${GRADLEW:-$REPO/template/apps/android/gradlew}"

build_host() {
  cargo test --manifest-path "$ROOT/core/Cargo.toml"
}

build_web() {
  (cd "$ROOT/web" && npm run build && npm test)
}

build_android() {
  "$GRADLEW" -p "$ROOT/android" \
    :geeknative-location:testDebugUnitTest \
    :geeknative-location:assembleRelease \
    :geeknative-location:publishToMavenLocal
}

build_ios() {
  (cd "$ROOT/ios" && swift test --disable-sandbox)
}

case "${1:-all}" in
  host|rust) build_host ;;
  web|wasm) build_web ;;
  android) build_android ;;
  ios) build_ios ;;
  all) build_host; build_web; build_android; build_ios ;;
  *) echo "usage: $0 [host|web|android|ios|all]" >&2; exit 1 ;;
esac
