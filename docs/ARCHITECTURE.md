# Architecture

Gallery Mode uses one shared browser-page application with two platform-specific distribution adapters.

## Runtime overview

```text
Userscript manager                      Chromium browser
       |                                      |
userscript.entry.js                    content-script entry
                                              |
                                      toolbar popup
       |                                      |
userscript adapter                     Chromium adapter
       |                                      |
       +----------- shared core --------------+
                         |
          discovery, state, grid, viewer,
             template and app lifecycle
                         |
                 current webpage DOM

Chromium adapter <---- extension messaging ----> MV3 service worker
       ^
       | popup controls / state updates
   popup page
                                                  |          |
                                           WebP header    downloads
                                           inspection     API
```

## Source layout

- `src/core/constants.js` — shared constants and application identifiers.
- `src/core/state.js` — validated preferences and collection state helpers.
- `src/core/webp-prober.js` — animated WebP header classification and probe lifecycle.
- `src/core/discovery.js` — media discovery, source extraction, dimension metadata and collection reconciliation.
- `src/core/grid.js` — filtering, collection composition, masonry distribution and grid rendering.
- `src/core/viewer.js` — Lightroom media presentation, navigation, gesture handling and viewer state.
- `src/core/template.js` — Shadow DOM template and component styles.
- `src/core/app.js` — application orchestration, theme application, collection lifecycle and event integration.
- `src/adapters/userscript.js` — userscript-manager storage, downloads, menu entry point and WebP probe fallback.
- `src/adapters/chromium.js` — extension messaging, local preference storage, downloads and WebP probe requests.
- `src/entries/` — one initialisation entry point per distribution.
- `src/extension/manifest.template.json` — Manifest V3 source template.
- `src/extension/popup/` — compact toolbar popup for active-tab control and media summary.
- `src/extension/service-worker.js` — validated extension message handling, WebP header inspection and download requests. The action popup communicates directly with the content script for current-tab state and controls.

## Shared-core boundary

The core runs in the webpage's isolated userscript/content-script execution context and interacts with the page through standard DOM and browser APIs. Platform-specific capabilities are supplied by an adapter. The shared core does not directly depend on `GM_*` or `chrome.*` APIs.

The userscript and Chromium entry points initialise the same `initViaGallery()` application with their respective adapters. The build concatenates an explicit file order into self-contained bundles; the source files are not native ES modules and the builder intentionally does not introduce a framework or runtime dependency.

## Identity and compatibility identifiers

The user-facing product is Gallery Mode, while several internal identifiers retain the historic `via-gallery` prefix intentionally:

- The shadow-host DOM ID and data attribute avoid colliding with the host webpage and avoid changing the established host marker.
- History-state property names identify the gallery's synthetic browser-history entry.
- `via-gallery:*` extension message types are an internal protocol shared between content script and service worker.
- `via-gallery.preferences.v1` and `via-gallery.theme.v1:` are persistent storage namespaces. Retaining them preserves access to preferences created by previous releases.
- The userscript namespace URL is retained as a stable metadata identifier during the product rename.

These identifiers are not visible product branding. Renaming them would add migration or compatibility risk without improving the user experience.

## Launcher state and extension popup

Launcher visibility and edge-relative position are stored in the existing installation-scoped preference record. A position consists of an edge (`top`, `right`, `bottom` or `left`) and a normalised offset along that edge. The Chromium popup requests a live state snapshot from the active tab and sends launcher visibility, position and launch/exit commands to the same content-script instance; it does not maintain a parallel state store.

## Appearance and preferences

The application uses CSS custom properties on its Shadow DOM root for Light, Dark and System themes. Per-site appearance preferences are keyed by the normalized page origin. Other preferences use their existing installation-scoped key. See [Features](FEATURES.md) and [Privacy](../PRIVACY.md).
