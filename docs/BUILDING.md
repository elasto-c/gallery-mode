# Building and validation

## Prerequisites

Use Node.js with ES module support. Node.js 18 or later is recommended. The project build and regression suite use Node.js built-ins and have no runtime package dependencies.

## Commands

Run from the project root:

```bash
npm run build
npm run validate
npm test
```

- `npm run build` creates both distributions.
- `npm run build:userscript` creates only the userscript.
- `npm run build:chromium` creates only the Chromium extension directory.
- `npm run validate` checks distribution files, manifest structure, permission and bundle boundaries, retained core contracts, and version/identity metadata.
- `npm test` runs the dependency-free regression suite.

## Version and identity sources

`package.json` is the build's version authority. Its package name and description must agree with the canonical identity fields in `metadata/project.yml`. The build reads the product name and distribution descriptions from that manifest without installing a YAML parser. Update the matching values in both files for a release; validation fails when the version, slug or GitHub description disagree.

The generated userscript and extension are outputs, not source files. The Chromium extension includes the toolbar popup at `dist/chromium/popup/popup.html`. Edit `src/`, `build.mjs`, `package.json` or `metadata/project.yml` as appropriate, then rebuild. Do not hand-edit generated bundles.

## Reproducibility

The builder reads a fixed ordered list of source files and concatenates them into self-contained browser bundles. It copies the service worker and icon files and generates the extension manifest from `src/extension/manifest.template.json`. Running `npm run build` again from the same source and Node toolchain should regenerate the same distribution content.
