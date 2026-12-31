# myousic

Desktop OpenSubsonic / Navidrome client built with Electron, React, and oatis-style v4.2.
Runs locally on Windows with a 2 GB disk cache, global media keys, system tray controls, and a circular Web Audio visualizer.

![myousic library in Carbon theme](docs/screenshots/home-carbon.png)

## Screenshots

Fullscreen Web Audio visualizer (Vivi pixel cloud reacting to real-time FFT bands):

![Fullscreen circular Vivi audio visualizer](docs/screenshots/visualizer-carbon.png)

Light `Field` theme (album view + FLAC readout):

![Album view in Field theme](docs/screenshots/album-field.png)

Ultra-compact mini-player (activates automatically below `520x440`, down to `340x240`):

<img src="docs/screenshots/mini-player.png" alt="Ultra-compact mini-player" width="420" />

## What it does

- **OpenSubsonic / Navidrome client**: authenticates with MD5 salted tokens (`API 1.16.1`), supports `raw` lossless streaming and `opus 128k` transcoding, scrobbling, search, albums, artists, playlists, and drag-and-drop queue reordering.
- **Cloudflare WAF & CORS bypass in Electron**: injects an optional `X-Music-Key` header in the main process (`webRequest`) without triggering `OPTIONS` preflight failures, and normalizes CORS headers for your server origin so Web Audio `AnalyserNode` works on streams out of the box.
- **2 GB LRU disk cache**: caches cover art persistently across restarts via a custom `myousic-cache://` protocol. For `raw` tracks, preloads the first ~12 seconds (`256 KB - 2 MB`) of the next queued track and stitches the rest of the byte range from the server on playback.
- **Playlists first**: create and delete playlists, add tracks or whole albums, pin as many playlists as you want to the sidebar, and keep the last 3 played unpinned playlists listed underneath.
- **Desktop controls**: custom frameless titlebar, collapsible sidebar, system tray playback menu, optional minimize-to-tray on close, global hardware media keys (`MediaPlayPause`, `MediaNextTrack`, `MediaPreviousTrack`, `MediaStop`), and GitHub auto-updates via `electron-updater`.
- **Dual theme**: `Carbon` (dark), `Field` (light), or OS auto-sync.

## Download

Grab the Windows x64 build from [Releases](https://github.com/Oatis123/MyousicWeb/releases):

- `myousic-0.1.0-setup.exe` (NSIS installer, supports automatic updates)
- `myousic-0.1.0-portable.exe` (standalone portable binary)

## Development

Requires Node.js 20+.

```bash
git clone https://github.com/Oatis123/MyousicWeb.git
cd MyousicWeb
npm install
npm run dev
```

Build and package for Windows:

```bash
npm run build   # typecheck + Vite + Electron main/preload
npm run dist    # Windows NSIS installer, portable .exe, and latest.yml in release/
```

## Shortcuts

| Key | Action |
|---|---|
| `Space` | Play / Pause |
| `Left` / `Right` | Seek -5s / +5s |
| `Shift + Left` / `Right` | Previous / Next track |
| `M` | Mute / Unmute |
| `Q` | Toggle queue |
| `F` | Toggle fullscreen visualizer |

## Caveats

- Packaged and tested only on Windows x64. macOS and Linux build targets are not wired up yet.
- Release binaries are unsigned, so Windows SmartScreen will warn on first launch.
- UI labels are currently in Russian.
- No likes or favorites tab by design: in a self-hosted library, playlists handle grouping without an extra section.
- Server URL, credentials, and optional WAF key stay in local storage on your machine.
