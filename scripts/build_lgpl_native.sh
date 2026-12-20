#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WORK="${RUNNER_TEMP:-${TMPDIR:-/tmp}}/vela-lgpl-native"
UPSTREAM="$WORK/mpv-android"
DEST="$ROOT/android/app/src/main/jniLibs"
NOTICE="$ROOT/android/app/src/main/native-license"

MPV_ANDROID_COMMIT=6deb01cee00e347c8e72fc57dd61fbb43916a528
MPV_COMMIT=e48ac7ce08462f5e33af6ef9deeac6fa87eef01e
FFMPEG_COMMIT=140fd653aed8cad774f991ba083e2d01e86420c7
DAV1D_COMMIT=42b2b24fb8819f1ed3643aa9cf2a62f03868e3aa
LIBASS_COMMIT=bbb3c7f1570a4a021e52683f3fbdf74fe492ae84
LIBPLACEBO_COMMIT=1fd3c7bde7b943fe8985c893310b5269a09b46c5
FREETYPE_COMMIT=526ec5c47b9ebccc4754c85ac0c0cdf7c85a5e9b

if [[ "${VELA_NATIVE_CACHE_HIT:-false}" != "true" ]]; then
  rm -rf "$WORK" "$DEST"
fi
rm -rf "$NOTICE"
mkdir -p "$WORK" "$DEST" "$NOTICE"
: > "$NOTICE/native-elf-isolation-report.txt"
printf "VELA native ELF isolation report\nSource SHA: %s\nNDK: 29.0.14206865\n" "$MPV_ANDROID_COMMIT" >> "$NOTICE/native-elf-isolation-report.txt"

write_source_lock() {
  python3 - "$WORK/vela-native-source-lock.json" "$MPV_ANDROID_COMMIT" "$MPV_COMMIT" "$FFMPEG_COMMIT" "$DAV1D_COMMIT" "$LIBASS_COMMIT" "$LIBPLACEBO_COMMIT" "$FREETYPE_COMMIT" <<'PY'
import json, sys
lock = {
    "schema": 1,
    "ndk": "29.0.14206865",
    "mpvAndroid": sys.argv[2],
    "mpv": sys.argv[3],
    "ffmpeg": sys.argv[4],
    "dav1d": sys.argv[5],
    "libass": sys.argv[6],
    "libplacebo": sys.argv[7],
    "freetype2": sys.argv[8],
}
with open(sys.argv[1], "w", encoding="utf-8") as stream:
    json.dump(lock, stream, sort_keys=True, indent=2)
    stream.write("\n")
PY
}

verify_source_lock() {
  python3 - "$WORK/vela-native-source-lock.json" <<'PY'
import json, sys
expected = {
    "schema": 1,
    "ndk": "29.0.14206865",
    "mpvAndroid": "6deb01cee00e347c8e72fc57dd61fbb43916a528",
    "mpv": "e48ac7ce08462f5e33af6ef9deeac6fa87eef01e",
    "ffmpeg": "140fd653aed8cad774f991ba083e2d01e86420c7",
    "dav1d": "42b2b24fb8819f1ed3643aa9cf2a62f03868e3aa",
    "libass": "bbb3c7f1570a4a021e52683f3fbdf74fe492ae84",
    "libplacebo": "1fd3c7bde7b943fe8985c893310b5269a09b46c5",
    "freetype2": "526ec5c47b9ebccc4754c85ac0c0cdf7c85a5e9b",
}
with open(sys.argv[1], encoding="utf-8") as stream:
    actual = json.load(stream)
if actual != expected:
    print("::error::Cached native source lock does not match the pinned LGPL inputs.")
    for key in sorted(set(expected) | set(actual)):
        if actual.get(key) != expected.get(key):
            print(f"  {key}: expected={expected.get(key)!r}; cached={actual.get(key)!r}")
    raise SystemExit("Refusing to use a stale native cache; rotate the cache key and rebuild both ABIs.")
PY
}

verify_git_pin() {
  local repo="$1" expected="$2"
  local actual
  actual="$(git -C "$repo" rev-parse HEAD)"
  test "$actual" = "$expected"
}

if [[ "${VELA_NATIVE_CACHE_HIT:-false}" == "true" ]]; then
  echo "Exact native cache restored; validating source lock and artifacts."
  test -s "$WORK/vela-native-source-lock.json"
  verify_source_lock
  test -s "$DEST/armeabi-v7a/libmpv.so"
  test -s "$DEST/armeabi-v7a/libplayer.so"
  test -s "$DEST/arm64-v8a/libmpv.so"
  test -s "$DEST/arm64-v8a/libplayer.so"
else
  git clone https://github.com/mpv-android/mpv-android.git "$UPSTREAM"
  git -C "$UPSTREAM" checkout "$MPV_ANDROID_COMMIT"
fi


require_file() {
  local path="$1" purpose="$2"
  if [[ ! -s "$path" ]]; then
    echo "::error::LGPL cache/build verification missing $purpose: $path"
    return 1
  fi
}

verify_abi() {
  local arch="$1" abi="$2"
  local suffix=""
  [[ "$arch" == "arm64" ]] && suffix="-arm64"
  local ffmpeg_build="$UPSTREAM/buildscripts/deps/ffmpeg/_build$suffix"
  local mpv_build="$UPSTREAM/buildscripts/deps/mpv/_build$suffix"
  require_file "$ffmpeg_build/config.h" "$abi FFmpeg config.h"
  grep -Eq '^#define CONFIG_GPL 0
  require_file "$mpv_build/meson-private/coredata.dat" "$abi mpv Meson configuration"
  local meson_config
  meson_config="$(meson configure "$mpv_build")"
  if ! grep -Eq 'gpl[[:space:]]+false' <<< "$meson_config"; then
    echo "::error::mpv GPL is not disabled for $abi; refusing this native cache."
    grep -i 'gpl' <<< "$meson_config" || true
    return 1
  fi
  local readelf="$UPSTREAM/buildscripts/sdk/android-ndk-r29/toolchains/llvm/prebuilt/linux-x86_64/bin/llvm-readelf"
  [[ -x "$readelf" ]] || { echo "::error::NDK llvm-readelf is missing or not executable: $readelf"; return 1; }
  local expected_machine="ARM"
  [[ "$arch" == "arm64" ]] && expected_machine="AArch64"
  local count=0
  for lib in "$DEST/$abi"/*.so; do
    test -s "$lib"
    local header
    header="$("$readelf" -h "$lib")"
    grep -q "Machine:.*$expected_machine" <<< "$header"
    elf_class="$(grep -m1 'Class:' <<< "$header" | awk '{print $2}')"
    machine="$(grep -m1 'Machine:' <<< "$header" | sed 's/^[[:space:]]*//')"
    printf "%s | %s | ELF%s | %s\n" "$abi" "$(basename "$lib")" "$elf_class" "$machine" >> "$NOTICE/native-elf-isolation-report.txt"
    count=$((count + 1))
  done
  test "$count" -ge 2
  echo "Verified $abi: $count shared libraries; FFmpeg GPL=0/nonfree=0; mpv gpl=false."
}


build_abi() {
  local arch="$1" abi="$2"
  ./buildall.sh --clean --arch "$arch" mpv-android
  local libdir
  libdir="$(find "$UPSTREAM/app/src/main" -type d -path "*/$abi" -print -quit)"
  test -n "$libdir"
  mkdir -p "$DEST/$abi"
  find "$libdir" -maxdepth 1 -type f -name '*.so' -exec cp -v '{}' "$DEST/$abi/" \;
  test -s "$DEST/$abi/libmpv.so"
  test -s "$DEST/$abi/libplayer.so"
  verify_abi "$arch" "$abi"
}

if [[ "${VELA_NATIVE_CACHE_HIT:-false}" != "true" ]]; then
python3 - "$UPSTREAM" <<'PY'
from pathlib import Path
import sys
root = Path(sys.argv[1])

def replace(path, old, new):
    file = root / path
    text = file.read_text()
    if old not in text:
        raise SystemExit(f"Pinned upstream patch anchor missing: {path}: {old}")
    file.write_text(text.replace(old, new, 1))

replace("buildscripts/scripts/ffmpeg.sh",
        "--disable-static --enable-shared --enable-{gpl,version3}",
        "--disable-static --enable-shared --disable-gpl --enable-version3")
mpv_script_path = root / "buildscripts/scripts/mpv.sh"
mpv_script = mpv_script_path.read_text()
old_mpv_anchor = "--default-library shared " + chr(92)
if old_mpv_anchor not in mpv_script:
    raise SystemExit("Pinned mpv Meson setup anchor missing")
new_mpv_line = "--default-library shared " + chr(92) + "\n\t-Dgpl=false " + chr(92)
mpv_script = mpv_script.replace(old_mpv_anchor, new_mpv_line, 1)
mpv_lines = mpv_script.splitlines()
gpl_line = next((i for i, line in enumerate(mpv_lines) if "-Dgpl=false" in line), -1)
if gpl_line < 1 or not mpv_lines[gpl_line - 1].endswith(chr(92)):
    raise SystemExit("Invalid Meson continuation around -Dgpl=false")
if chr(92) + "n\t-Dgpl=false" in mpv_script:
    raise SystemExit("Literal backslash-n found in generated mpv.sh")
mpv_script_path.write_text(mpv_script)

pins = {
    "git clone https://github.com/videolan/dav1d":
        "git clone https://github.com/videolan/dav1d && git -C dav1d checkout 42b2b24fb8819f1ed3643aa9cf2a62f03868e3aa",
    "git clone https://github.com/FFmpeg/FFmpeg ffmpeg":
        "git clone https://github.com/FFmpeg/FFmpeg ffmpeg && git -C ffmpeg checkout 140fd653aed8cad774f991ba083e2d01e86420c7",
    "git clone --recurse-submodules https://gitlab.freedesktop.org/freetype/freetype.git freetype2 -b VER-${v_freetype//./-}":
        "git clone --recurse-submodules https://gitlab.freedesktop.org/freetype/freetype.git freetype2 -b VER-${v_freetype//./-} && git -C freetype2 checkout 526ec5c47b9ebccc4754c85ac0c0cdf7c85a5e9b && git -C freetype2 submodule update --init --recursive",
    "git clone https://github.com/libass/libass":
        "git clone https://github.com/libass/libass && git -C libass checkout bbb3c7f1570a4a021e52683f3fbdf74fe492ae84",
    "git clone --recursive https://github.com/haasn/libplacebo":
        "git clone --recursive https://github.com/haasn/libplacebo && git -C libplacebo checkout 1fd3c7bde7b943fe8985c893310b5269a09b46c5 && git -C libplacebo submodule update --init --recursive",
    "git clone https://github.com/mpv-player/mpv":
        "git clone https://github.com/mpv-player/mpv && git -C mpv checkout e48ac7ce08462f5e33af6ef9deeac6fa87eef01e",
}
download = root / "buildscripts/include/download-deps.sh"
body = download.read_text()
for old, new in pins.items():
    if old not in body:
        raise SystemExit(f"Dependency pin anchor missing: {old}")
    body = body.replace(old, new, 1)
download.write_text(body)
PY
  cd "$UPSTREAM/buildscripts"
  export IN_CI=1
  export DONT_BUILD_RELEASE=1
  export ANDROID_HOME="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}"
  test -n "$ANDROID_HOME"
  ./download.sh

  # Apply the compatibility patch only after download.sh has populated pinned sources.
  python3 "$ROOT/scripts/patch_mpv_ffmpeg8.py" \
    "$UPSTREAM/buildscripts/deps/mpv" "$UPSTREAM/buildscripts/deps/ffmpeg" \
    "$MPV_COMMIT" "$FFMPEG_COMMIT"

  verify_git_pin "$UPSTREAM" "$MPV_ANDROID_COMMIT"
  verify_git_pin "$UPSTREAM/buildscripts/deps/mpv" "$MPV_COMMIT"
  verify_git_pin "$UPSTREAM/buildscripts/deps/ffmpeg" "$FFMPEG_COMMIT"
  verify_git_pin "$UPSTREAM/buildscripts/deps/dav1d" "$DAV1D_COMMIT"
  verify_git_pin "$UPSTREAM/buildscripts/deps/libass" "$LIBASS_COMMIT"
  verify_git_pin "$UPSTREAM/buildscripts/deps/libplacebo" "$LIBPLACEBO_COMMIT"
  verify_git_pin "$UPSTREAM/buildscripts/deps/freetype2" "$FREETYPE_COMMIT"
  write_source_lock

  build_abi armv7l armeabi-v7a
  build_abi arm64 arm64-v8a
else
  verify_abi armv7l armeabi-v7a
  verify_abi arm64 arm64-v8a
fi

cat > "$NOTICE/THIRD_PARTY_NOTICES.md" <<'EOF'
# VELA LGPL-only native media notices

Native build uses the upstream mpv-android Android integration (MIT), mpv 0.40.0 (LGPL-2.1-or-later configuration), FFmpeg n8.0 (LGPL configuration), and the dependency versions pinned in the build manifest.

GPL and nonfree FFmpeg components are disabled. mpv is configured with `-Dgpl=false`. FFmpeg JNI and MediaCodec support are required and verified by the build script.

Source revisions:
- mpv-android: `6deb01cee00e347c8e72fc57dd61fbb43916a528`
- mpv: `e48ac7ce08462f5e33af6ef9deeac6fa87eef01e` (v0.40.0)
- FFmpeg: `140fd653aed8cad774f991ba083e2d01e86420c7` (n8.0)
- dav1d: `42b2b24fb8819f1ed3643aa9cf2a62f03868e3aa`
- libass: `bbb3c7f1570a4a021e52683f3fbdf74fe492ae84`
- libplacebo: `1fd3c7bde7b943fe8985c893310b5269a09b46c5`
- freetype: `526ec5c47b9ebccc4754c85ac0c0cdf7c85a5e9b`
- mbedTLS 3.6.5; FriBidi 1.0.16; HarfBuzz 12.2.0; libunibreak 6.1; Lua 5.2.4.

Retain the corresponding upstream license files and source archives with every redistributed binary release. This document is a summary, not a substitute for the full license texts.
EOF

cat > "$NOTICE/native-build-metadata.json" <<EOF
{
  "licenseProfile": "LGPL-only",
  "mpvGpl": false,
  "ffmpegGpl": false,
  "ffmpegNonfree": false,
  "ffmpegMediaCodec": true,
  "androidNdk": "29.0.14206865",
  "abis": ["armeabi-v7a", "arm64-v8a"],
  "mpvAndroidCommit": "$MPV_ANDROID_COMMIT",
  "mpvCommit": "$MPV_COMMIT",
  "ffmpegCommit": "$FFMPEG_COMMIT"
}
EOF

if [[ ! -x "$WORK/bin/syft" ]]; then
  mkdir -p "$WORK/bin"
  curl --connect-timeout 20 --max-time 180 --retry 5 --retry-all-errors --retry-delay 2 \
    -sSfL https://raw.githubusercontent.com/anchore/syft/v1.20.0/install.sh | sh -s -- -b "$WORK/bin" v1.20.0
fi
"$WORK/bin/syft" dir:"$UPSTREAM" -o spdx-json="$NOTICE/SBOM.spdx.json"
"$WORK/bin/syft" dir:"$DEST" -o spdx-json="$NOTICE/native-binaries.spdx.json"
python3 - "$NOTICE/SBOM.spdx.json" "$NOTICE/native-binaries.spdx.json" <<'PY'
import json, sys
for path in sys.argv[1:]:
    with open(path, encoding="utf-8") as stream:
        document = json.load(stream)
    if not document.get("spdxVersion", "").startswith("SPDX-"):
        raise SystemExit(f"Invalid SPDX document: {path}")
PY
tar -czf "$NOTICE/native-source-bundle.tar.gz" \
  --exclude="*/.git" --exclude="*/_build*" --exclude="*/build" \
  --exclude="*/sdk" --exclude="*/prefix" -C "$UPSTREAM" .
tar -tzf "$NOTICE/native-source-bundle.tar.gz" >/dev/null
test -s "$NOTICE/native-source-bundle.tar.gz"
test -s "$NOTICE/native-elf-isolation-report.txt"
grep -q 'armeabi-v7a.*libmpv.so' "$NOTICE/native-elf-isolation-report.txt"
grep -q 'arm64-v8a.*libmpv.so' "$NOTICE/native-elf-isolation-report.txt"
echo "LGPL-only dual-ABI native build completed; ELF report, SPDX SBOMs and source bundle verified." "$ffmpeg_build/config.h" || { echo "::error::FFmpeg GPL is not disabled for $abi"; grep -E 'CONFIG_(GPL|NONFREE|MEDIACODEC|JNI)' "$ffmpeg_build/config.h" || true; return 1; }
  grep -Eq '^#define CONFIG_NONFREE 0
  require_file "$mpv_build/meson-private/coredata.dat" "$abi mpv Meson configuration"
  local meson_config
  meson_config="$(meson configure "$mpv_build")"
  if ! grep -Eq 'gpl[[:space:]]+false' <<< "$meson_config"; then
    echo "::error::mpv GPL is not disabled for $abi"
    grep -i 'gpl' <<< "$meson_config" || true
    return 1
  fi
  local readelf="$UPSTREAM/buildscripts/sdk/android-ndk-r29/toolchains/llvm/prebuilt/linux-x86_64/bin/llvm-readelf"
  [[ -x "$readelf" ]] || { echo "::error::NDK llvm-readelf is missing or not executable: $readelf"; return 1; }
  local expected_machine="ARM"
  [[ "$arch" == "arm64" ]] && expected_machine="AArch64"
  local count=0
  for lib in "$DEST/$abi"/*.so; do
    test -s "$lib"
    local header
    header="$("$readelf" -h "$lib")"
    grep -q "Machine:.*$expected_machine" <<< "$header"
    elf_class="$(grep -m1 'Class:' <<< "$header" | awk '{print $2}')"
    machine="$(grep -m1 'Machine:' <<< "$header" | sed 's/^[[:space:]]*//')"
    printf "%s | %s | ELF%s | %s\n" "$abi" "$(basename "$lib")" "$elf_class" "$machine" >> "$NOTICE/native-elf-isolation-report.txt"
    count=$((count + 1))
  done
  test "$count" -ge 2
  echo "Verified $abi: $count shared libraries; FFmpeg GPL=0/nonfree=0; mpv gpl=false."
}


build_abi() {
  local arch="$1" abi="$2"
  ./buildall.sh --clean --arch "$arch" mpv-android
  local libdir
  libdir="$(find "$UPSTREAM/app/src/main" -type d -path "*/$abi" -print -quit)"
  test -n "$libdir"
  mkdir -p "$DEST/$abi"
  find "$libdir" -maxdepth 1 -type f -name '*.so' -exec cp -v '{}' "$DEST/$abi/" \;
  test -s "$DEST/$abi/libmpv.so"
  test -s "$DEST/$abi/libplayer.so"
  verify_abi "$arch" "$abi"
}

if [[ "${VELA_NATIVE_CACHE_HIT:-false}" != "true" ]]; then
python3 - "$UPSTREAM" <<'PY'
from pathlib import Path
import sys
root = Path(sys.argv[1])

def replace(path, old, new):
    file = root / path
    text = file.read_text()
    if old not in text:
        raise SystemExit(f"Pinned upstream patch anchor missing: {path}: {old}")
    file.write_text(text.replace(old, new, 1))

replace("buildscripts/scripts/ffmpeg.sh",
        "--disable-static --enable-shared --enable-{gpl,version3}",
        "--disable-static --enable-shared --disable-gpl --enable-version3")
mpv_script_path = root / "buildscripts/scripts/mpv.sh"
mpv_script = mpv_script_path.read_text()
old_mpv_anchor = "--default-library shared " + chr(92)
if old_mpv_anchor not in mpv_script:
    raise SystemExit("Pinned mpv Meson setup anchor missing")
new_mpv_line = "--default-library shared " + chr(92) + "\n\t-Dgpl=false " + chr(92)
mpv_script = mpv_script.replace(old_mpv_anchor, new_mpv_line, 1)
mpv_lines = mpv_script.splitlines()
gpl_line = next((i for i, line in enumerate(mpv_lines) if "-Dgpl=false" in line), -1)
if gpl_line < 1 or not mpv_lines[gpl_line - 1].endswith(chr(92)):
    raise SystemExit("Invalid Meson continuation around -Dgpl=false")
if chr(92) + "n\t-Dgpl=false" in mpv_script:
    raise SystemExit("Literal backslash-n found in generated mpv.sh")
mpv_script_path.write_text(mpv_script)

pins = {
    "git clone https://github.com/videolan/dav1d":
        "git clone https://github.com/videolan/dav1d && git -C dav1d checkout 42b2b24fb8819f1ed3643aa9cf2a62f03868e3aa",
    "git clone https://github.com/FFmpeg/FFmpeg ffmpeg":
        "git clone https://github.com/FFmpeg/FFmpeg ffmpeg && git -C ffmpeg checkout 140fd653aed8cad774f991ba083e2d01e86420c7",
    "git clone --recurse-submodules https://gitlab.freedesktop.org/freetype/freetype.git freetype2 -b VER-${v_freetype//./-}":
        "git clone --recurse-submodules https://gitlab.freedesktop.org/freetype/freetype.git freetype2 -b VER-${v_freetype//./-} && git -C freetype2 checkout 526ec5c47b9ebccc4754c85ac0c0cdf7c85a5e9b && git -C freetype2 submodule update --init --recursive",
    "git clone https://github.com/libass/libass":
        "git clone https://github.com/libass/libass && git -C libass checkout bbb3c7f1570a4a021e52683f3fbdf74fe492ae84",
    "git clone --recursive https://github.com/haasn/libplacebo":
        "git clone --recursive https://github.com/haasn/libplacebo && git -C libplacebo checkout 1fd3c7bde7b943fe8985c893310b5269a09b46c5 && git -C libplacebo submodule update --init --recursive",
    "git clone https://github.com/mpv-player/mpv":
        "git clone https://github.com/mpv-player/mpv && git -C mpv checkout e48ac7ce08462f5e33af6ef9deeac6fa87eef01e",
}
download = root / "buildscripts/include/download-deps.sh"
body = download.read_text()
for old, new in pins.items():
    if old not in body:
        raise SystemExit(f"Dependency pin anchor missing: {old}")
    body = body.replace(old, new, 1)
download.write_text(body)
PY
  cd "$UPSTREAM/buildscripts"
  export IN_CI=1
  export DONT_BUILD_RELEASE=1
  export ANDROID_HOME="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}"
  test -n "$ANDROID_HOME"
  ./download.sh

  # Apply the compatibility patch only after download.sh has populated pinned sources.
  python3 "$ROOT/scripts/patch_mpv_ffmpeg8.py" \
    "$UPSTREAM/buildscripts/deps/mpv" "$UPSTREAM/buildscripts/deps/ffmpeg" \
    "$MPV_COMMIT" "$FFMPEG_COMMIT"

  verify_git_pin "$UPSTREAM" "$MPV_ANDROID_COMMIT"
  verify_git_pin "$UPSTREAM/buildscripts/deps/mpv" "$MPV_COMMIT"
  verify_git_pin "$UPSTREAM/buildscripts/deps/ffmpeg" "$FFMPEG_COMMIT"
  verify_git_pin "$UPSTREAM/buildscripts/deps/dav1d" "$DAV1D_COMMIT"
  verify_git_pin "$UPSTREAM/buildscripts/deps/libass" "$LIBASS_COMMIT"
  verify_git_pin "$UPSTREAM/buildscripts/deps/libplacebo" "$LIBPLACEBO_COMMIT"
  verify_git_pin "$UPSTREAM/buildscripts/deps/freetype2" "$FREETYPE_COMMIT"
  write_source_lock

  build_abi armv7l armeabi-v7a
  build_abi arm64 arm64-v8a
else
  verify_abi armv7l armeabi-v7a
  verify_abi arm64 arm64-v8a
fi

cat > "$NOTICE/THIRD_PARTY_NOTICES.md" <<'EOF'
# VELA LGPL-only native media notices

Native build uses the upstream mpv-android Android integration (MIT), mpv 0.40.0 (LGPL-2.1-or-later configuration), FFmpeg n8.0 (LGPL configuration), and the dependency versions pinned in the build manifest.

GPL and nonfree FFmpeg components are disabled. mpv is configured with `-Dgpl=false`. FFmpeg JNI and MediaCodec support are required and verified by the build script.

Source revisions:
- mpv-android: `6deb01cee00e347c8e72fc57dd61fbb43916a528`
- mpv: `e48ac7ce08462f5e33af6ef9deeac6fa87eef01e` (v0.40.0)
- FFmpeg: `140fd653aed8cad774f991ba083e2d01e86420c7` (n8.0)
- dav1d: `42b2b24fb8819f1ed3643aa9cf2a62f03868e3aa`
- libass: `bbb3c7f1570a4a021e52683f3fbdf74fe492ae84`
- libplacebo: `1fd3c7bde7b943fe8985c893310b5269a09b46c5`
- freetype: `526ec5c47b9ebccc4754c85ac0c0cdf7c85a5e9b`
- mbedTLS 3.6.5; FriBidi 1.0.16; HarfBuzz 12.2.0; libunibreak 6.1; Lua 5.2.4.

Retain the corresponding upstream license files and source archives with every redistributed binary release. This document is a summary, not a substitute for the full license texts.
EOF

cat > "$NOTICE/native-build-metadata.json" <<EOF
{
  "licenseProfile": "LGPL-only",
  "mpvGpl": false,
  "ffmpegGpl": false,
  "ffmpegNonfree": false,
  "ffmpegMediaCodec": true,
  "androidNdk": "29.0.14206865",
  "abis": ["armeabi-v7a", "arm64-v8a"],
  "mpvAndroidCommit": "$MPV_ANDROID_COMMIT",
  "mpvCommit": "$MPV_COMMIT",
  "ffmpegCommit": "$FFMPEG_COMMIT"
}
EOF

if [[ ! -x "$WORK/bin/syft" ]]; then
  mkdir -p "$WORK/bin"
  curl --connect-timeout 20 --max-time 180 --retry 5 --retry-all-errors --retry-delay 2 \
    -sSfL https://raw.githubusercontent.com/anchore/syft/v1.20.0/install.sh | sh -s -- -b "$WORK/bin" v1.20.0
fi
"$WORK/bin/syft" dir:"$UPSTREAM" -o spdx-json="$NOTICE/SBOM.spdx.json"
"$WORK/bin/syft" dir:"$DEST" -o spdx-json="$NOTICE/native-binaries.spdx.json"
python3 - "$NOTICE/SBOM.spdx.json" "$NOTICE/native-binaries.spdx.json" <<'PY'
import json, sys
for path in sys.argv[1:]:
    with open(path, encoding="utf-8") as stream:
        document = json.load(stream)
    if not document.get("spdxVersion", "").startswith("SPDX-"):
        raise SystemExit(f"Invalid SPDX document: {path}")
PY
tar -czf "$NOTICE/native-source-bundle.tar.gz" \
  --exclude="*/.git" --exclude="*/_build*" --exclude="*/build" \
  --exclude="*/sdk" --exclude="*/prefix" -C "$UPSTREAM" .
tar -tzf "$NOTICE/native-source-bundle.tar.gz" >/dev/null
test -s "$NOTICE/native-source-bundle.tar.gz"
test -s "$NOTICE/native-elf-isolation-report.txt"
grep -q 'armeabi-v7a.*libmpv.so' "$NOTICE/native-elf-isolation-report.txt"
grep -q 'arm64-v8a.*libmpv.so' "$NOTICE/native-elf-isolation-report.txt"
echo "LGPL-only dual-ABI native build completed; ELF report, SPDX SBOMs and source bundle verified." "$ffmpeg_build/config.h" || { echo "::error::FFmpeg nonfree is not disabled for $abi"; grep -E 'CONFIG_(GPL|NONFREE|MEDIACODEC|JNI)' "$ffmpeg_build/config.h" || true; return 1; }
  grep -Eq '^#define CONFIG_MEDIACODEC 1
  require_file "$mpv_build/meson-private/coredata.dat" "$abi mpv Meson configuration"
  local meson_config
  meson_config="$(meson configure "$mpv_build")"
  if ! grep -Eq 'gpl[[:space:]]+false' <<< "$meson_config"; then
    echo "::error::mpv GPL is not disabled for $abi"
    grep -i 'gpl' <<< "$meson_config" || true
    return 1
  fi
  local readelf="$UPSTREAM/buildscripts/sdk/android-ndk-r29/toolchains/llvm/prebuilt/linux-x86_64/bin/llvm-readelf"
  [[ -x "$readelf" ]] || { echo "::error::NDK llvm-readelf is missing or not executable: $readelf"; return 1; }
  local expected_machine="ARM"
  [[ "$arch" == "arm64" ]] && expected_machine="AArch64"
  local count=0
  for lib in "$DEST/$abi"/*.so; do
    test -s "$lib"
    local header
    header="$("$readelf" -h "$lib")"
    grep -q "Machine:.*$expected_machine" <<< "$header"
    elf_class="$(grep -m1 'Class:' <<< "$header" | awk '{print $2}')"
    machine="$(grep -m1 'Machine:' <<< "$header" | sed 's/^[[:space:]]*//')"
    printf "%s | %s | ELF%s | %s\n" "$abi" "$(basename "$lib")" "$elf_class" "$machine" >> "$NOTICE/native-elf-isolation-report.txt"
    count=$((count + 1))
  done
  test "$count" -ge 2
  echo "Verified $abi: $count shared libraries; FFmpeg GPL=0/nonfree=0; mpv gpl=false."
}


build_abi() {
  local arch="$1" abi="$2"
  ./buildall.sh --clean --arch "$arch" mpv-android
  local libdir
  libdir="$(find "$UPSTREAM/app/src/main" -type d -path "*/$abi" -print -quit)"
  test -n "$libdir"
  mkdir -p "$DEST/$abi"
  find "$libdir" -maxdepth 1 -type f -name '*.so' -exec cp -v '{}' "$DEST/$abi/" \;
  test -s "$DEST/$abi/libmpv.so"
  test -s "$DEST/$abi/libplayer.so"
  verify_abi "$arch" "$abi"
}

if [[ "${VELA_NATIVE_CACHE_HIT:-false}" != "true" ]]; then
python3 - "$UPSTREAM" <<'PY'
from pathlib import Path
import sys
root = Path(sys.argv[1])

def replace(path, old, new):
    file = root / path
    text = file.read_text()
    if old not in text:
        raise SystemExit(f"Pinned upstream patch anchor missing: {path}: {old}")
    file.write_text(text.replace(old, new, 1))

replace("buildscripts/scripts/ffmpeg.sh",
        "--disable-static --enable-shared --enable-{gpl,version3}",
        "--disable-static --enable-shared --disable-gpl --enable-version3")
mpv_script_path = root / "buildscripts/scripts/mpv.sh"
mpv_script = mpv_script_path.read_text()
old_mpv_anchor = "--default-library shared " + chr(92)
if old_mpv_anchor not in mpv_script:
    raise SystemExit("Pinned mpv Meson setup anchor missing")
new_mpv_line = "--default-library shared " + chr(92) + "\n\t-Dgpl=false " + chr(92)
mpv_script = mpv_script.replace(old_mpv_anchor, new_mpv_line, 1)
mpv_lines = mpv_script.splitlines()
gpl_line = next((i for i, line in enumerate(mpv_lines) if "-Dgpl=false" in line), -1)
if gpl_line < 1 or not mpv_lines[gpl_line - 1].endswith(chr(92)):
    raise SystemExit("Invalid Meson continuation around -Dgpl=false")
if chr(92) + "n\t-Dgpl=false" in mpv_script:
    raise SystemExit("Literal backslash-n found in generated mpv.sh")
mpv_script_path.write_text(mpv_script)

pins = {
    "git clone https://github.com/videolan/dav1d":
        "git clone https://github.com/videolan/dav1d && git -C dav1d checkout 42b2b24fb8819f1ed3643aa9cf2a62f03868e3aa",
    "git clone https://github.com/FFmpeg/FFmpeg ffmpeg":
        "git clone https://github.com/FFmpeg/FFmpeg ffmpeg && git -C ffmpeg checkout 140fd653aed8cad774f991ba083e2d01e86420c7",
    "git clone --recurse-submodules https://gitlab.freedesktop.org/freetype/freetype.git freetype2 -b VER-${v_freetype//./-}":
        "git clone --recurse-submodules https://gitlab.freedesktop.org/freetype/freetype.git freetype2 -b VER-${v_freetype//./-} && git -C freetype2 checkout 526ec5c47b9ebccc4754c85ac0c0cdf7c85a5e9b && git -C freetype2 submodule update --init --recursive",
    "git clone https://github.com/libass/libass":
        "git clone https://github.com/libass/libass && git -C libass checkout bbb3c7f1570a4a021e52683f3fbdf74fe492ae84",
    "git clone --recursive https://github.com/haasn/libplacebo":
        "git clone --recursive https://github.com/haasn/libplacebo && git -C libplacebo checkout 1fd3c7bde7b943fe8985c893310b5269a09b46c5 && git -C libplacebo submodule update --init --recursive",
    "git clone https://github.com/mpv-player/mpv":
        "git clone https://github.com/mpv-player/mpv && git -C mpv checkout e48ac7ce08462f5e33af6ef9deeac6fa87eef01e",
}
download = root / "buildscripts/include/download-deps.sh"
body = download.read_text()
for old, new in pins.items():
    if old not in body:
        raise SystemExit(f"Dependency pin anchor missing: {old}")
    body = body.replace(old, new, 1)
download.write_text(body)
PY
  cd "$UPSTREAM/buildscripts"
  export IN_CI=1
  export DONT_BUILD_RELEASE=1
  export ANDROID_HOME="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}"
  test -n "$ANDROID_HOME"
  ./download.sh

  # Apply the compatibility patch only after download.sh has populated pinned sources.
  python3 "$ROOT/scripts/patch_mpv_ffmpeg8.py" \
    "$UPSTREAM/buildscripts/deps/mpv" "$UPSTREAM/buildscripts/deps/ffmpeg" \
    "$MPV_COMMIT" "$FFMPEG_COMMIT"

  verify_git_pin "$UPSTREAM" "$MPV_ANDROID_COMMIT"
  verify_git_pin "$UPSTREAM/buildscripts/deps/mpv" "$MPV_COMMIT"
  verify_git_pin "$UPSTREAM/buildscripts/deps/ffmpeg" "$FFMPEG_COMMIT"
  verify_git_pin "$UPSTREAM/buildscripts/deps/dav1d" "$DAV1D_COMMIT"
  verify_git_pin "$UPSTREAM/buildscripts/deps/libass" "$LIBASS_COMMIT"
  verify_git_pin "$UPSTREAM/buildscripts/deps/libplacebo" "$LIBPLACEBO_COMMIT"
  verify_git_pin "$UPSTREAM/buildscripts/deps/freetype2" "$FREETYPE_COMMIT"
  write_source_lock

  build_abi armv7l armeabi-v7a
  build_abi arm64 arm64-v8a
else
  verify_abi armv7l armeabi-v7a
  verify_abi arm64 arm64-v8a
fi

cat > "$NOTICE/THIRD_PARTY_NOTICES.md" <<'EOF'
# VELA LGPL-only native media notices

Native build uses the upstream mpv-android Android integration (MIT), mpv 0.40.0 (LGPL-2.1-or-later configuration), FFmpeg n8.0 (LGPL configuration), and the dependency versions pinned in the build manifest.

GPL and nonfree FFmpeg components are disabled. mpv is configured with `-Dgpl=false`. FFmpeg JNI and MediaCodec support are required and verified by the build script.

Source revisions:
- mpv-android: `6deb01cee00e347c8e72fc57dd61fbb43916a528`
- mpv: `e48ac7ce08462f5e33af6ef9deeac6fa87eef01e` (v0.40.0)
- FFmpeg: `140fd653aed8cad774f991ba083e2d01e86420c7` (n8.0)
- dav1d: `42b2b24fb8819f1ed3643aa9cf2a62f03868e3aa`
- libass: `bbb3c7f1570a4a021e52683f3fbdf74fe492ae84`
- libplacebo: `1fd3c7bde7b943fe8985c893310b5269a09b46c5`
- freetype: `526ec5c47b9ebccc4754c85ac0c0cdf7c85a5e9b`
- mbedTLS 3.6.5; FriBidi 1.0.16; HarfBuzz 12.2.0; libunibreak 6.1; Lua 5.2.4.

Retain the corresponding upstream license files and source archives with every redistributed binary release. This document is a summary, not a substitute for the full license texts.
EOF

cat > "$NOTICE/native-build-metadata.json" <<EOF
{
  "licenseProfile": "LGPL-only",
  "mpvGpl": false,
  "ffmpegGpl": false,
  "ffmpegNonfree": false,
  "ffmpegMediaCodec": true,
  "androidNdk": "29.0.14206865",
  "abis": ["armeabi-v7a", "arm64-v8a"],
  "mpvAndroidCommit": "$MPV_ANDROID_COMMIT",
  "mpvCommit": "$MPV_COMMIT",
  "ffmpegCommit": "$FFMPEG_COMMIT"
}
EOF

if [[ ! -x "$WORK/bin/syft" ]]; then
  mkdir -p "$WORK/bin"
  curl --connect-timeout 20 --max-time 180 --retry 5 --retry-all-errors --retry-delay 2 \
    -sSfL https://raw.githubusercontent.com/anchore/syft/v1.20.0/install.sh | sh -s -- -b "$WORK/bin" v1.20.0
fi
"$WORK/bin/syft" dir:"$UPSTREAM" -o spdx-json="$NOTICE/SBOM.spdx.json"
"$WORK/bin/syft" dir:"$DEST" -o spdx-json="$NOTICE/native-binaries.spdx.json"
python3 - "$NOTICE/SBOM.spdx.json" "$NOTICE/native-binaries.spdx.json" <<'PY'
import json, sys
for path in sys.argv[1:]:
    with open(path, encoding="utf-8") as stream:
        document = json.load(stream)
    if not document.get("spdxVersion", "").startswith("SPDX-"):
        raise SystemExit(f"Invalid SPDX document: {path}")
PY
tar -czf "$NOTICE/native-source-bundle.tar.gz" \
  --exclude="*/.git" --exclude="*/_build*" --exclude="*/build" \
  --exclude="*/sdk" --exclude="*/prefix" -C "$UPSTREAM" .
tar -tzf "$NOTICE/native-source-bundle.tar.gz" >/dev/null
test -s "$NOTICE/native-source-bundle.tar.gz"
test -s "$NOTICE/native-elf-isolation-report.txt"
grep -q 'armeabi-v7a.*libmpv.so' "$NOTICE/native-elf-isolation-report.txt"
grep -q 'arm64-v8a.*libmpv.so' "$NOTICE/native-elf-isolation-report.txt"
echo "LGPL-only dual-ABI native build completed; ELF report, SPDX SBOMs and source bundle verified." "$ffmpeg_build/config.h" || { echo "::error::FFmpeg MediaCodec is not enabled for $abi"; grep -E 'CONFIG_(GPL|NONFREE|MEDIACODEC|JNI)' "$ffmpeg_build/config.h" || true; return 1; }
  grep -Eq '^#define CONFIG_JNI 1
  require_file "$mpv_build/meson-private/coredata.dat" "$abi mpv Meson configuration"
  local meson_config
  meson_config="$(meson configure "$mpv_build")"
  if ! grep -Eq 'gpl[[:space:]]+false' <<< "$meson_config"; then
    echo "::error::mpv GPL is not disabled for $abi"
    grep -i 'gpl' <<< "$meson_config" || true
    return 1
  fi
  local readelf="$UPSTREAM/buildscripts/sdk/android-ndk-r29/toolchains/llvm/prebuilt/linux-x86_64/bin/llvm-readelf"
  [[ -x "$readelf" ]] || { echo "::error::NDK llvm-readelf is missing or not executable: $readelf"; return 1; }
  local expected_machine="ARM"
  [[ "$arch" == "arm64" ]] && expected_machine="AArch64"
  local count=0
  for lib in "$DEST/$abi"/*.so; do
    test -s "$lib"
    local header
    header="$("$readelf" -h "$lib")"
    grep -q "Machine:.*$expected_machine" <<< "$header"
    elf_class="$(grep -m1 'Class:' <<< "$header" | awk '{print $2}')"
    machine="$(grep -m1 'Machine:' <<< "$header" | sed 's/^[[:space:]]*//')"
    printf "%s | %s | ELF%s | %s\n" "$abi" "$(basename "$lib")" "$elf_class" "$machine" >> "$NOTICE/native-elf-isolation-report.txt"
    count=$((count + 1))
  done
  test "$count" -ge 2
  echo "Verified $abi: $count shared libraries; FFmpeg GPL=0/nonfree=0; mpv gpl=false."
}


build_abi() {
  local arch="$1" abi="$2"
  ./buildall.sh --clean --arch "$arch" mpv-android
  local libdir
  libdir="$(find "$UPSTREAM/app/src/main" -type d -path "*/$abi" -print -quit)"
  test -n "$libdir"
  mkdir -p "$DEST/$abi"
  find "$libdir" -maxdepth 1 -type f -name '*.so' -exec cp -v '{}' "$DEST/$abi/" \;
  test -s "$DEST/$abi/libmpv.so"
  test -s "$DEST/$abi/libplayer.so"
  verify_abi "$arch" "$abi"
}

if [[ "${VELA_NATIVE_CACHE_HIT:-false}" != "true" ]]; then
python3 - "$UPSTREAM" <<'PY'
from pathlib import Path
import sys
root = Path(sys.argv[1])

def replace(path, old, new):
    file = root / path
    text = file.read_text()
    if old not in text:
        raise SystemExit(f"Pinned upstream patch anchor missing: {path}: {old}")
    file.write_text(text.replace(old, new, 1))

replace("buildscripts/scripts/ffmpeg.sh",
        "--disable-static --enable-shared --enable-{gpl,version3}",
        "--disable-static --enable-shared --disable-gpl --enable-version3")
mpv_script_path = root / "buildscripts/scripts/mpv.sh"
mpv_script = mpv_script_path.read_text()
old_mpv_anchor = "--default-library shared " + chr(92)
if old_mpv_anchor not in mpv_script:
    raise SystemExit("Pinned mpv Meson setup anchor missing")
new_mpv_line = "--default-library shared " + chr(92) + "\n\t-Dgpl=false " + chr(92)
mpv_script = mpv_script.replace(old_mpv_anchor, new_mpv_line, 1)
mpv_lines = mpv_script.splitlines()
gpl_line = next((i for i, line in enumerate(mpv_lines) if "-Dgpl=false" in line), -1)
if gpl_line < 1 or not mpv_lines[gpl_line - 1].endswith(chr(92)):
    raise SystemExit("Invalid Meson continuation around -Dgpl=false")
if chr(92) + "n\t-Dgpl=false" in mpv_script:
    raise SystemExit("Literal backslash-n found in generated mpv.sh")
mpv_script_path.write_text(mpv_script)

pins = {
    "git clone https://github.com/videolan/dav1d":
        "git clone https://github.com/videolan/dav1d && git -C dav1d checkout 42b2b24fb8819f1ed3643aa9cf2a62f03868e3aa",
    "git clone https://github.com/FFmpeg/FFmpeg ffmpeg":
        "git clone https://github.com/FFmpeg/FFmpeg ffmpeg && git -C ffmpeg checkout 140fd653aed8cad774f991ba083e2d01e86420c7",
    "git clone --recurse-submodules https://gitlab.freedesktop.org/freetype/freetype.git freetype2 -b VER-${v_freetype//./-}":
        "git clone --recurse-submodules https://gitlab.freedesktop.org/freetype/freetype.git freetype2 -b VER-${v_freetype//./-} && git -C freetype2 checkout 526ec5c47b9ebccc4754c85ac0c0cdf7c85a5e9b && git -C freetype2 submodule update --init --recursive",
    "git clone https://github.com/libass/libass":
        "git clone https://github.com/libass/libass && git -C libass checkout bbb3c7f1570a4a021e52683f3fbdf74fe492ae84",
    "git clone --recursive https://github.com/haasn/libplacebo":
        "git clone --recursive https://github.com/haasn/libplacebo && git -C libplacebo checkout 1fd3c7bde7b943fe8985c893310b5269a09b46c5 && git -C libplacebo submodule update --init --recursive",
    "git clone https://github.com/mpv-player/mpv":
        "git clone https://github.com/mpv-player/mpv && git -C mpv checkout e48ac7ce08462f5e33af6ef9deeac6fa87eef01e",
}
download = root / "buildscripts/include/download-deps.sh"
body = download.read_text()
for old, new in pins.items():
    if old not in body:
        raise SystemExit(f"Dependency pin anchor missing: {old}")
    body = body.replace(old, new, 1)
download.write_text(body)
PY
  cd "$UPSTREAM/buildscripts"
  export IN_CI=1
  export DONT_BUILD_RELEASE=1
  export ANDROID_HOME="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}"
  test -n "$ANDROID_HOME"
  ./download.sh

  # Apply the compatibility patch only after download.sh has populated pinned sources.
  python3 "$ROOT/scripts/patch_mpv_ffmpeg8.py" \
    "$UPSTREAM/buildscripts/deps/mpv" "$UPSTREAM/buildscripts/deps/ffmpeg" \
    "$MPV_COMMIT" "$FFMPEG_COMMIT"

  verify_git_pin "$UPSTREAM" "$MPV_ANDROID_COMMIT"
  verify_git_pin "$UPSTREAM/buildscripts/deps/mpv" "$MPV_COMMIT"
  verify_git_pin "$UPSTREAM/buildscripts/deps/ffmpeg" "$FFMPEG_COMMIT"
  verify_git_pin "$UPSTREAM/buildscripts/deps/dav1d" "$DAV1D_COMMIT"
  verify_git_pin "$UPSTREAM/buildscripts/deps/libass" "$LIBASS_COMMIT"
  verify_git_pin "$UPSTREAM/buildscripts/deps/libplacebo" "$LIBPLACEBO_COMMIT"
  verify_git_pin "$UPSTREAM/buildscripts/deps/freetype2" "$FREETYPE_COMMIT"
  write_source_lock

  build_abi armv7l armeabi-v7a
  build_abi arm64 arm64-v8a
else
  verify_abi armv7l armeabi-v7a
  verify_abi arm64 arm64-v8a
fi

cat > "$NOTICE/THIRD_PARTY_NOTICES.md" <<'EOF'
# VELA LGPL-only native media notices

Native build uses the upstream mpv-android Android integration (MIT), mpv 0.40.0 (LGPL-2.1-or-later configuration), FFmpeg n8.0 (LGPL configuration), and the dependency versions pinned in the build manifest.

GPL and nonfree FFmpeg components are disabled. mpv is configured with `-Dgpl=false`. FFmpeg JNI and MediaCodec support are required and verified by the build script.

Source revisions:
- mpv-android: `6deb01cee00e347c8e72fc57dd61fbb43916a528`
- mpv: `e48ac7ce08462f5e33af6ef9deeac6fa87eef01e` (v0.40.0)
- FFmpeg: `140fd653aed8cad774f991ba083e2d01e86420c7` (n8.0)
- dav1d: `42b2b24fb8819f1ed3643aa9cf2a62f03868e3aa`
- libass: `bbb3c7f1570a4a021e52683f3fbdf74fe492ae84`
- libplacebo: `1fd3c7bde7b943fe8985c893310b5269a09b46c5`
- freetype: `526ec5c47b9ebccc4754c85ac0c0cdf7c85a5e9b`
- mbedTLS 3.6.5; FriBidi 1.0.16; HarfBuzz 12.2.0; libunibreak 6.1; Lua 5.2.4.

Retain the corresponding upstream license files and source archives with every redistributed binary release. This document is a summary, not a substitute for the full license texts.
EOF

cat > "$NOTICE/native-build-metadata.json" <<EOF
{
  "licenseProfile": "LGPL-only",
  "mpvGpl": false,
  "ffmpegGpl": false,
  "ffmpegNonfree": false,
  "ffmpegMediaCodec": true,
  "androidNdk": "29.0.14206865",
  "abis": ["armeabi-v7a", "arm64-v8a"],
  "mpvAndroidCommit": "$MPV_ANDROID_COMMIT",
  "mpvCommit": "$MPV_COMMIT",
  "ffmpegCommit": "$FFMPEG_COMMIT"
}
EOF

if [[ ! -x "$WORK/bin/syft" ]]; then
  mkdir -p "$WORK/bin"
  curl --connect-timeout 20 --max-time 180 --retry 5 --retry-all-errors --retry-delay 2 \
    -sSfL https://raw.githubusercontent.com/anchore/syft/v1.20.0/install.sh | sh -s -- -b "$WORK/bin" v1.20.0
fi
"$WORK/bin/syft" dir:"$UPSTREAM" -o spdx-json="$NOTICE/SBOM.spdx.json"
"$WORK/bin/syft" dir:"$DEST" -o spdx-json="$NOTICE/native-binaries.spdx.json"
python3 - "$NOTICE/SBOM.spdx.json" "$NOTICE/native-binaries.spdx.json" <<'PY'
import json, sys
for path in sys.argv[1:]:
    with open(path, encoding="utf-8") as stream:
        document = json.load(stream)
    if not document.get("spdxVersion", "").startswith("SPDX-"):
        raise SystemExit(f"Invalid SPDX document: {path}")
PY
tar -czf "$NOTICE/native-source-bundle.tar.gz" \
  --exclude="*/.git" --exclude="*/_build*" --exclude="*/build" \
  --exclude="*/sdk" --exclude="*/prefix" -C "$UPSTREAM" .
tar -tzf "$NOTICE/native-source-bundle.tar.gz" >/dev/null
test -s "$NOTICE/native-source-bundle.tar.gz"
test -s "$NOTICE/native-elf-isolation-report.txt"
grep -q 'armeabi-v7a.*libmpv.so' "$NOTICE/native-elf-isolation-report.txt"
grep -q 'arm64-v8a.*libmpv.so' "$NOTICE/native-elf-isolation-report.txt"
echo "LGPL-only dual-ABI native build completed; ELF report, SPDX SBOMs and source bundle verified." "$ffmpeg_build/config.h" || { echo "::error::FFmpeg JNI is not enabled for $abi"; grep -E 'CONFIG_(GPL|NONFREE|MEDIACODEC|JNI)' "$ffmpeg_build/config.h" || true; return 1; }
  require_file "$mpv_build/meson-private/coredata.dat" "$abi mpv Meson configuration"
  local meson_config
  meson_config="$(meson configure "$mpv_build")"
  if ! grep -Eq 'gpl[[:space:]]+false' <<< "$meson_config"; then
    echo "::error::mpv GPL is not disabled for $abi"
    grep -i 'gpl' <<< "$meson_config" || true
    return 1
  fi
  local readelf="$UPSTREAM/buildscripts/sdk/android-ndk-r29/toolchains/llvm/prebuilt/linux-x86_64/bin/llvm-readelf"
  [[ -x "$readelf" ]] || { echo "::error::NDK llvm-readelf is missing or not executable: $readelf"; return 1; }
  local expected_machine="ARM"
  [[ "$arch" == "arm64" ]] && expected_machine="AArch64"
  local count=0
  for lib in "$DEST/$abi"/*.so; do
    test -s "$lib"
    local header
    header="$("$readelf" -h "$lib")"
    grep -q "Machine:.*$expected_machine" <<< "$header"
    elf_class="$(grep -m1 'Class:' <<< "$header" | awk '{print $2}')"
    machine="$(grep -m1 'Machine:' <<< "$header" | sed 's/^[[:space:]]*//')"
    printf "%s | %s | ELF%s | %s\n" "$abi" "$(basename "$lib")" "$elf_class" "$machine" >> "$NOTICE/native-elf-isolation-report.txt"
    count=$((count + 1))
  done
  test "$count" -ge 2
  echo "Verified $abi: $count shared libraries; FFmpeg GPL=0/nonfree=0; mpv gpl=false."
}


build_abi() {
  local arch="$1" abi="$2"
  ./buildall.sh --clean --arch "$arch" mpv-android
  local libdir
  libdir="$(find "$UPSTREAM/app/src/main" -type d -path "*/$abi" -print -quit)"
  test -n "$libdir"
  mkdir -p "$DEST/$abi"
  find "$libdir" -maxdepth 1 -type f -name '*.so' -exec cp -v '{}' "$DEST/$abi/" \;
  test -s "$DEST/$abi/libmpv.so"
  test -s "$DEST/$abi/libplayer.so"
  verify_abi "$arch" "$abi"
}

if [[ "${VELA_NATIVE_CACHE_HIT:-false}" != "true" ]]; then
python3 - "$UPSTREAM" <<'PY'
from pathlib import Path
import sys
root = Path(sys.argv[1])

def replace(path, old, new):
    file = root / path
    text = file.read_text()
    if old not in text:
        raise SystemExit(f"Pinned upstream patch anchor missing: {path}: {old}")
    file.write_text(text.replace(old, new, 1))

replace("buildscripts/scripts/ffmpeg.sh",
        "--disable-static --enable-shared --enable-{gpl,version3}",
        "--disable-static --enable-shared --disable-gpl --enable-version3")
mpv_script_path = root / "buildscripts/scripts/mpv.sh"
mpv_script = mpv_script_path.read_text()
old_mpv_anchor = "--default-library shared " + chr(92)
if old_mpv_anchor not in mpv_script:
    raise SystemExit("Pinned mpv Meson setup anchor missing")
new_mpv_line = "--default-library shared " + chr(92) + "\n\t-Dgpl=false " + chr(92)
mpv_script = mpv_script.replace(old_mpv_anchor, new_mpv_line, 1)
mpv_lines = mpv_script.splitlines()
gpl_line = next((i for i, line in enumerate(mpv_lines) if "-Dgpl=false" in line), -1)
if gpl_line < 1 or not mpv_lines[gpl_line - 1].endswith(chr(92)):
    raise SystemExit("Invalid Meson continuation around -Dgpl=false")
if chr(92) + "n\t-Dgpl=false" in mpv_script:
    raise SystemExit("Literal backslash-n found in generated mpv.sh")
mpv_script_path.write_text(mpv_script)

pins = {
    "git clone https://github.com/videolan/dav1d":
        "git clone https://github.com/videolan/dav1d && git -C dav1d checkout 42b2b24fb8819f1ed3643aa9cf2a62f03868e3aa",
    "git clone https://github.com/FFmpeg/FFmpeg ffmpeg":
        "git clone https://github.com/FFmpeg/FFmpeg ffmpeg && git -C ffmpeg checkout 140fd653aed8cad774f991ba083e2d01e86420c7",
    "git clone --recurse-submodules https://gitlab.freedesktop.org/freetype/freetype.git freetype2 -b VER-${v_freetype//./-}":
        "git clone --recurse-submodules https://gitlab.freedesktop.org/freetype/freetype.git freetype2 -b VER-${v_freetype//./-} && git -C freetype2 checkout 526ec5c47b9ebccc4754c85ac0c0cdf7c85a5e9b && git -C freetype2 submodule update --init --recursive",
    "git clone https://github.com/libass/libass":
        "git clone https://github.com/libass/libass && git -C libass checkout bbb3c7f1570a4a021e52683f3fbdf74fe492ae84",
    "git clone --recursive https://github.com/haasn/libplacebo":
        "git clone --recursive https://github.com/haasn/libplacebo && git -C libplacebo checkout 1fd3c7bde7b943fe8985c893310b5269a09b46c5 && git -C libplacebo submodule update --init --recursive",
    "git clone https://github.com/mpv-player/mpv":
        "git clone https://github.com/mpv-player/mpv && git -C mpv checkout e48ac7ce08462f5e33af6ef9deeac6fa87eef01e",
}
download = root / "buildscripts/include/download-deps.sh"
body = download.read_text()
for old, new in pins.items():
    if old not in body:
        raise SystemExit(f"Dependency pin anchor missing: {old}")
    body = body.replace(old, new, 1)
download.write_text(body)
PY
  cd "$UPSTREAM/buildscripts"
  export IN_CI=1
  export DONT_BUILD_RELEASE=1
  export ANDROID_HOME="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}"
  test -n "$ANDROID_HOME"
  ./download.sh

  # Apply the compatibility patch only after download.sh has populated pinned sources.
  python3 "$ROOT/scripts/patch_mpv_ffmpeg8.py" \
    "$UPSTREAM/buildscripts/deps/mpv" "$UPSTREAM/buildscripts/deps/ffmpeg" \
    "$MPV_COMMIT" "$FFMPEG_COMMIT"

  verify_git_pin "$UPSTREAM" "$MPV_ANDROID_COMMIT"
  verify_git_pin "$UPSTREAM/buildscripts/deps/mpv" "$MPV_COMMIT"
  verify_git_pin "$UPSTREAM/buildscripts/deps/ffmpeg" "$FFMPEG_COMMIT"
  verify_git_pin "$UPSTREAM/buildscripts/deps/dav1d" "$DAV1D_COMMIT"
  verify_git_pin "$UPSTREAM/buildscripts/deps/libass" "$LIBASS_COMMIT"
  verify_git_pin "$UPSTREAM/buildscripts/deps/libplacebo" "$LIBPLACEBO_COMMIT"
  verify_git_pin "$UPSTREAM/buildscripts/deps/freetype2" "$FREETYPE_COMMIT"
  write_source_lock

  build_abi armv7l armeabi-v7a
  build_abi arm64 arm64-v8a
else
  verify_abi armv7l armeabi-v7a
  verify_abi arm64 arm64-v8a
fi

cat > "$NOTICE/THIRD_PARTY_NOTICES.md" <<'EOF'
# VELA LGPL-only native media notices

Native build uses the upstream mpv-android Android integration (MIT), mpv 0.40.0 (LGPL-2.1-or-later configuration), FFmpeg n8.0 (LGPL configuration), and the dependency versions pinned in the build manifest.

GPL and nonfree FFmpeg components are disabled. mpv is configured with `-Dgpl=false`. FFmpeg JNI and MediaCodec support are required and verified by the build script.

Source revisions:
- mpv-android: `6deb01cee00e347c8e72fc57dd61fbb43916a528`
- mpv: `e48ac7ce08462f5e33af6ef9deeac6fa87eef01e` (v0.40.0)
- FFmpeg: `140fd653aed8cad774f991ba083e2d01e86420c7` (n8.0)
- dav1d: `42b2b24fb8819f1ed3643aa9cf2a62f03868e3aa`
- libass: `bbb3c7f1570a4a021e52683f3fbdf74fe492ae84`
- libplacebo: `1fd3c7bde7b943fe8985c893310b5269a09b46c5`
- freetype: `526ec5c47b9ebccc4754c85ac0c0cdf7c85a5e9b`
- mbedTLS 3.6.5; FriBidi 1.0.16; HarfBuzz 12.2.0; libunibreak 6.1; Lua 5.2.4.

Retain the corresponding upstream license files and source archives with every redistributed binary release. This document is a summary, not a substitute for the full license texts.
EOF

cat > "$NOTICE/native-build-metadata.json" <<EOF
{
  "licenseProfile": "LGPL-only",
  "mpvGpl": false,
  "ffmpegGpl": false,
  "ffmpegNonfree": false,
  "ffmpegMediaCodec": true,
  "androidNdk": "29.0.14206865",
  "abis": ["armeabi-v7a", "arm64-v8a"],
  "mpvAndroidCommit": "$MPV_ANDROID_COMMIT",
  "mpvCommit": "$MPV_COMMIT",
  "ffmpegCommit": "$FFMPEG_COMMIT"
}
EOF

if [[ ! -x "$WORK/bin/syft" ]]; then
  mkdir -p "$WORK/bin"
  curl --connect-timeout 20 --max-time 180 --retry 5 --retry-all-errors --retry-delay 2 \
    -sSfL https://raw.githubusercontent.com/anchore/syft/v1.20.0/install.sh | sh -s -- -b "$WORK/bin" v1.20.0
fi
"$WORK/bin/syft" dir:"$UPSTREAM" -o spdx-json="$NOTICE/SBOM.spdx.json"
"$WORK/bin/syft" dir:"$DEST" -o spdx-json="$NOTICE/native-binaries.spdx.json"
python3 - "$NOTICE/SBOM.spdx.json" "$NOTICE/native-binaries.spdx.json" <<'PY'
import json, sys
for path in sys.argv[1:]:
    with open(path, encoding="utf-8") as stream:
        document = json.load(stream)
    if not document.get("spdxVersion", "").startswith("SPDX-"):
        raise SystemExit(f"Invalid SPDX document: {path}")
PY
tar -czf "$NOTICE/native-source-bundle.tar.gz" \
  --exclude="*/.git" --exclude="*/_build*" --exclude="*/build" \
  --exclude="*/sdk" --exclude="*/prefix" -C "$UPSTREAM" .
tar -tzf "$NOTICE/native-source-bundle.tar.gz" >/dev/null
test -s "$NOTICE/native-source-bundle.tar.gz"
test -s "$NOTICE/native-elf-isolation-report.txt"
grep -q 'armeabi-v7a.*libmpv.so' "$NOTICE/native-elf-isolation-report.txt"
grep -q 'arm64-v8a.*libmpv.so' "$NOTICE/native-elf-isolation-report.txt"
echo "LGPL-only dual-ABI native build completed; ELF report, SPDX SBOMs and source bundle verified."