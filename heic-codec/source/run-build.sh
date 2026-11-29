#!/bin/bash
set -euo pipefail
emcc --version
if [ ! -d /work/build/libde265-1.1.3 ]; then tar -xzf /work/build/libde265-1.1.3.tar.gz -C /work/build; fi
emcmake cmake -S /work/build/libde265-1.1.3 -B /work/de265-build -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=OFF -DENABLE_DECODER=OFF -DENABLE_ENCODER=OFF -DENABLE_SHERLOCK265=OFF -DENABLE_SDL=OFF -DENABLE_SIMD=OFF -DDE265_LOG_LEVEL=none -DCMAKE_INSTALL_PREFIX=/work/de265-install
cmake --build /work/de265-build --target install -j4
cd /work/build
bash /work/compile-codec.sh /work/src/libheif-1.23.7
