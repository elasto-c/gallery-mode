import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8'));
const version = pkg.version || '1.3.0';

const coreFiles = [
    'src/core/constants.js',
    'src/core/state.js',
    'src/core/webp-prober.js',
    'src/core/discovery.js',
    'src/core/grid.js',
    'src/core/viewer.js',
    'src/core/template.js',
    'src/core/app.js'
];

const userscriptFiles = [
    ...coreFiles,
    'src/adapters/userscript.js',
    'src/entries/userscript.entry.js'
];

const chromiumContentFiles = [
    ...coreFiles,
    'src/adapters/chromium.js',
    'src/entries/chromium.entry.js'
];

const iconFiles = [
    'icon-16.png',
    'icon-32.png',
    'icon-48.png',
    'icon-128.png'
];

const userscriptHeader = `// ==UserScript==
// @name         Via Gallery
// @namespace    https://viayoo.com/userscripts/via-gallery
// @version      ${version}
// @description  Browse the current webpage's images, GIFs, animated WebPs and videos with context-aware viewer controls.
// @author       OpenAI
// @match        *://*/*
// @run-at       document-end
// @grant        GM_download
// @grant        GM_getValue
// @grant        GM_registerMenuCommand
// @grant        GM_setValue
// @grant        GM_xmlhttpRequest
// @connect      *
// ==/UserScript==`;

function indentBlock(text, spaces) {
    const pad = ' '.repeat(spaces);
    return text
        .split(/\r?\n/)
        .map((line) => (line.length > 0 ? pad + line : ''))
        .join('\n');
}

function bundleModules(moduleOrder) {
    const body = moduleOrder
        .map((relPath) => {
            const content = fs.readFileSync(path.join(__dirname, relPath), 'utf8').trim();
            return `    // --- ${relPath} ---
${indentBlock(content, 4)}`;
        })
        .join('\n\n');

    return `(function () {
    'use strict';

${body}
})();
`;
}

function buildUserscript() {
    const distDir = path.join(__dirname, 'dist');
    fs.mkdirSync(distDir, { recursive: true });
    const outFile = path.join(distDir, 'via-gallery.user.js');
    const output = `${userscriptHeader}\n\n${bundleModules(userscriptFiles)}`;
    fs.writeFileSync(outFile, output, 'utf8');
    console.log(`Built ${path.relative(__dirname, outFile)} (v${version})`);
}

function buildChromium() {
    const chromiumDir = path.join(__dirname, 'dist', 'chromium');
    fs.rmSync(chromiumDir, { recursive: true, force: true });
    fs.mkdirSync(path.join(chromiumDir, 'icons'), { recursive: true });

    const contentOutFile = path.join(chromiumDir, 'content.js');
    fs.writeFileSync(contentOutFile, bundleModules(chromiumContentFiles), 'utf8');

    const swSrc = path.join(__dirname, 'src', 'extension', 'service-worker.js');
    const swDst = path.join(chromiumDir, 'service-worker.js');
    fs.copyFileSync(swSrc, swDst);

    const manifestTemplatePath = path.join(__dirname, 'src', 'extension', 'manifest.template.json');
    const manifestObj = JSON.parse(fs.readFileSync(manifestTemplatePath, 'utf8'));
    manifestObj.version = version;
    const manifestOutFile = path.join(chromiumDir, 'manifest.json');
    fs.writeFileSync(manifestOutFile, `${JSON.stringify(manifestObj, null, 2)}\n`, 'utf8');

    for (const iconFile of iconFiles) {
        const iconSrc = path.join(__dirname, 'assets', 'icons', iconFile);
        const iconDst = path.join(chromiumDir, 'icons', iconFile);
        fs.copyFileSync(iconSrc, iconDst);
    }

    console.log(`Built ${path.relative(__dirname, chromiumDir)}/ (v${version})`);
}

function validateBuild() {
    const errors = [];
    const userscriptPath = path.join(__dirname, 'dist', 'via-gallery.user.js');
    const chromiumDir = path.join(__dirname, 'dist', 'chromium');
    const manifestPath = path.join(chromiumDir, 'manifest.json');
    const contentPath = path.join(chromiumDir, 'content.js');
    const swPath = path.join(chromiumDir, 'service-worker.js');

    if (!fs.existsSync(userscriptPath)) {
        errors.push('Missing dist/via-gallery.user.js');
    } else {
        const userscript = fs.readFileSync(userscriptPath, 'utf8');
        if (!userscript.includes(`@version      ${version}`)) {
            errors.push(`dist/via-gallery.user.js missing @version ${version}`);
        }
        for (const grant of ['GM_download', 'GM_getValue', 'GM_registerMenuCommand', 'GM_setValue', 'GM_xmlhttpRequest']) {
            if (!userscript.includes(`// @grant        ${grant}`)) {
                errors.push(`dist/via-gallery.user.js missing @grant ${grant}`);
            }
        }
    }

    if (!fs.existsSync(manifestPath)) {
        errors.push('Missing dist/chromium/manifest.json');
    } else {
        try {
            const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
            if (manifest.manifest_version !== 3) errors.push('manifest_version must be 3');
            if (manifest.version !== version) errors.push(`manifest.json version (${manifest.version}) !== ${version}`);
            if (!Array.isArray(manifest.permissions) || !manifest.permissions.includes('storage')) {
                errors.push('manifest.json is missing the storage permission required for persistent preferences');
            }
            if (!manifest.background?.service_worker || !fs.existsSync(path.join(chromiumDir, manifest.background.service_worker))) {
                errors.push('Manifest service_worker file missing');
            }
            for (const iconRel of Object.values(manifest.icons || {})) {
                if (!fs.existsSync(path.join(chromiumDir, iconRel))) {
                    errors.push(`Manifest icon missing: ${iconRel}`);
                }
            }
            for (const cs of manifest.content_scripts || []) {
                for (const jsRel of cs.js || []) {
                    if (!fs.existsSync(path.join(chromiumDir, jsRel))) {
                        errors.push(`Manifest content_script missing: ${jsRel}`);
                    }
                }
            }
        } catch (error) {
            errors.push(`Invalid dist/chromium/manifest.json: ${error.message}`);
        }
    }

    for (const [label, filePath] of [['dist/chromium/content.js', contentPath], ['dist/chromium/service-worker.js', swPath]]) {
        if (!fs.existsSync(filePath)) {
            errors.push(`Missing ${label}`);
        } else {
            const code = fs.readFileSync(filePath, 'utf8');
            if (/==UserScript==|\bGM_[a-zA-Z0-9_]+\b/.test(code)) {
                errors.push(`${label} must not contain userscript metadata or GM_* APIs`);
            }
        }
    }

    const obsoleteGifNormalization = [
        /createGifLoopNormalizer/,
        /fetchGifHeaderBytes/,
        /fetchGifBytes/,
        /via-gallery:gif-(?:cancel|header|bytes)/,
        /viaGalleryLoopSource/,
        /GIF_LOOP_/,
        /gif-loop\.js/
    ];
    const generatedCode = new Map();
    for (const [label, filePath] of [
        ['userscript', userscriptPath],
        ['Chromium content', contentPath],
        ['Chromium service worker', swPath]
    ]) {
        if (!fs.existsSync(filePath)) continue;
        const code = fs.readFileSync(filePath, 'utf8');
        generatedCode.set(label, code);
        for (const pattern of obsoleteGifNormalization) {
            if (pattern.test(code)) errors.push(`${label} bundle retains obsolete GIF normalization code (${pattern})`);
        }
    }

    const userscriptCode = generatedCode.get('userscript') || '';
    const chromiumContentCode = generatedCode.get('Chromium content') || '';
    const serviceWorkerCode = generatedCode.get('Chromium service worker') || '';
    if (!userscriptCode.includes('fetchHeaderBytes(')) errors.push('Userscript bundle is missing WebP header probing');
    if (!userscriptCode.includes('GM_getValue') || !userscriptCode.includes('GM_setValue')) errors.push('Userscript bundle is missing preference storage integration');
    if (!chromiumContentCode.includes('via-gallery:webp-header')) errors.push('Chromium content bundle is missing WebP probe messaging');
    if (!chromiumContentCode.includes('chrome.storage.local.get') || !chromiumContentCode.includes('chrome.storage.local.set')) errors.push('Chromium content bundle is missing persistent preference storage');
    if (!serviceWorkerCode.includes('via-gallery:webp-header')) errors.push('Chromium service worker is missing WebP header inspection');
    if (!serviceWorkerCode.includes('chrome.downloads.download')) errors.push('Chromium service worker is missing Downloads API integration');

    const v134RequiredFragments = [
        ['collectionComposition', 'function collectionComposition('],
        ['collection summary UI', 'id=\"compositionSummary\"'],
        ['Grid/Details close control', 'id=\"appClose\"'],
        ['7px viewer counter spacing', 'column-gap: 7px'],
        ['theme selector', 'id=\"themeMode\"'],
        ['per-site theme storage', 'via-gallery.theme.v1:'],
        ['system appearance support', 'prefers-color-scheme: dark'],
        ['reticle icon geometry', 'M9.5 2.5h5M21.5 9.5v5M9.5 21.5h5M2.5 9.5v5']
    ];
    for (const [feature, fragment] of v134RequiredFragments) {
        if (!userscriptCode.includes(fragment)) errors.push(`Userscript bundle is missing v1.3.4 ${feature}`);
        if (!chromiumContentCode.includes(fragment)) errors.push(`Chromium content bundle is missing v1.3.4 ${feature}`);
    }

    const v135RequiredFragments = [
        ['application-scoped WebP prober initialization', 'const webpProber = createWebpAnimationProber(adapter || {})'],
        ['safe scheduled WebP probing', 'webpProber.probe(targetURL)'],
        ['native video interaction ownership', 'function nativeVideoPlayerOwnsInteraction()'],
        ['video fullscreen ownership detection', 'function isViewerVideoFullscreen('],
        ['conservative wheel input classification', 'function classifyViewerWheelInput('],
        ['native-player touch-action release', '.viewer.is-native-player-owner .viewer-stage']
    ];
    for (const [feature, fragment] of v135RequiredFragments) {
        if (!userscriptCode.includes(fragment)) errors.push(`Userscript bundle is missing v1.3.5 ${feature}`);
        if (!chromiumContentCode.includes(fragment)) errors.push(`Chromium content bundle is missing v1.3.5 ${feature}`);
    }
    if (userscriptCode.indexOf('const webpProber = createWebpAnimationProber') > userscriptCode.indexOf('scanMedia();')) {
        errors.push('Userscript WebP prober initialization must precede the initial scan');
    }
    if (chromiumContentCode.indexOf('const webpProber = createWebpAnimationProber') > chromiumContentCode.indexOf('scanMedia();')) {
        errors.push('Chromium WebP prober initialization must precede the initial scan');
    }

    if (errors.length > 0) {
        console.error('Build validation failed:\n - ' + errors.join('\n - '));
        process.exit(1);
    }
    console.log(`Validated Via Gallery v${version} distributions.`);
}

const args = process.argv.slice(2);
const targetArg = args.find((arg) => arg.startsWith('--target='));
const target = targetArg ? targetArg.slice('--target='.length) : (args.find((arg) => !arg.startsWith('--')) || 'all');
const shouldValidate = args.includes('--validate');

if (target === 'all') {
    buildUserscript();
    buildChromium();
} else if (target === 'userscript') {
    buildUserscript();
} else if (target === 'chromium') {
    buildChromium();
} else {
    console.error(`Unknown build target: ${target}`);
    process.exit(1);
}

if (shouldValidate) {
    validateBuild();
}
