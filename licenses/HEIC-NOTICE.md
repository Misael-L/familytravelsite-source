# HEIC image decoder notices

The website's local `heic-to` 1.6.7-family.1 fork includes libheif 1.23.7 and libde265 1.1.3 compiled to WebAssembly. These embedded components are not separate npm dependencies. The fork modifies the original wrapper to use bounded, single-use workers while retaining its conversion API.

- **heic-to** — Hopper Gee and contributors; GNU LGPL version 3 or later. [Exact wrapper source](https://github.com/hoppergee/heic-to/tree/78345a3fcdb4a1d70d513fce2646aeff0127f7ba), [license](https://github.com/hoppergee/heic-to/blob/78345a3fcdb4a1d70d513fce2646aeff0127f7ba/LICENSE).
- **libheif** — Copyright (c) 2017–2025 Dirk Farin and other libheif contributors; GNU LGPL version 3 or later. [Exact library source](https://github.com/strukturag/libheif/tree/12a259a5882dd99d45ec5fc77e296a3b620d1e2e), [COPYING](https://github.com/strukturag/libheif/blob/12a259a5882dd99d45ec5fc77e296a3b620d1e2e/COPYING).
- **libde265** — Copyright (c) 2013–2014 struktur AG, Dirk Farin and other libde265 contributors; GNU LGPL version 3 or later. [Exact library source](https://github.com/strukturag/libde265/tree/ba62bf4cfb3242f3bf0a45617ff09e35236e4d82), [COPYING](https://github.com/strukturag/libde265/blob/ba62bf4cfb3242f3bf0a45617ff09e35236e4d82/COPYING).

The libraries are provided without warranty under their respective licenses. Complete [GNU GPLv3](/legal/GPL-3.0.txt) and [GNU LGPLv3](/legal/LGPL-3.0.txt) texts are provided with this website. The generated [third-party notices](/third-party-licenses.md) retain the wrapper's original license preamble.

The application's source license does not replace these libraries' terms or restrict modification or reverse engineering for debugging modifications to the libraries.

Download the [complete modified decoder source and rebuild tools](/legal/heic-codec-source.tar.gz), including both checksum-pinned C/C++ source releases and their licenses. The [wrapper license](/legal/HEIC-LICENSE.txt) is retained.
