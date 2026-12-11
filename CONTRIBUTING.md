# Contributing

Thank you for considering a contribution to Gallery Mode. Keep changes focused on the existing purpose: browsing media discovered on the current webpage in a convenient gallery.

## Project structure

- `src/core/` — shared discovery, collection state, grid, viewer, interface template and application lifecycle.
- `src/adapters/` — userscript-manager and Chromium-specific integrations.
- `src/entries/` — distribution-specific application entry points.
- `src/extension/` — Manifest V3 template and extension service worker.
- `assets/icons/` — extension icon source assets.
- `tests/` — dependency-free regression tests.
- `metadata/` — canonical project identity and distribution-listing information.
- `docs/` — architecture, behaviour, build and permission documentation.
- `dist/` — generated userscript and Chromium extension; do not edit generated bundles by hand.

See [Architecture](docs/ARCHITECTURE.md) for the runtime boundaries.

## Prerequisites

- Node.js with ES module support (Node.js 18 or later is recommended).
- A supported userscript manager or Chromium browser for manual integration testing.

The build and tests use Node.js built-ins. There are no project runtime dependencies to install.

## Development workflow

1. Make source changes under `src/` or update the relevant tests/documentation.
2. Run the build and validation commands:

   ```bash
   npm run build
   npm run validate
   npm test
   ```

3. Test the generated `dist/gallery-mode.user.js` in a userscript manager and `dist/chromium/` as an unpacked Chromium extension when the change affects runtime behaviour.
4. Inspect both generated distributions if shared-core or adapter code changes.
5. Update `CHANGELOG.md` for user-visible changes and keep documentation consistent with actual implementation behaviour.

The build reads the version from `package.json`, checks it against `metadata/project.yml`, and generates both distributions. Update both version values for a release.

## Coding guidance

- Prefer the smallest change that fixes the demonstrated behaviour.
- Keep shared product behaviour in `src/core/`; keep `GM_*` and `chrome.*` integration in the respective adapters or extension service worker.
- Preserve established adapter contracts and avoid introducing new dependencies without a concrete need.
- Treat webpage-derived content as untrusted input. Validate values before passing them to privileged extension APIs.
- Preserve native browser media behaviour and user preferences unless a feature explicitly requires otherwise.
- Clean up observers, event listeners, timers, temporary DOM changes and object URLs according to their lifecycle.
- Avoid broad CSS or DOM changes that affect the host webpage outside the Gallery Mode overlay.
- Add regression tests for both the intended behaviour and important failure/edge cases.

## Reporting a change

A useful change report explains the user-facing problem, the affected area, the implementation choice, tests run and any browser/device checks not performed. Do not describe a manual browser test as passed unless it was actually run.

## Licensing

No `LICENSE` file is included in this project archive because a project licence has not yet been selected. Do not assume or advertise a particular open-source licence until the project owner makes that decision.
