# Third-Party Licenses / 第三方许可证

MeTerm uses the following open-source projects. We are grateful to their authors and contributors.

MeTerm 使用了以下开源项目，感谢它们的作者和贡献者。

---

## Lucide

[Lucide](https://lucide.dev/) supplies interface icons.

```text
ISC License

Copyright (c) 2026 Lucide Icons and Contributors

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF
OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.

---

The following Lucide icons are derived from the Feather project:

airplay, alert-circle, alert-octagon, alert-triangle, aperture, arrow-down-circle, arrow-down-left, arrow-down-right, arrow-down, arrow-left-circle, arrow-left, arrow-right-circle, arrow-right, arrow-up-circle, arrow-up-left, arrow-up-right, arrow-up, at-sign, calendar, cast, check, chevron-down, chevron-left, chevron-right, chevron-up, chevrons-down, chevrons-left, chevrons-right, chevrons-up, circle, clipboard, clock, code, columns, command, compass, corner-down-left, corner-down-right, corner-left-down, corner-left-up, corner-right-down, corner-right-up, corner-up-left, corner-up-right, crosshair, database, divide-circle, divide-square, dollar-sign, download, external-link, feather, frown, hash, headphones, help-circle, info, italic, key, layout, life-buoy, link-2, link, loader, lock, log-in, log-out, maximize, meh, minimize, minimize-2, minus-circle, minus-square, minus, monitor, moon, more-horizontal, more-vertical, move, music, navigation-2, navigation, octagon, pause-circle, percent, plus-circle, plus-square, plus, power, radio, rss, search, server, share, shopping-bag, sidebar, smartphone, smile, square, table-2, tablet, target, terminal, trash-2, trash, triangle, tv, type, upload, x-circle, x-octagon, x-square, x, zoom-in, zoom-out

The MIT License (MIT) (for the icons listed above)

Copyright (c) 2013-present Cole Bemis

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

---

## tldr-pages

- **Project**: https://github.com/tldr-pages/tldr
- **Integration**: Runtime download of community-maintained command documentation
- **License (code)**: MIT License
- **License (content)**: [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- **Usage**: Command help pages displayed in the app are sourced from the tldr-pages project. Content is downloaded at runtime from GitHub Releases and cached locally.

> The tldr-pages content is licensed under Creative Commons Attribution 4.0 International (CC BY 4.0). As required by the license, MeTerm attributes the content to the tldr-pages project in the UI.

---

## SearXNG

- **Project**: https://github.com/searxng/searxng
- **Integration**: Remote API calls to user-configured SearXNG instances
- **License**: [AGPL-3.0](https://www.gnu.org/licenses/agpl-3.0.html)
- **Usage**: MeTerm calls the SearXNG JSON search API for web search functionality. No SearXNG source code is included or distributed. Users must provide their own SearXNG instance URL.

> MeTerm does not embed, modify, or distribute SearXNG software. It only communicates with SearXNG instances via their public HTTP API.

---

## Windows Terminal (ConPTY / OpenConsole)

- **Project**: https://github.com/microsoft/terminal
- **Integration**: Bundled binaries (`conpty.dll`, `OpenConsole.exe`) in Windows builds
- **License**: [MIT License](https://github.com/microsoft/terminal/blob/main/LICENSE)
- **Usage**: MeTerm bundles ConPTY DLL and OpenConsole.exe from Microsoft's Windows Terminal project to provide native pseudo-console support on Windows. The DLL is loaded by the in-process Rust terminal backend.

> Copyright (c) Microsoft Corporation. All rights reserved. Licensed under the MIT License.

---

## Nerd Fonts (Symbols Only)

- **Project**: https://github.com/ryanoasis/nerd-fonts
- **Integration**: Bundled font file (`desktop/src/fonts/symbols-nerd-font-mono.woff2`, converted from `SymbolsNerdFontMono-Regular.ttf` of release v3.4.0)
- **License**: [MIT License](https://github.com/ryanoasis/nerd-fonts/blob/master/LICENSE); the bundled icon sets keep their own upstream licenses as listed by Nerd Fonts
- **Usage**: Fallback font for Nerd Font icons when "Nerd Font Icons" is enabled.

> Copyright (c) 2014 Ryan L McIntyre.

---

## xterm.js

- **Project**: https://github.com/xtermjs/xterm.js
- **License**: MIT License
- **Usage**: Terminal emulator component used for SSH, local terminal, and remote sessions.

---

## Tauri

- **Project**: https://github.com/tauri-apps/tauri
- **License**: MIT License / Apache-2.0
- **Usage**: Desktop application framework (Rust backend + WebView frontend).

---

## CodeMirror 6

- **Project**: <https://github.com/codemirror/dev>
- **License**: MIT License
- **Usage**: Code editor component used for remote file editing via SFTP, providing syntax highlighting, line numbers, and editing capabilities.

---

## Additional Dependencies

MeTerm relies on numerous open-source packages managed through npm (Node.js) and Cargo (Rust). Their respective licenses can be inspected via:

```bash
# Node.js dependencies
cd desktop && npx license-checker --summary

# Rust dependencies
cd desktop/src-tauri && cargo license
```

All dependencies are used in compliance with their respective licenses.

---

_Last updated: 2026-12-17_
