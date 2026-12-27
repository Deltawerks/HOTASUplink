# Third-party notices

The HOTAS Uplink license covers only the material DeltaWerks has the right to license. Third-party software, fonts and other separately licensed content keep their own terms. Nothing in the app license limits those rights.

| Component | License | License file in the Windows download |
| --- | --- | --- |
| Three.js | MIT | `resources/app/node_modules/three/LICENSE` |
| Mapbox Earcut 3.0.2, included in Three.js | ISC | Full notice below |
| esbuild generated helpers | MIT | `LICENSE-esbuild.txt` beside the app |
| Barlow Regular, Medium, SemiBold and Bold | SIL Open Font License 1.1 | `resources/app/assets/fonts/barlow/LICENSE` |

## Runtime and prior Windows releases

The Windows ZIP includes [Electron 45.4.1](https://github.com/electron/electron/releases/tag/v45.4.1). Its unchanged executable, MIT licence and third-party credits are in `runtime/electron.exe`, `runtime/LICENSE` and `runtime/LICENSES.chromium.html`. The Code ZIP unpacks this same directory locally. Neither launcher downloads a runtime.

Electron includes Blink/WebKit code under the [GNU Library GPL v2](LICENSE-Library-GPL-2.txt) and [GNU Lesser GPL v2.1](LICENSE-LGPL-2.1.txt), Mozilla Public License components and other separately licensed software. It dynamically loads [FFmpeg](https://ffmpeg.org/), copyright the FFmpeg developers, under LGPL 2.1 or later. See FFmpeg-CREDITS.txt and Opus-COPYING.txt. Cisco's OpenH264 notice appears in the Chromium credits. Codec copyright notices do not grant patent clearance.

| FFmpeg library | Build | SHA-256 |
| --- | --- | --- |
| 0.11.0 through 0.11.2 `runtime/ffmpeg.dll` | Official Electron 45.4.1 Chromium-brand Windows x64 DLL, without FFmpeg AAC or H.264 decoders | `fbe405ba67346a5a6cd131aba8a4821720eb03c55b5c98cdb6e70caadd264c2e` |
| Earlier `ffmpeg.dll` | Original Electron 45.4.1 Windows x64 runtime DLL | `f77b7b9c729184323cf4b61f60ab71b77f5eb96cb1aa18cc1a583d10d65a8bc3` |

Both official DLLs use the same patched library sources with different settings. The component archive supplies Blink and other covered sources, notices, patch queues and build instructions. Rebuilding Electron with modified Blink also requires the Chromium build tree and its dependencies. The component archive alone does not contain a complete host or relinkable object files.

Download the two source archives in the **Assets** section of the [0.11.2 release](https://github.com/Deltawerks/HOTASUplink-Downloads/releases/tag/v0.11.2) without an account. These are also for recipients of earlier HOTAS Uplink versions using that same runtime. Both archives are separate from GitHub’s automatic repository archives.

- [FFmpeg, patches, build instructions and related library sources](https://github.com/Deltawerks/HOTASUplink-Downloads/releases/download/v0.11.2/FFmpeg-electron-45.4.1-win32-x64-both-sources.zip)
- [Other covered components including Mozilla Public License 2.0 files](https://github.com/Deltawerks/HOTASUplink-Downloads/releases/download/v0.11.2/Electron-45.4.1-Chromium-156.0.8078.100-component-sources.zip)

**To use a modified runtime** with 0.11.0 through 0.11.2, extract a fresh Windows release ZIP. To replace FFmpeg, put a compatible DLL in `runtime` beside `electron.exe`. To replace the whole host, use a compatible build in `runtime` or set `HOTAS_UPLINK_ELECTRON` to your trusted build's absolute path to `electron.exe`. You can also pass the full path to `resources/app` as the first argument to that executable. The bytecode requires compatible Windows x64 V8 versions, flags and snapshots. The launcher accepts compatible local replacements without a signature or hash restriction. For an earlier fully bundled release, use its own copy of `ffmpeg.dll` beside the **inner** HOTAS Uplink.exe or copy its `resources/app` directory to a separately rebuilt compatible host. Disable app updates when testing a particular build. The [license](LICENSE) preserves applicable modification, relinking and debugging rights.

The Barlow fonts are copyright 2017 The Barlow Project Authors. Three.js is bundled with the viewer. Its MIT terms are included separately. The Mapbox notice below also applies to earlier Windows downloads containing Earcut.

## Mapbox Earcut

Three.js includes [Earcut 3.0.2](https://github.com/mapbox/earcut/tree/v3.0.2) in its geometry code. Its [license](https://github.com/mapbox/earcut/blob/v3.0.2/LICENSE) follows.

```text
ISC License

Copyright (c) 2024, Mapbox

Permission to use, copy, modify, and/or distribute this software for any purpose
with or without fee is hereby granted, provided that the above copyright notice
and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH
REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND
FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT,
INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS
OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER
TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF
THIS SOFTWARE.
```

## Controller models

HOTAS Uplink is an unofficial, independent DeltaWerks tool for the Star Citizen community. Product names and marks identify compatible hardware and software. Their owners retain their rights. No manufacturer or game publisher endorsement is implied.

The detailed controllers were generated using [Meshy](https://www.meshy.ai/) from photographic references and adapted by DeltaWerks. They include the VKB sticks and SEM, VIRPIL ALPHA Prime sticks, Thrustmaster T.16000M sticks, Apache Button Box, X56 stick and throttle, Thrustmaster SOL-R 2 Duo, Logitech G Pro Flight Rudder Pedals and VIRPIL R1-FALCON pedals. Edits include optimization, clean-up and left-hand adaptations. Input photographs are excluded.

Logitech, Logi and their logos are trademarks or registered trademarks of Logitech Europe S.A. and its affiliates in the US and elsewhere. All other marks belong to their owners.

The [app license](LICENSE) applies only to material DeltaWerks has authority to license. It preserves prior rights including those in the 0.4.0 VKB assets. If any source model was separately made available under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) or [CC0](https://creativecommons.org/publicdomain/zero/1.0/), those rights continue for that material. This notice makes no new Creative Commons dedication.
