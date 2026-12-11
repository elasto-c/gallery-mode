import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8'));
const projectMetadataPath = path.join(__dirname, 'metadata', 'project.yml');
const projectMetadataText = fs.readFileSync(projectMetadataPath, 'utf8');

// project.yml deliberately uses a small, dependency-free YAML subset for its
// scalar build fields. Keep quoted scalar values simple and validate them here.
function readProjectScalar(key) {
    const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = projectMetadataText.match(new RegExp(`^  ${escapedKey}: "([^"]*)"$`, 'm'));
    if (!match) throw new Error(`metadata/project.yml is missing the quoted project.${key} value`);
    return match[1];
}

const project = {
    name: readProjectScalar('name'),
    slug: readProjectScalar('slug'),
    version: readProjectScalar('version'),
    literalName: readProjectScalar('literal_name'),
    githubDescription: readProjectScalar('github_description'),
    chromeStoreName: readProjectScalar('chrome_store_name'),
    chromeStoreTagline: readProjectScalar('chrome_store_tagline'),
    userscriptDescription: readProjectScalar('userscript_description'),
    extensionDescription: readProjectScalar('extension_description')
};
const version = pkg.version || '1.3.0';
if (pkg.name !== project.slug) throw new Error(`package.json name (${pkg.name}) must match project slug (${project.slug})`);
if (pkg.version !== project.version) throw new Error(`package.json version (${pkg.version}) must match metadata/project.yml (${project.version})`);
if (pkg.description !== project.githubDescription) throw new Error('package.json description must match metadata/project.yml github_description');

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
// @name         ${project.literalName}
// @namespace    https://viayoo.com/userscripts/via-gallery
// @version      ${version}
// @description  ${project.userscriptDescription}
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
    const outFile = path.join(distDir, 'gallery-mode.user.js');
    fs.rmSync(path.join(distDir, 'via-gallery.user.js'), { force: true });
    const output = `${userscriptHeader}\n\n${bundleModules(userscriptFiles)}`;
    fs.writeFileSync(outFile, output, 'utf8');
    if (fs.existsSync(path.join(__dirname, 'LICENSE'))) {
        fs.copyFileSync(path.join(__dirname, 'LICENSE'), path.join(distDir, 'LICENSE'));
    }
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
    manifestObj.name = project.chromeStoreName;
    manifestObj.short_name = project.chromeStoreName;
    manifestObj.description = project.extensionDescription;
    if (manifestObj.action) manifestObj.action.default_title = project.name;
    const manifestOutFile = path.join(chromiumDir, 'manifest.json');
    fs.writeFileSync(manifestOutFile, `${JSON.stringify(manifestObj, null, 2)}\n`, 'utf8');

    for (const iconFile of iconFiles) {
        const iconSrc = path.join(__dirname, 'assets', 'icons', iconFile);
        const iconDst = path.join(chromiumDir, 'icons', iconFile);
        fs.copyFileSync(iconSrc, iconDst);
    }

    const popupSrc = path.join(__dirname, 'src', 'extension', 'popup');
    const popupDst = path.join(chromiumDir, 'popup');
    fs.cpSync(popupSrc, popupDst, { recursive: true });
    if (fs.existsSync(path.join(__dirname, 'LICENSE'))) {
        fs.copyFileSync(path.join(__dirname, 'LICENSE'), path.join(chromiumDir, 'LICENSE'));
    }

    console.log(`Built ${path.relative(__dirname, chromiumDir)}/ (v${version})`);
}

function validateBuild() {
    const errors = [];
    const userscriptPath = path.join(__dirname, 'dist', 'gallery-mode.user.js');
    const chromiumDir = path.join(__dirname, 'dist', 'chromium');
    const manifestPath = path.join(chromiumDir, 'manifest.json');
    const contentPath = path.join(chromiumDir, 'content.js');
    const swPath = path.join(chromiumDir, 'service-worker.js');

    if (!fs.existsSync(userscriptPath)) {
        errors.push('Missing dist/gallery-mode.user.js');
    } else {
        const userscript = fs.readFileSync(userscriptPath, 'utf8');
        if (!userscript.includes(`@name         ${project.literalName}`)) errors.push('Userscript @name does not match canonical product name');
        if (!userscript.includes(`@description  ${project.userscriptDescription}`)) errors.push('Userscript @description does not match canonical metadata');
        if (!userscript.includes('@namespace    https://viayoo.com/userscripts/via-gallery')) errors.push('Userscript stable legacy @namespace was changed');
        if (!userscript.includes(`@version      ${version}`)) {
            errors.push(`dist/gallery-mode.user.js missing @version ${version}`);
        }
        for (const grant of ['GM_download', 'GM_getValue', 'GM_registerMenuCommand', 'GM_setValue', 'GM_xmlhttpRequest']) {
            if (!userscript.includes(`// @grant        ${grant}`)) {
                errors.push(`dist/gallery-mode.user.js missing @grant ${grant}`);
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
            if (manifest.name !== project.chromeStoreName) errors.push('manifest.json name does not match canonical Chrome Web Store name');
            if (manifest.short_name !== project.chromeStoreName) errors.push('manifest.json short_name does not match canonical Chrome Web Store name');
            if (manifest.description !== project.extensionDescription) errors.push('manifest.json description does not match canonical extension description');
            if (manifest.action?.default_title !== project.name) errors.push('manifest action title does not match canonical product name');
            if (manifest.action?.default_popup !== 'popup/popup.html') errors.push('manifest action must open the Gallery Mode popup');
            if (!fs.existsSync(path.join(chromiumDir, manifest.action?.default_popup || ''))) errors.push('Manifest popup file missing');
            if (!Array.isArray(manifest.permissions) || !manifest.permissions.includes('storage')) {
                errors.push('manifest.json is missing the storage permission required for persistent preferences');
            }
            if (!manifest.background?.service_worker || !fs.existsSync(path.join(chromiumDir, manifest.background.service_worker))) {
                errors.push('Manifest service_worker file missing');
            }
            for (const popupFile of ['popup/popup.html', 'popup/popup.css', 'popup/popup.js']) {
                if (!fs.existsSync(path.join(chromiumDir, popupFile))) errors.push(`Missing extension popup resource ${popupFile}`);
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
        ['radial reticle icon geometry', 'M12 2.5v6.2M21.5 12h-6.2M12 21.5v-6.2M2.5 12h6.2']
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

    const userscriptCodeForIdentity = generatedCode.get('userscript') || '';
    if (!userscriptCodeForIdentity.startsWith('// ==UserScript==\n// @name         Gallery Mode')) {
        errors.push('Userscript metadata must identify Gallery Mode');
    }
    if (userscriptCodeForIdentity.includes('Via Gallery')) {
        errors.push('Userscript bundle contains obsolete user-facing Via Gallery branding');
    }
    if (chromiumContentCode.includes('Via Gallery')) {
        errors.push('Chromium content bundle contains obsolete user-facing Via Gallery branding');
    }
    if (pkg.name !== 'gallery-mode') errors.push('package.json name must be gallery-mode');
    if (project.name !== 'Gallery Mode' || project.slug !== 'gallery-mode') errors.push('Canonical project identity is incorrect');
    if (!fs.existsSync(projectMetadataPath)) errors.push('Missing metadata/project.yml');
    if (fs.existsSync(path.join(__dirname, 'dist', 'via-gallery.user.js'))) errors.push('Obsolete userscript output dist/via-gallery.user.js remains');

    if (!fs.existsSync(path.join(__dirname, 'LICENSE'))) errors.push('Missing root MIT LICENSE file');
    else {
        const license = fs.readFileSync(path.join(__dirname, 'LICENSE'), 'utf8');
        if (!license.includes('MIT License') || !license.includes('Copyright (c) 2026 Elasto Chalwe')) errors.push('LICENSE text or copyright notice is incorrect');
        if (!fs.existsSync(path.join(__dirname, 'dist', 'LICENSE'))) errors.push('Missing dist/LICENSE for userscript distribution');
        if (!fs.existsSync(path.join(__dirname, 'dist', 'chromium', 'LICENSE'))) errors.push('Missing dist/chromium/LICENSE');
    }

    const requiredProjectFiles = [
        'README.md', 'CHANGELOG.md', 'CONTRIBUTING.md', 'PRIVACY.md', 'LICENSE',
        'metadata/project.yml', 'metadata/github.md', 'metadata/chrome-web-store.md',
        'docs/ARCHITECTURE.md', 'docs/FEATURES.md', 'docs/BUILDING.md',
        'docs/DISTRIBUTION.md', 'docs/PERMISSIONS.md', 'docs/POPUP.md', 'screenshots/README.md'
    ];
    for (const relPath of requiredProjectFiles) {
        if (!fs.existsSync(path.join(__dirname, relPath))) errors.push(`Missing required project/documentation file ${relPath}`);
    }

    const markdownFiles = [];
    function collectMarkdownFiles(directory) {
        if (!fs.existsSync(directory)) return;
        for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
            const fullPath = path.join(directory, entry.name);
            if (entry.isDirectory()) collectMarkdownFiles(fullPath);
            else if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) markdownFiles.push(fullPath);
        }
    }
    collectMarkdownFiles(__dirname);
    for (const markdownPath of markdownFiles) {
        const markdown = fs.readFileSync(markdownPath, 'utf8');
        const linkPattern = /\[[^\]]*\]\(([^)]+)\)/g;
        let linkMatch;
        while ((linkMatch = linkPattern.exec(markdown))) {
            const href = linkMatch[1].trim().split(/[ #]/, 1)[0];
            if (!href || /^(?:https?:|mailto:|#)/i.test(href)) continue;
            const destination = path.resolve(path.dirname(markdownPath), href);
            if (!fs.existsSync(destination)) errors.push(`${path.relative(__dirname, markdownPath)} has a broken local link: ${href}`);
        }
    }

    if (errors.length > 0) {
        console.error('Build validation failed:\n - ' + errors.join('\n - '));
        process.exit(1);
    }
    console.log(`Validated ${project.name} v${version} distributions.`);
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
