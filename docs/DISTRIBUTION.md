# Distribution and installation

Gallery Mode is prepared for two distribution formats: a userscript and a Chromium Manifest V3 extension. The repository archive contains source plus prebuilt outputs under `dist/`.

## Userscript

The generated file is `dist/gallery-mode.user.js`. Import it into a compatible userscript manager or Via Browser's script manager. It matches HTTP and HTTPS pages and retains the existing manager grants for downloads, preference storage, the optional menu command and cross-origin WebP header inspection.

The userscript `@namespace` remains `https://viayoo.com/userscripts/via-gallery` as a stable legacy metadata identifier. The display name and download filename are Gallery Mode. There is no explicit `@updateURL` or `@downloadURL` in the generated metadata. Userscript managers differ in how they identify an installed script when `@name` changes; during the rename, inspect the manager's list, update/replace the existing entry where supported, and ensure that an old Via Gallery copy and the new Gallery Mode copy are not both enabled.

## Chromium extension

The generated extension is the complete `dist/chromium/` directory, including its toolbar popup and license copy. For local testing, open the browser's extensions page, enable Developer mode, choose **Load unpacked**, and select that directory. To create a Web Store upload archive, zip the contents of `dist/chromium/` so `manifest.json` is at the ZIP root.

The source manifest does not contain a `key` property. No Chrome Web Store signing key, extension listing, publisher account, or update channel is included in this source archive. A published extension's identity and update continuity must be managed using the owner's existing store signing/publishing configuration. Do not generate a new key as part of this source rebrand.

## Project archive

The project release archive (`gallery-mode-v1.3.7.zip`) contains the complete repository directory, generated userscript, generated extension, tests, documentation and source assets. It is not the same package as the Chromium-only Web Store upload archive.

External publication has not been performed as part of generating this project archive. Repository and store URLs should be added after the owner establishes the corresponding public destinations.
