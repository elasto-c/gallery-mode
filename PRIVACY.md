# Privacy

This document describes the behaviour visible in the Gallery Mode 1.3.7 source project. It is a technical privacy explanation, not a substitute for any additional legal or store-specific policy the project owner may need before publication.

## What the application accesses

Gallery Mode runs on the webpage currently being viewed. Its content script/userscript inspects the page DOM to discover supported image and video elements, source elements, links, lazy-loading attributes and relevant page metadata. It reads media properties such as source URLs, intrinsic dimensions, alt text, title text and video duration when those values are available.

The gallery presents discovered items inside its own interface. It does not crawl other pages, build a remote media catalogue, or transmit the discovered collection to a Gallery Mode server.

## Network activity

Gallery Mode does not include analytics, advertising, telemetry, crash reporting or a Gallery Mode account service in this source project.

The browser loads image and video resources from the original webpage/media hosts in order to display them. When a user requests an individual download, the userscript manager's download API, the Chromium Downloads API, or the existing page-level fallback is used to retrieve/open the original media URL.

Animated WebP classification may require inspecting a small prefix of the original WebP resource. The userscript first attempts a credential-omitting HTTP Range `fetch` and may use `GM_xmlhttpRequest` if that request cannot inspect the resource. The Chromium extension delegates the header request to its service worker, which uses a credential-omitting Range request. The probe is bounded and reads only the required leading bytes where the host and response allow it. Cross-origin access may fail; an unsuccessful probe does not establish that a WebP is animated.

These requests go to the original media host, not to a Gallery Mode-operated endpoint. The media host and browser handle those requests under their own policies. Normal browser requests made by the webpage itself are outside Gallery Mode's control.

## Preference storage

Gallery Mode stores a limited set of user-selected preferences locally in the relevant installation profile:

- The userscript uses userscript-manager value storage (`GM_getValue` / `GM_setValue`, with supported modern API fallbacks).
- The Chromium extension uses `chrome.storage.local`.

The stored preferences include grid playback, filter preferences, masonry density, launcher visibility and its edge-relative position, and theme preferences. Theme selection is stored separately by normalized site origin (scheme, host and port). Existing storage namespaces retain the `via-gallery` prefix for continuity across the rebranding.

The application does not persist the discovered media collection, page contents, media source URLs or browsing history as Gallery Mode preference data. It does not use webpage `localStorage` for preference persistence.

## Permissions and access

The userscript matches HTTP and HTTPS pages and requests grants for media downloads, preference storage, its optional manager menu command and cross-origin WebP header inspection. The Chromium extension uses:

- `downloads` to initiate user-requested media downloads.
- `storage` to store local preferences, including launcher visibility and edge-relative position.
- `*://*/*` host access so its content script can operate on arbitrary HTTP(S) pages and its service worker can inspect cross-origin WebP headers.

The extension's broad host access is required by its intended operation across arbitrary webpages. See [the permission explanation](docs/PERMISSIONS.md).

## Data sharing and retention

The extension popup reads only the active tab state exposed by the installed content script (Gallery Mode open/closed state, launcher controls and aggregate media counts). It does not send those values to a Gallery Mode server. The source project contains no feature that sends webpage text, discovered media lists, preference values or browsing history to the project maintainer or a third-party analytics service. Preferences remain in the userscript manager's storage or the browser extension's local storage. Clearing/uninstalling the userscript manager's data or extension data is governed by the relevant host application's behaviour.

A user-requested media download necessarily contacts or opens the original media URL. The remote host may receive ordinary request information as part of serving that resource; Gallery Mode does not control the host's logging or retention practices.

## Publication status

A public privacy-policy URL has not been established in this project archive. If Gallery Mode is submitted to a store, the project owner should publish this document at a stable public URL and ensure that the store's privacy declarations match the shipped implementation.
