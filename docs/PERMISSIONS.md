# Permissions and userscript grants

This document records the permissions declared by the v1.3.7 source project and why they are used.

## Chromium Manifest V3

`src/extension/manifest.template.json` declares:

| Permission | Purpose |
|---|---|
| `downloads` | Starts an individual user-requested download through `chrome.downloads.download()`. |
| `storage` | Stores the allow-listed user preferences and per-origin theme values through `chrome.storage.local`. |
| `*://*/*` host permissions | Injects the content script on arbitrary HTTP(S) webpages and permits service-worker requests for cross-origin WebP header inspection. |

The extension uses a static content script in the isolated world at `document_end`. The toolbar action opens a packaged popup; that popup queries the active tab and sends narrowly defined controls to the content script. This does not add the `tabs` permission: the popup only needs the active tab identifier, while broad HTTP(S) host access already authorises its content-script interaction. The service worker handles validated extension messages, WebP header requests and downloads. The service worker validates message types and relevant payloads before privileged work.

No separate `tabs`, `scripting`, `activeTab`, `unlimitedStorage` or optional-host permissions are declared in the current manifest.

## Userscript metadata grants

The generated userscript declares:

| Grant | Purpose |
|---|---|
| `GM_download` | Uses the manager's download facility for original media where available. |
| `GM_getValue` | Reads validated preferences and per-origin theme choices. |
| `GM_setValue` | Persists preference and theme changes. |
| `GM_registerMenuCommand` | Provides the optional Open Gallery Mode menu command. |
| `GM_xmlhttpRequest` | Provides a cross-origin fallback for limited WebP header inspection when ordinary `fetch` cannot inspect the response. |
| `@connect *` | Allows the manager-mediated WebP probe to reach media hosts on arbitrary sites. |

The userscript matches `*://*/*`. The floating launcher remains available even if the manager does not provide its optional menu or storage APIs; when storage is unavailable, remembered preferences cannot be provided by that manager.

## Review policy

Permission descriptions should be revisited whenever an adapter or service-worker capability changes. Do not add permissions simply for future possibilities; tie each declaration to an implemented and tested operation.
