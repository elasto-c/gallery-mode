# Via Gallery

Via Gallery turns the images, GIFs, animated WebPs, and directly discoverable videos on the current webpage into a clean, touch- and desktop-accessible media collection. It is available both as a userscript and as a Chromium Manifest V3 browser extension.

## Installation

> **Note:** If you switch between the userscript and the Chromium extension, disable or remove the other copy so only one distribution runs on a webpage at a time.

### Pre-built userscript

Install `dist/via-gallery.user.js` directly in your browser's userscript manager:

1. **Via Browser (Android):**
   - Open **Settings → Scripts** (the exact menu wording can vary by version).
   - Choose **Import from file** and select `dist/via-gallery.user.js` (or install from the raw file URL).
   - Confirm the installation. When updating, replace or disable any older Via Gallery copy so only one version is active.
2. **Desktop browsers (Tampermonkey, Violentmonkey, or Greasemonkey):**
   - Open your userscript manager dashboard and import `dist/via-gallery.user.js` (or paste its contents into a new script and save).
3. Visit any webpage containing eligible media. The floating launcher appears as soon as the script discovers its first media item; the rest of the page does not need to finish loading.

The userscript manager also receives an **Open Via Gallery** menu command when `GM_registerMenuCommand` is available.

### Chromium extension (unpacked)

Load `dist/chromium/` directly in Chrome, Edge, Brave, or another Chromium-based browser:

1. Build the project (`npm run build`) or use the pre-built `dist/chromium/` directory.
2. Open `chrome://extensions` in your browser and enable **Developer mode**.
3. Click **Load unpacked** and select the `dist/chromium/` folder.
4. Visit any HTTP or HTTPS webpage containing eligible media:
   - Click the **Via Gallery** toolbar icon to toggle the gallery open or closed, or
   - Click the floating launcher button on the page once eligible media is discovered.

### Building from source

Via Gallery is organized into a shared core (`src/core/`) with separate platform adapters and entry points under `src/adapters/`, `src/entries/`, and `src/extension/`, bundled by a zero-dependency Node build script (`build.mjs`):

```bash
git clone https://github.com/<your-username>/via-gallery.git
cd via-gallery
node build.mjs
```

Available npm scripts:

- `npm run build` — builds both `dist/via-gallery.user.js` and `dist/chromium/`.
- `npm run build:userscript` — builds only `dist/via-gallery.user.js`.
- `npm run build:chromium` — builds only `dist/chromium/`.
- `npm run validate` — validates the generated userscript, extension manifest, icons, and bundle boundaries.

## Repository layout

```text
via-gallery/
├── .gitignore
├── package.json
├── build.mjs
├── README.md
├── assets/
│   └── icons/
│       ├── icon-16.png
│       ├── icon-32.png
│       ├── icon-48.png
│       └── icon-128.png
├── src/
│   ├── core/
│   │   ├── constants.js
│   │   ├── state.js
│   │   ├── webp-prober.js
│   │   ├── discovery.js
│   │   ├── grid.js
│   │   ├── viewer.js
│   │   ├── template.js
│   │   └── app.js
│   ├── adapters/
│   │   ├── userscript.js
│   │   └── chromium.js
│   ├── entries/
│   │   ├── userscript.entry.js
│   │   └── chromium.entry.js
│   └── extension/
│       ├── manifest.template.json
│       └── service-worker.js
└── dist/
    ├── via-gallery.user.js
    └── chromium/
        ├── manifest.json
        ├── content.js
        ├── service-worker.js
        └── icons/
            ├── icon-16.png
            ├── icon-32.png
            ├── icon-48.png
            └── icon-128.png
```

## Extension permissions

The Chromium Manifest V3 extension requests only the permissions required to match Via Gallery's existing capabilities:

- **`downloads`:** Initiates direct media downloads through Chrome's Downloads API while preserving original file extensions (`.webp`, `.gif`, `.mp4`, `.jpg`, `.png`, etc.), falling back to page-level links for `blob:` and `data:` sources.
- **`*://*/*` host access:** Allows the content script to discover media on arbitrary HTTP(S) webpages and lets the background service worker inspect the first 21–32 header bytes of cross-origin `.webp` assets (`Range: bytes=0-31`) to detect animated WebP files when image CDNs omit CORS headers.

## Features

### Media discovery & animated format detection

- **Comprehensive DOM discovery:** Scans `<img>`, `<picture>`, `<video>`, `<source>`, lazy-loading attributes, `srcset` descriptors, and direct media links, updating incrementally via `MutationObserver`.
- **Strict animated classification:** Only `.gif` (`data:image/gif`) and header-verified animated `.webp` (`data:image/webp`) files are classified as animated GIFs; static `.webp` images and extensionless URLs remain standard images.
- **21-byte RIFF `VP8X` inspection:** Verifies WebP animation via `Range: bytes=0-31` requests with immediate stream cancellation (falling back to `GM_xmlhttpRequest` in the userscript or the extension service worker in Chromium when CORS headers are omitted), deduplicated and capped at 4 concurrent probes.
- **Original filename preservation:** Downloads keep their native extensions (`.gif`, `.webp`, `.jpg`, `.png`, `.mp4`, etc.).

### Gallery & Details

- **Two-tab layout:** Equal-width Gallery and Details tabs in an isolated Shadow DOM overlay.
- **Responsive masonry grid:** Uses CSS Grid Lanes (`display: grid-lanes`) when supported, falling back to CSS multi-column masonry while preserving natural media aspect ratios.
- **Static-by-default grid playback:** Open **Details → Playback → Play GIFs in grid** to toggle live grid animation. When off (default), Gallery captures a static canvas preview for loaded animated items and pauses grid animation whenever Details or Lightroom is active.
- **Collection filters & metadata:** Filter by media type (All, Images, Videos), orientation (All, Landscape, Portrait, Square), minimum width/height, tiny media (`< 96 × 96 px`), and duplicate URLs, alongside page Open Graph / HTML metadata.

### Lightroom viewer

#### Touch & pointer controls

- **Top HUD pills:** Return to the grid (top-left), mixed-media counter such as `07 / 42` (top-center), and download original media (top-right).
- **Desktop side navigation:** Previous and Next frosted-glass pills sit on the left and right edges on pointer/desktop viewports and automatically disable at collection boundaries.
- **Zoom & pan:**
  - **Touch:** Pinch to zoom (`1×`–`4×`), double-tap to toggle `2.5×` zoom, one-finger drag to pan when zoomed, horizontal swipe for previous/next media, vertical swipe to return to the grid, and tap the image to toggle HUD controls.
  - **Mouse & trackpad:** Scroll wheel to zoom smoothly toward the cursor, double-click to toggle `2.5×` zoom, click-and-drag to pan when zoomed, and single-click the image to toggle HUD controls.

#### Keyboard & screen-reader accessibility

- **Navigation:** `ArrowLeft` / `ArrowRight` (or `PageUp` / `PageDown`) for previous/next media when unzoomed, `Home` / `End` to jump to the first or last item, and `Esc` to return to the grid (restoring focus to the active tile).
- **Zoom & pan:** `+` / `=` to zoom in, `-` to zoom out, `0` to reset zoom, and `ArrowUp` / `ArrowDown` / `ArrowLeft` / `ArrowRight` to pan while zoomed.
- **Actions & HUD:** `D` to download the current item; `H` (or `Space` / `Enter` on the media stage) to show or hide viewer controls without losing focus.
- **Assistive technology support:** Modal focus trapping, high-contrast `:focus-visible` outlines across light and dark surfaces, `aria-keyshortcuts` metadata, and polite `aria-live` status announcements for item changes and zoom levels.

#### Video playback

- Reuses the Lightroom viewer shell, navigation controls, mixed-media counter, and download button.
- Uses native HTML5 `<video controls>` without autoplay; swipe and arrow navigation work outside the lower native control bar.

## Version history

- **1.3.0** — Dual-distribution release adding a Chromium Manifest V3 browser extension (`dist/chromium/`) alongside the userscript (`dist/via-gallery.user.js`), sharing the unchanged `src/core/` gallery engine via a new Chromium adapter, content-script entry point, toolbar toggle action, service-worker WebP header inspection, and `chrome.downloads` integration.
- **1.2.2** — Desktop and keyboard Lightroom accessibility: edge Previous/Next pointer controls, cursor-anchored mouse wheel zoom, double-click zoom toggle, click-and-drag panning, keyboard shortcuts (`Home`/`End`, `PageUp`/`PageDown`, `+`/`-`/`0`, zoomed arrow panning, `D`, `H`), high-contrast `:focus-visible` focus rings, focus preservation on close, and polite `aria-live` viewer announcements.
- **1.2.1** — Animated `.webp` classification via 21-byte RIFF `VP8X` header inspection, strict `.gif` / animated `.webp` GIF rules, `.webp` download filename preservation, and modular `src/` + `build.mjs` build pipeline.
- **1.2.0** — Native GIF support with static-by-default grid previews, optional grid playback, earlier availability, incremental rendering, targeted discovery, lifecycle and accessibility hardening.
- **1.1.1** — Video-surface swipe navigation and single-entry browser-history handling.
- **1.1.0** — Mixed image/video collection, native video viewer, media type filter and individual video downloads.
- **1.0.0** — Initial image gallery implementation.
