#!/usr/bin/env bash
# 队长辅助系统-第二代 引擎构建：原生 exe（自检）+ WebAssembly（手机网页）
# 两套工具链按本机路径修改下面两行（或设环境变量）：
#   W64DEVKIT_BIN=/path/to/w64devkit/bin
#   EMSDK_ENV=/path/to/emsdk/emsdk_env.sh
set -e
cd "$(dirname "$0")"
mkdir -p bin/wasm out
export PATH="${W64DEVKIT_BIN:-_cppbuild/tools/w64devkit/bin}:$PATH"
g++ -std=c++17 -O2 -static -municode -finput-charset=UTF-8 -I tools -I src src/main.cpp -o bin/captain.exe
echo "built bin/captain.exe"
# shellcheck disable=SC1090
source "${EMSDK_ENV:-_v3build/tools/emsdk/emsdk_env.sh}" >/dev/null 2>&1 || true
emcc -O2 -std=c++17 --no-entry -I tools -I src src/wasm_entry.cpp -o bin/wasm/captain.js \
  -sMODULARIZE=1 -sEXPORT_NAME=createCaptain \
  -sEXPORTED_FUNCTIONS=_cc_init,_cc_run,_cc_free,_malloc,_free \
  -sEXPORTED_RUNTIME_METHODS=ccall,cwrap,UTF8ToString,stringToUTF8,lengthBytesUTF8 \
  -sENVIRONMENT=web,worker -sSTACK_SIZE=1048576 -sINITIAL_MEMORY=33554432
echo "built bin/wasm/captain.js + captain.wasm"
ls -la bin/wasm
