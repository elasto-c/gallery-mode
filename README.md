# Gallery Mode

**Turn any webpage into a gallery of images and videos.**

Gallery Mode brings the images and videos found on a webpage together in one place for convenient browsing. Browse discovered media without navigating the original page's layout, open individual items in an immersive viewer, move between them, and download the ones you want to keep.

Gallery Mode is available as a userscript and as a Chromium Manifest V3 extension.

## What it does

- Discovers images and videos on the current webpage, including animated GIF and animated WebP media.
- Presents eligible media in a responsive, variable-height masonry gallery.
- Filters media by type, orientation, minimum intrinsic dimensions, tiny-media status and duplicate source URLs.
- Shows collection composition and page details.
- Opens media in an immersive viewer with navigation, zoom, pan, contextual information and native-size image viewing.
- Locates a viewed item in its original webpage when its source element is still available.
- Downloads individual media items while preserving their original file formats.
- Remembers selected preferences and stores appearance preferences separately for each site origin.

See [CHANGELOG.md](CHANGELOG.md) for the release history and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the project structure.

## Supported media

Gallery Mode discovers images, animated GIFs, verified animated WebP images and directly discoverable HTML video media. A media item may remain visible in the unfiltered collection even when intrinsic dimensions are unavailable; dimension-dependent filters require valid intrinsic dimensions. See [the feature and behaviour guide](docs/FEATURES.md) for details and limitations.

## Install

### Userscript

Import [`dist/gallery-mode.user.js`](dist/gallery-mode.user.js) into a compatible userscript manager. Via Browser on Android provides a built-in script manager; on desktop, compatible managers include Tampermonkey, Violentmonkey and Greasemonkey.

The generated script includes the existing grants for media downloads, preference storage, the manager menu command and cross-origin WebP header inspection. Some managers may handle a changed userscript `@name` differently even when the stable `@namespace` is retained. When moving from Via Gallery, check the manager's installed scripts and ensure that only one copy is enabled on a page. See [distribution notes](docs/DISTRIBUTION.md).

### Chromium extension

Load [`dist/chromium/`](dist/chromium/) as an unpacked extension:

1. Build the project or use the included generated directory.
2. Open `chrome://extensions` and enable Developer mode.
3. Choose **Load unpacked** and select `dist/chromium/`.
4. Visit an HTTP or HTTPS webpage containing eligible media and use the toolbar action or the floating launcher.

The Chromium package uses Manifest V3. Its permissions are documented in [docs/PERMISSIONS.md](docs/PERMISSIONS.md).

## Basic use

Open Gallery Mode with the floating launcher (or the Chromium toolbar action). Use **Gallery** to browse the media collection and **Details** to inspect webpage information, composition, appearance, playback preferences, masonry density and filters. Open an item to enter Lightroom, where the viewer provides media navigation, contextual information, image zoom and pan, native-size viewing, download and Find on page controls.

GIF and animated WebP playback follows the browser's animation preference. Grid playback is opt-in; Lightroom uses the original animated source independently of the grid setting.

## Build and test

Requires Node.js with ES module support. From the project root:

```bash
npm run build
npm run validate
npm test
```

The build produces the userscript and Chromium extension from the shared core. See [docs/BUILDING.md](docs/BUILDING.md) and [CONTRIBUTING.md](CONTRIBUTING.md).

## Known limitations

- Media discovery is limited to content exposed through the current page's DOM and supported discovery paths. It does not crawl other pages or retrieve a site's complete media library.
- Cross-origin WebP header inspection depends on the host response and the relevant userscript-manager or extension permissions. A failed or unavailable probe cannot confirm animated WebP status.
- Native animation preferences are controlled by the browser. Gallery Mode does not rewrite GIF or WebP animation metadata to force looping.
- Masonry uses independent columns. Its DOM and keyboard reading order is column-first and can differ from the visual row-major assignment; a reliable correction preserving this layout has not been established.
- Browser-restricted pages may not allow content-script injection.
- Userscript manager update/identity handling can vary. Review existing installations when moving from the Via Gallery name to Gallery Mode.

## Project documentation

- [Architecture](docs/ARCHITECTURE.md)
- [Feature behaviour and limitations](docs/FEATURES.md)
- [Building and validation](docs/BUILDING.md)
- [Distribution and installation](docs/DISTRIBUTION.md)
- [Permissions](docs/PERMISSIONS.md)
- [Privacy](PRIVACY.md)
- [Contributing](CONTRIBUTING.md)
- [GitHub repository metadata](metadata/github.md)
- [Chrome Web Store listing preparation](metadata/chrome-web-store.md)
- [Canonical project metadata](metadata/project.yml)

## Project status

- Product: **Gallery Mode**
- Repository slug: `gallery-mode`
- Current release: **1.3.6**
- License: not yet selected; see [metadata/github.md](metadata/github.md).
