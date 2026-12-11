import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const read = (relativePath) => fs.readFileSync(path.join(root, relativePath), 'utf8');

const context = vm.createContext({
    URL,
    Node: { DOCUMENT_POSITION_PRECEDING: 2, DOCUMENT_POSITION_FOLLOWING: 4 },
    MAX_GIF_PREVIEW_CACHE: 32,
    MIN_MASONRY_TILE_WIDTH: 64
});
const coreForTests = [
    'src/core/constants.js',
    'src/core/state.js',
    'src/core/webp-prober.js',
    'src/core/discovery.js',
    'src/core/grid.js',
    'src/core/viewer.js'
].map(read).join('\n\n');
vm.runInContext(coreForTests, context, { filename: 'Gallery Mode core test context' });
const stateRef = vm.runInContext('state', context);

function makeElement(position, connected = true) {
    return {
        isConnected: connected,
        position,
        compareDocumentPosition(other) {
            if (this.position < other.position) return 4;
            if (this.position > other.position) return 2;
            return 0;
        }
    };
}

function makeRecord({
    src = 'https://media.test/item.jpg',
    type = 'image',
    position = null,
    order = 0,
    width = 640,
    height = 480,
    isGif = false,
    gifURL = '',
    alt = '',
    title = ''
} = {}) {
    return {
        type, src,
        element: position === null ? makeElement(order, false) : makeElement(position, true),
        order, width, height, isGif, gifURL, alt, title
    };
}

function setState(records, overrides = {}) {
    Object.assign(stateRef, {
        records,
        excludeDuplicates: true,
        mediaType: 'all',
        hideSmall: false,
        orientation: 'all',
        minWidth: 0,
        minHeight: 0,
        ...overrides
    });
}

function filtered() {
    return Array.from(vm.runInContext('filteredRecords()', context));
}

function assignment(records, count) {
    context.__records = records;
    return Array.from(vm.runInContext(`distributeMasonryRecords(globalThis.__records, ${count})`, context),
        (column) => Array.from(column, (entry) => ({ record: entry.record, itemIndex: entry.itemIndex })));
}

function classify(record) {
    context.__record = record;
    return vm.runInContext('orientationOf(globalThis.__record)', context);
}

// Orientation classification requires a complete, positive, finite pair.
for (const invalid of [
    { width: 0, height: 300 },
    { width: 300, height: 0 },
    { width: -1, height: 300 },
    { width: 300, height: -1 },
    { width: NaN, height: 300 },
    { width: 300, height: Infinity },
    { width: null, height: 300 },
    { width: 300, height: undefined },
    { width: '640', height: 480 },
    { width: 640, height: '480' },
    { width: true, height: 480 }
]) {
    assert.equal(classify(invalid), 'unknown', 'invalid or partial dimensions must remain unknown');
    assert.equal(vm.runInContext('hasValidDimensions(globalThis.__record)', context), false);
}

assert.equal(classify({ width: 400, height: 800 }), 'portrait');
assert.equal(classify({ width: 800, height: 400 }), 'landscape');
assert.equal(classify({ width: 500, height: 500 }), 'square');
assert.equal(classify({ width: 112, height: 100 }), 'square', 'the exact upper 1.12 boundary is square');
assert.equal(classify({ width: 112.001, height: 100 }), 'landscape', 'values immediately above 1.12 are landscape');
assert.equal(classify({ width: 100, height: 112 }), 'square', 'the exact reciprocal lower boundary is square');
assert.equal(classify({ width: 99.999, height: 112 }), 'portrait', 'values immediately below the reciprocal boundary are portrait');
assert.equal(classify({ width: 100, height: 112.001 }), 'portrait');
assert.equal(classify({ width: 112.001, height: 100 }), 'landscape');
assert.equal(classify({ width: 100, height: 112.001 }), 'portrait', 'swapping dimensions must swap landscape and portrait');
assert.equal(classify({ width: 112, height: 100 }), classify({ width: 100, height: 112 }), 'swapping square boundary dimensions must preserve square');

assert.deepEqual(
    JSON.parse(JSON.stringify(vm.runInContext('intrinsicDimensionPair(320, 240)', context))),
    { width: 320, height: 240 }
);
assert.equal(vm.runInContext('calculateNativeSizeScale(4000, 3000, 1000, 750)', context), 4);
assert.equal(vm.runInContext('calculateNativeSizeScale(200, 150, 200, 150)', context), 1, 'small images already presented at intrinsic size remain at 1:1');
assert.equal(vm.runInContext('calculateNativeSizeScale(0, 150, 200, 150)', context), null);
assert.equal(vm.runInContext('calculateNativeSizeScale(200, 150, 0, 150)', context), null);
assert.deepEqual(
    JSON.parse(JSON.stringify(vm.runInContext('intrinsicDimensionPair(320, 0)', context))),
    { width: 0, height: 0 },
    'a partial pair must not combine unrelated fallback measurements'
);
context.__image = { naturalWidth: 0, naturalHeight: 0, getAttribute: (name) => name === 'width' ? '640' : '480' };
assert.deepEqual(
    JSON.parse(JSON.stringify(vm.runInContext('imageDimensions(globalThis.__image)', context))),
    { width: 0, height: 0 },
    'HTML presentation attributes must not qualify as intrinsic image dimensions'
);
context.__image = { complete: false, naturalWidth: 1920, naturalHeight: 1080 };
assert.deepEqual(
    JSON.parse(JSON.stringify(vm.runInContext('imageDimensions(globalThis.__image)', context))),
    { width: 0, height: 0 },
    'an incomplete source transition must not reuse the previous image dimensions'
);
context.__image = { complete: true, naturalWidth: 640, naturalHeight: 480 };
assert.deepEqual(JSON.parse(JSON.stringify(vm.runInContext('imageDimensions(globalThis.__image)', context))), { width: 640, height: 480 });
context.__video = { videoWidth: 1280, videoHeight: 720, getAttribute: () => '640' };
assert.deepEqual(JSON.parse(JSON.stringify(vm.runInContext('videoDimensions(globalThis.__video)', context))), { width: 1280, height: 720 });
context.__video = { videoWidth: 0, videoHeight: 0, getAttribute: () => '640' };
assert.deepEqual(JSON.parse(JSON.stringify(vm.runInContext('videoDimensions(globalThis.__video)', context))), { width: 0, height: 0 });

// Specific orientation filters exclude unknown records; All retains them.
const portrait = makeRecord({ src: 'https://media.test/portrait.jpg', width: 400, height: 800, order: 1 });
const landscape = makeRecord({ src: 'https://media.test/landscape.jpg', width: 1200, height: 600, order: 2 });
const square = makeRecord({ src: 'https://media.test/square.jpg', width: 500, height: 500, order: 3 });
const unknown = makeRecord({ src: 'https://media.test/direct.gif', width: 0, height: 0, isGif: true, gifURL: 'https://media.test/direct.gif', order: 4 });
setState([portrait, landscape, square, unknown]);
assert.deepEqual(filtered(), [portrait, landscape, square, unknown], 'All retains records with unknown dimensions');
setState([unknown], { orientation: 'landscape' });
assert.deepEqual(filtered(), [], 'an item with unresolved dimensions is excluded until metadata becomes available');
unknown.width = 1200; unknown.height = 600;
assert.deepEqual(filtered(), [unknown], 'a metadata update makes an item eligible when its intrinsic orientation matches');
unknown.width = 0; unknown.height = 0;
setState([portrait, landscape, square, unknown]);
for (const [orientation, expected] of [
    ['portrait', [portrait]],
    ['landscape', [landscape]],
    ['square', [square]]
]) {
    stateRef.orientation = orientation;
    assert.deepEqual(filtered(), expected, `${orientation} must contain only known matching records`);
}

// D1 collection composition uses the unfiltered, duplicate-adjusted collection and the authoritative classifier.
const compositionDuplicate = makeRecord({ src: portrait.src, width: 900, height: 300, order: 5 });
const compositionVideo = makeRecord({ src: 'https://media.test/clip.mp4', type: 'video', width: 1920, height: 1080, order: 6 });
setState([portrait, landscape, square, unknown, compositionDuplicate, compositionVideo], {
    excludeDuplicates: true,
    mediaType: 'video', orientation: 'portrait', minWidth: 2500, minHeight: 2000
});
const composition = JSON.parse(JSON.stringify(vm.runInContext('collectionComposition(collectionRecords())', context)));
assert.deepEqual(composition, {
    total: 5, images: 4, videos: 1,
    portrait: 1, landscape: 1, square: 1, unknown: 1
}, 'composition is unfiltered, uses duplicate-excluded records, and classifies images only');
assert.equal(composition.portrait + composition.landscape + composition.square + composition.unknown, composition.images,
    'image orientation categories must account for every image');
stateRef.excludeDuplicates = false;
const compositionWithDuplicates = JSON.parse(JSON.stringify(vm.runInContext('collectionComposition(collectionRecords())', context)));
assert.equal(compositionWithDuplicates.total, 6, 'composition reflects the current duplicate-exclusion preference');
assert.equal(compositionWithDuplicates.images, 5);

// Minimum dimensions are strict when active, while Hide tiny retains its original semantics.
const exactlyWide = makeRecord({ src: 'https://media.test/800.jpg', width: 800, height: 600, order: 1 });
const belowWide = makeRecord({ src: 'https://media.test/799.jpg', width: 799, height: 600, order: 2 });
const unknownSize = makeRecord({ src: 'https://media.test/unknown.webp', width: 0, height: 0, order: 3 });
setState([exactlyWide, belowWide, unknownSize], { minWidth: 800 });
assert.deepEqual(filtered(), [exactlyWide], 'unknown width must not pass an active minimum width and exact matches pass');
stateRef.minWidth = 0;
stateRef.minHeight = 600;
assert.deepEqual(filtered(), [exactlyWide, belowWide], 'unknown dimensions must not pass active minimum height');
stateRef.minHeight = 0;
stateRef.hideSmall = true;
const tiny = makeRecord({ src: 'https://media.test/tiny.jpg', width: 95, height: 95, order: 4 });
const oneEdgeTiny = makeRecord({ src: 'https://media.test/one-edge.jpg', width: 80, height: 150, order: 5 });
const boundary96 = makeRecord({ src: 'https://media.test/96.jpg', width: 96, height: 96, order: 6 });
setState([tiny, oneEdgeTiny, boundary96, unknownSize], { hideSmall: true });
assert.deepEqual(filtered(), [unknownSize, oneEdgeTiny, boundary96], 'tiny exclusion applies only when both known edges are below 96; unknown stays visible and retains discovery order');

// Duplicates remain type-scoped and are excluded before all other filters.
const sameImageA = makeRecord({ src: 'https://media.test/shared.jpg', order: 1 });
const sameImageB = makeRecord({ src: 'https://media.test/shared.jpg', order: 2 });
const sameUrlVideo = makeRecord({ src: 'https://media.test/shared.jpg', type: 'video', order: 3 });
setState([sameImageA, sameImageB, sameUrlVideo], { excludeDuplicates: true });
assert.deepEqual(filtered(), [sameImageA, sameUrlVideo], 'same-type duplicates collapse but equal cross-type URLs remain distinct');

// Active filters compose with AND semantics and retain connected document order.
const imagePortrait = makeRecord({ src: 'https://media.test/image-p.jpg', width: 400, height: 800, type: 'image', position: 30, order: 1 });
const videoPortrait = makeRecord({ src: 'https://media.test/video-p.mp4', width: 400, height: 800, type: 'video', position: 10, order: 2 });
const imageLandscape = makeRecord({ src: 'https://media.test/image-l.jpg', width: 1200, height: 600, type: 'image', position: 20, order: 3 });
setState([imagePortrait, videoPortrait, imageLandscape], {
    mediaType: 'image', orientation: 'landscape', minWidth: 1000, minHeight: 500,
    hideSmall: true, excludeDuplicates: true
});
assert.deepEqual(filtered(), [imageLandscape], 'media type, orientation, minimums and tiny/duplicate options compose using AND');

// DOM reordering is recomputed; detached entries use stable discovery order.
const docA = makeRecord({ src: 'https://media.test/a.jpg', position: 20, order: 2 });
const docB = makeRecord({ src: 'https://media.test/b.jpg', position: 10, order: 1 });
const detachedA = makeRecord({ src: 'https://media.test/detached-a.jpg', position: null, order: 4 });
const detachedB = makeRecord({ src: 'https://media.test/detached-b.jpg', position: null, order: 3 });
setState([docA, docB, detachedA, detachedB], { excludeDuplicates: false });
assert.deepEqual(filtered().map((record) => record.src), [
    'https://media.test/b.jpg', 'https://media.test/a.jpg',
    'https://media.test/detached-b.jpg', 'https://media.test/detached-a.jpg'
]);
docA.element.position = 5;
const docC = makeRecord({ src: 'https://media.test/c.jpg', position: 15, order: 5 });
stateRef.records.push(docC);
assert.deepEqual(filtered().map((record) => record.src), [
    'https://media.test/a.jpg', 'https://media.test/b.jpg', 'https://media.test/c.jpg',
    'https://media.test/detached-b.jpg', 'https://media.test/detached-a.jpg'
]);

// Modulo masonry assigns from the already-filtered ordered list and preserves each column order.
const ordered = Array.from({ length: 16 }, (_, index) => ({ id: String(index + 1).padStart(2, '0') }));
assert.deepEqual(assignment(ordered, 4).map((column) => column.map(({ record }) => record.id)), [
    ['01', '05', '09', '13'], ['02', '06', '10', '14'],
    ['03', '07', '11', '15'], ['04', '08', '12', '16']
]);
for (const count of [1, 2, 3, 4]) {
    const columns = assignment(ordered, count);
    assert.equal(columns.length, count);
    assert.equal(columns.flat().length, ordered.length, 'each record must appear exactly once');
    columns.forEach((column, columnIndex) => {
        assert.deepEqual(column.map(({ itemIndex }) => itemIndex),
            Array.from({ length: column.length }, (_, index) => columnIndex + index * count));
    });
}
assert.deepEqual(assignment([], 4), [[], [], [], []]);
assert.deepEqual(assignment(ordered.slice(0, 3), 0).map((column) => column.length), [3]);

// Density mappings retain current 3/4 defaults and cap counts to usable tile width.
context.__density = vm.runInContext(`({
    mobileLarge: getMasonryColumnCountForDensity(3, 'large', 320, 4),
    mobileDefault: getMasonryColumnCountForDensity(3, 'default', 320, 4),
    mobileDense: getMasonryColumnCountForDensity(3, 'dense', 320, 4),
    desktopLarge: getMasonryColumnCountForDensity(4, 'large', 900, 7),
    desktopDefault: getMasonryColumnCountForDensity(4, 'default', 900, 7),
    desktopDense: getMasonryColumnCountForDensity(4, 'dense', 900, 7),
    narrowDense: getMasonryColumnCountForDensity(4, 'dense', 190, 4)
})`, context);
assert.deepEqual(JSON.parse(JSON.stringify(context.__density)), {
    mobileLarge: 2, mobileDefault: 3, mobileDense: 4,
    desktopLarge: 3, desktopDefault: 4, desktopDense: 5,
    narrowDense: 2
});

// Preference state is explicitly allow-listed, validated, and defaults are stable.
const defaults = JSON.parse(JSON.stringify(vm.runInContext('normalizePreferences(null)', context)));
assert.deepEqual(defaults, {
    playGifsInGrid: false, hideSmall: true, excludeDuplicates: true,
    masonryDensity: 'default', mediaType: 'all', orientation: 'all', minWidth: 0, minHeight: 0,
    launcherVisible: true, launcherPosition: { edge: 'bottom', offset: 1 }
});
context.__savedPrefs = {
    playGifsInGrid: true, hideSmall: false, excludeDuplicates: false,
    masonryDensity: 'dense', mediaType: 'video', orientation: 'portrait',
    minWidth: 1550, minHeight: 250, unexpected: 'ignored', pageUrl: 'https://private.test/'
};
assert.deepEqual(JSON.parse(JSON.stringify(vm.runInContext('normalizePreferences(globalThis.__savedPrefs)', context))), {
    playGifsInGrid: true, hideSmall: false, excludeDuplicates: false,
    masonryDensity: 'dense', mediaType: 'video', orientation: 'portrait', minWidth: 1600, minHeight: 300,
    launcherVisible: true, launcherPosition: { edge: 'bottom', offset: 1 }
});
context.__launcherPrefs = vm.runInContext(`normalizePreferences({ launcherVisible: false, launcherPosition: { edge: 'top', offset: 0.3728 } })`, context);
assert.equal(context.__launcherPrefs.launcherVisible, false);
assert.deepEqual(JSON.parse(JSON.stringify(context.__launcherPrefs.launcherPosition)), { edge: 'top', offset: 0.373 });
context.__invalidLauncherPrefs = vm.runInContext(`normalizePreferences({ launcherVisible: 'false', launcherPosition: { edge: 'diagonal', offset: Infinity } })`, context);
assert.equal(context.__invalidLauncherPrefs.launcherVisible, true);
assert.deepEqual(JSON.parse(JSON.stringify(context.__invalidLauncherPrefs.launcherPosition)), { edge: 'bottom', offset: 1 });
context.__badPrefs = { playGifsInGrid: 'yes', hideSmall: 1, masonryDensity: 'extreme', mediaType: 'audio', orientation: 'diagonal', minWidth: 'bad', minHeight: -500 };
assert.deepEqual(JSON.parse(JSON.stringify(vm.runInContext('normalizePreferences(globalThis.__badPrefs)', context))), defaults, 'malformed and unknown preference values must fall back to defaults');

// Theme preferences are validated and keyed by an exact normalized HTTP(S) origin.
assert.equal(vm.runInContext("normalizeThemePreference('dark')", context), 'dark');
assert.equal(vm.runInContext("normalizeThemePreference('light')", context), 'light');
assert.equal(vm.runInContext("normalizeThemePreference('unexpected')", context), 'system');
assert.equal(vm.runInContext("siteThemeStorageKey('https://example.test')", context), 'via-gallery.theme.v1:https://example.test');
assert.equal(vm.runInContext("siteThemeStorageKey('http://example.test')", context), 'via-gallery.theme.v1:http://example.test');
assert.equal(vm.runInContext("siteThemeStorageKey('https://example.test:8443')", context), 'via-gallery.theme.v1:https://example.test:8443');
assert.notEqual(vm.runInContext("siteThemeStorageKey('https://one.example.test')", context), vm.runInContext("siteThemeStorageKey('https://example.test')", context));
assert.equal(vm.runInContext("siteThemeStorageKey('https://example.test/path')", context), null, 'a path is not a site origin');
assert.equal(vm.runInContext("siteThemeStorageKey('file:///tmp/page.html')", context), null, 'opaque/non-web origins are not persisted');
assert.equal(vm.runInContext("preferenceSnapshot({ ...DEFAULT_PREFERENCES, themePreference: 'dark' }).themePreference", context), undefined,
    'site-specific theme must not leak into the installation-wide preference snapshot');

// Both platform adapters read and write global preferences and origin-scoped theme independently.
const initialUserscriptPrefs = { masonryDensity: 'dense', playGifsInGrid: true };
context.__userscriptStore = { 'via-gallery.preferences.v1': initialUserscriptPrefs };
vm.runInContext(`
    GM_getValue = (key, fallback) => Object.prototype.hasOwnProperty.call(globalThis.__userscriptStore, key)
        ? globalThis.__userscriptStore[key] : fallback;
    GM_setValue = (key, value) => { globalThis.__userscriptStore[key] = value; };
`, context);
vm.runInContext(read('src/adapters/userscript.js'), context, { filename: 'userscript adapter test context' });
const userscriptRuntimeAdapter = vm.runInContext('createUserscriptAdapter()', context);
assert.deepEqual(JSON.parse(JSON.stringify(await userscriptRuntimeAdapter.loadPreferences())), initialUserscriptPrefs);
const updatedUserscriptPrefs = { playGifsInGrid: false, masonryDensity: 'large' };
await userscriptRuntimeAdapter.savePreferences(updatedUserscriptPrefs);
assert.deepEqual(JSON.parse(JSON.stringify(context.__userscriptStore['via-gallery.preferences.v1'])), updatedUserscriptPrefs);
assert.equal(await userscriptRuntimeAdapter.loadSiteTheme('https://one.test'), null);
await userscriptRuntimeAdapter.saveSiteTheme('https://one.test', 'dark');
await userscriptRuntimeAdapter.saveSiteTheme('https://two.test', 'light');
assert.equal(await userscriptRuntimeAdapter.loadSiteTheme('https://one.test'), 'dark');
assert.equal(await userscriptRuntimeAdapter.loadSiteTheme('https://two.test'), 'light');
assert.equal(context.__userscriptStore['via-gallery.theme.v1:https://one.test'], 'dark');
assert.equal(context.__userscriptStore['via-gallery.theme.v1:https://two.test'], 'light');
assert.equal(await userscriptRuntimeAdapter.loadSiteTheme('https://one.test/path'), null, 'invalid origin arguments must not access persisted preferences');

context.__chromeStore = { 'via-gallery.preferences.v1': { hideSmall: false, orientation: 'portrait' } };
context.chrome = {
    storage: {
        local: {
            get(key, callback) { callback(Object.prototype.hasOwnProperty.call(context.__chromeStore, key) ? { [key]: context.__chromeStore[key] } : {}); },
            set(values, callback) { Object.assign(context.__chromeStore, values); callback(); }
        }
    },
    runtime: { lastError: null }
};
vm.runInContext(read('src/adapters/chromium.js'), context, { filename: 'Chromium adapter test context' });
const chromiumRuntimeAdapter = vm.runInContext('createChromiumAdapter()', context);
assert.deepEqual(JSON.parse(JSON.stringify(await chromiumRuntimeAdapter.loadPreferences())), context.__chromeStore['via-gallery.preferences.v1']);
const updatedChromiumPrefs = { hideSmall: true, masonryDensity: 'dense' };
await chromiumRuntimeAdapter.savePreferences(updatedChromiumPrefs);
assert.deepEqual(JSON.parse(JSON.stringify(context.__chromeStore['via-gallery.preferences.v1'])), updatedChromiumPrefs);
assert.equal(await chromiumRuntimeAdapter.loadSiteTheme('https://one.test'), null);
await chromiumRuntimeAdapter.saveSiteTheme('https://one.test', 'dark');
await chromiumRuntimeAdapter.saveSiteTheme('https://two.test', 'light');
assert.equal(await chromiumRuntimeAdapter.loadSiteTheme('https://one.test'), 'dark');
assert.equal(await chromiumRuntimeAdapter.loadSiteTheme('https://two.test'), 'light');
assert.equal(context.__chromeStore['via-gallery.theme.v1:https://one.test'], 'dark');
assert.equal(context.__chromeStore['via-gallery.theme.v1:https://two.test'], 'light');

// Source-level integration contracts for browser features and lifecycle boundaries.
const app = read('src/core/app.js');
const grid = read('src/core/grid.js');
const discovery = read('src/core/discovery.js');
const state = read('src/core/state.js');
const template = read('src/core/template.js');
const userscriptAdapter = read('src/adapters/userscript.js');
const chromiumAdapter = read('src/adapters/chromium.js');
const manifestTemplate = JSON.parse(read('src/extension/manifest.template.json'));
const build = read('build.mjs');
const readme = read('README.md');
const changelog = read('CHANGELOG.md');
const contributing = read('CONTRIBUTING.md');
const privacy = read('PRIVACY.md');
const projectMetadata = read('metadata/project.yml');
const githubMetadata = read('metadata/github.md');
const storeMetadata = read('metadata/chrome-web-store.md');
const architectureDocs = read('docs/ARCHITECTURE.md');
const distributionDocs = read('docs/DISTRIBUTION.md');
const permissionsDocs = read('docs/PERMISSIONS.md');
const screenshotsPlaceholder = read('screenshots/README.md');
const featuresDocs = read('docs/FEATURES.md');

assert.match(app, /await Promise\.allSettled\(/, 'preferences must load before UI construction');
assert.ok(app.indexOf('await Promise.allSettled(') < app.indexOf('document.createElement(\'div\')'), 'theme and preferences resolve before the host becomes visible');
assert.match(app, /schedulePreferenceSave\(/, 'preference changes must be persisted');
assert.match(app, /closeGallery\(false, revealAfterRestore\)/, 'Find on page must wait for gallery/history restoration before page scrolling');
assert.match(app, /element\.scrollIntoView\(\{ behavior: 'smooth', block: 'center'/, 'Find on page scrolls the exact source after restore');
assert.match(app, /highlightPageElement\(element\)/, 'Find on page must temporarily highlight the source element');
assert.match(app, /viewerInfoPanel/);
assert.match(app, /appendViewerInfoRow\(content, 'Source host'/);
assert.match(app, /appendViewerInfoRow\(content, 'Filename'/);
assert.doesNotMatch(app.slice(app.indexOf('function mediaURLDetails'), app.indexOf('function appendViewerInfoRow')), /parsed\.search|parsed\.href/, 'viewer info must not expose source query strings or full URLs');
assert.match(app, /calculateNativeSizeScale\(/);
assert.match(read('src/core/viewer.js'), /function calculateNativeSizeScale/);
assert.match(app, /state\.zoom\.nativeSize/);
assert.match(app, /getMasonryColumnCountForDensity\(/);
assert.match(app, /viewerImage\.naturalWidth/);
assert.match(app, /videoDimensions\(viewerVideo\)/);
assert.match(app, /updateDimensionAvailabilityNote\(/);
assert.match(app, /const relevantRecords = collection\.filter\(\(record\) => state\.mediaType === 'all' \|\| record\.type === state\.mediaType\)/, 'dimension explanation should count the active media-type selection');
assert.match(app, /function clearSourceHighlight\(/, 'temporary webpage highlighting must have an explicit cleanup path');
assert.match(app, /viewerNativeSize\.textContent = state\.zoom\.nativeSize \? 'Fit' : '1:1'/);
assert.match(app, /viewerNativeSize\.tabIndex = state\.controlsVisible && isImage && !viewerNativeSize\.disabled \? 0 : -1/);
assert.match(grid, /MIN_MASONRY_TILE_WIDTH/);
assert.match(discovery, /function imageDimensions\(img\)[\s\S]*?img\?\.naturalWidth[\s\S]*?img\?\.naturalHeight/);
assert.match(discovery, /function readVideoSource[\s\S]*?intrinsicDimensionPair\(video\.videoWidth, video\.videoHeight\)/);
assert.doesNotMatch(discovery, /naturalWidth\s*\|\|\s*Number\(img\.getAttribute\('width'\)\)/, 'image presentation attributes must not be used as intrinsic filter dimensions');
assert.match(grid, /ratio > ORIENTATION_RATIO_TOLERANCE/);
assert.match(grid, /ratio < 1 \/ ORIENTATION_RATIO_TOLERANCE/);
assert.match(grid, /orientation === 'unknown' \|\| orientation !== state\.orientation/);
assert.match(grid, /state\.minWidth && \(!hasValidDimensions\(record\)/);
assert.match(grid, /state\.minHeight && \(!hasValidDimensions\(record\)/);
assert.match(grid, /function getMasonryColumnCountForDensity/);
assert.match(state, /PREFERENCE_STORAGE_KEY/);
assert.match(state, /masonryDensity: 'default'/);
assert.match(template, /id="masonryDensity"/);
assert.match(template, /id="dimensionAvailabilityNote"/);
assert.match(template, /id="viewerLocate"/);
assert.match(template, /id="viewerInfoToggle"/);
assert.match(template, /id="viewerInfoPanel"/);
assert.match(template, /id="viewerNativeSize"/);
assert.match(template, /--gallery-base-column-count:\s*3/);
assert.match(template, /--gallery-base-column-count:\s*4/);
assert.match(template, /\.gallery-column\s*\{/);
assert.match(template, /\.viewer-info-panel\s*\{/);
assert.match(userscriptAdapter, /GM_getValue/);
assert.match(userscriptAdapter, /GM_setValue/);
assert.match(chromiumAdapter, /chrome\.storage\.local\.get/);
assert.match(chromiumAdapter, /chrome\.storage\.local\.set/);
assert.ok(manifestTemplate.permissions.includes('storage'));
assert.match(build, /manifest\.permissions\.includes\('storage'\)/, 'build validation must enforce the extension storage permission');
assert.ok(manifestTemplate.permissions.includes('downloads'));
assert.doesNotMatch(userscriptAdapter, /localStorage/);
assert.doesNotMatch(chromiumAdapter, /localStorage/);
assert.match(build, /GM_getValue/);
assert.match(build, /GM_setValue/);
assert.match(build, /storage/);
assert.match(changelog, /## 1\.3\.4/);
assert.match(changelog, /## 1\.0\.0/);
assert.match(readme, /masonry density/i);
assert.match(readme, /remember.*preferences|persistent preferences/i);

// v1.3.4 D1, close control, viewer spacing, reticle, and complete per-site appearance integration.
assert.match(grid, /function collectionComposition\(records = collectionRecords\(\)\)/);
assert.match(grid, /composition\[orientationOf\(record\)\] \+= 1/);
assert.match(app, /const composition = collectionComposition\(collection\)/, 'composition must be based on the full collection, not filtered records');
assert.match(app, /statUnknownOrientation/);
assert.match(template, /role="group" aria-labelledby="compositionHeading"/);
for (const id of ['statPortrait', 'statLandscape', 'statSquare', 'statUnknownOrientation']) assert.match(template, new RegExp(`id="${id}"`));
assert.match(template, /counts use the current collection/i);
assert.match(template, /class="launcher app-close"[^>]*aria-label="Close Gallery Mode"/);
assert.match(template, /\.app-close\s*\{[^}]*position:\s*absolute[^}]*right:\s*max\(16px,\s*env\(safe-area-inset-right\)\)[^}]*bottom:\s*max\(18px,\s*env\(safe-area-inset-bottom\)\)/);
assert.match(app, /appClose\.addEventListener\('click', \(\) => closeGallery\(\)\)/);
assert.match(template, /\.viewer-top\s*\{[^}]*column-gap:\s*7px/);
assert.match(template, /<circle cx="12" cy="12" r="6\.4"\/><path d="M12 2\.5v6\.2M21\.5 12h-6\.2M12 21\.5v-6\.2M2\.5 12h6\.2"\/>/);
const locateStart = template.indexOf('id="viewerLocate"');
const locateButton = template.slice(locateStart, template.indexOf('</button>', locateStart));
assert.match(locateButton, /stroke-width="1\.9"/);
assert.match(template, /:host\(\[data-theme="dark"\]\)/);
assert.match(template, /Unknown means image dimensions are unavailable/);
assert.match(template, /Remembered separately for each site origin/);
assert.match(template, /--vg-app-bg:/);
assert.match(template, /--vg-viewer-top-gradient:/);
assert.match(template, /id="themeMode"[\s\S]*?value="system"[\s\S]*?value="light"[\s\S]*?value="dark"/);
assert.match(app, /matchMedia\('\(prefers-color-scheme: dark\)'\)/);
assert.match(app, /state\.themePreference === 'system'/);
assert.match(app, /adapter\.loadSiteTheme\(themeSiteOrigin\)/);
assert.match(app, /adapter\.saveSiteTheme\(themeSiteOrigin, preference\)/);
assert.match(app, /host\.setAttribute\('data-theme', resolved\)/);
assert.match(state, /SITE_THEME_STORAGE_PREFIX/);
assert.match(state, /url\.origin !== origin/);
assert.match(userscriptAdapter, /function loadUserscriptSiteTheme/);
assert.match(userscriptAdapter, /function saveUserscriptSiteTheme/);
assert.match(chromiumAdapter, /function loadChromiumSiteTheme/);
assert.match(chromiumAdapter, /function saveChromiumSiteTheme/);
assert.match(readme, /separately for each site origin/i);
assert.match(readme, /collection composition/i);



// v1.3.5 WebP prober initialization and failure safety.
const webpHeader = new Uint8Array(21);
webpHeader.set([0x52, 0x49, 0x46, 0x46], 0);
webpHeader.set([0x57, 0x45, 0x42, 0x50], 8);
webpHeader.set([0x56, 0x50, 0x38, 0x58], 12);
webpHeader[20] = 0x02;
context.__webpHeader = webpHeader;
const missingWebpDependencyResult = await vm.runInContext(
    `createWebpAnimationProber({}).probe('https://media.test/missing.webp')`, context
);
assert.equal(missingWebpDependencyResult, false, 'missing platform fetch support must resolve safely as unclassified/static');
let webpFetchCalls = 0;
context.__webpAdapter = {
    fetchHeaderBytes: async () => {
        webpFetchCalls += 1;
        return context.__webpHeader;
    }
};
vm.runInContext('globalThis.__webpProber = createWebpAnimationProber(globalThis.__webpAdapter)', context);
const duplicateProbeResults = await Promise.all([
    vm.runInContext(`globalThis.__webpProber.probe('https://media.test/animated.webp')`, context),
    vm.runInContext(`globalThis.__webpProber.probe('https://media.test/animated.webp')`, context)
]);
assert.deepEqual(duplicateProbeResults, [true, true], 'the prober should detect a valid animated WebP header');
assert.equal(webpFetchCalls, 1, 'a URL probe should only be fetched once per prober cache entry');
context.__rejectingWebpAdapter = { fetchHeaderBytes: () => Promise.reject(new Error('synthetic network failure')) };
const failedProbeResult = await vm.runInContext(
    `createWebpAnimationProber(globalThis.__rejectingWebpAdapter).probe('https://media.test/rejected.webp')`, context
);
assert.equal(failedProbeResult, false, 'a rejected platform probe must resolve safely rather than reject unhandled');

// v1.3.5 interaction ownership: the actual viewer helpers are tested with HTMLMediaElement-like states.
context.__videoState = { paused: true, ended: false, getRootNode: () => ({ fullscreenElement: null }) };
context.__videoRecord = { type: 'video' };
context.__documentState = { fullscreenElement: null, webkitFullscreenElement: null };
const videoOwns = (expression) => vm.runInContext(expression, context);
assert.equal(videoOwns('nativeVideoOwnsInteraction(globalThis.__videoRecord, globalThis.__videoState, globalThis.__documentState)'), false,
    'paused, non-fullscreen video returns interaction to the viewer');
context.__videoState.paused = false;
assert.equal(videoOwns('nativeVideoOwnsInteraction(globalThis.__videoRecord, globalThis.__videoState, globalThis.__documentState)'), true,
    'playing video gives interaction ownership to the native player');
context.__videoState.paused = true;
context.__documentState.fullscreenElement = context.__videoState;
assert.equal(videoOwns('nativeVideoOwnsInteraction(globalThis.__videoRecord, globalThis.__videoState, globalThis.__documentState)'), true,
    'paused fullscreen video remains under native-player ownership');
context.__documentState.fullscreenElement = null;
context.__videoState.webkitDisplayingFullscreen = true;
assert.equal(videoOwns('nativeVideoOwnsInteraction(globalThis.__videoRecord, globalThis.__videoState, globalThis.__documentState)'), true,
    'prefixed mobile fullscreen state is recognised');
context.__videoState.webkitDisplayingFullscreen = false;
context.__videoState.webkitPresentationMode = 'fullscreen';
assert.equal(videoOwns('nativeVideoOwnsInteraction(globalThis.__videoRecord, globalThis.__videoState, globalThis.__documentState)'), true,
    'WebKit presentation-mode fullscreen is recognised');
context.__videoState.webkitPresentationMode = 'inline';
context.__videoState.getRootNode = () => ({ fullscreenElement: context.__videoState });
assert.equal(videoOwns('nativeVideoOwnsInteraction(globalThis.__videoRecord, globalThis.__videoState, globalThis.__documentState)'), true,
    'fullscreen state is also detected from the video shadow root');
context.__videoState.getRootNode = () => ({ fullscreenElement: null });
context.__videoRecord.type = 'image';
context.__videoState.paused = false;
assert.equal(videoOwns('nativeVideoOwnsInteraction(globalThis.__videoRecord, globalThis.__videoState, globalThis.__documentState)'), false,
    'video element state must not claim ownership for image media');

// Wheel classification deliberately ignores ordinary mouse-wheel events and ambiguous large deltas.
context.__wheel = { deltaMode: 1, deltaX: 0, deltaY: 3, ctrlKey: false };
assert.equal(vm.runInContext('classifyViewerWheelInput(globalThis.__wheel)', context), null, 'line-mode mouse wheel is ignored');
context.__wheel = { deltaMode: 0, deltaX: 0, deltaY: 120, ctrlKey: false };
assert.equal(vm.runInContext('classifyViewerWheelInput(globalThis.__wheel)', context), null, 'large pixel wheel steps are not mistaken for trackpad gestures');
context.__wheel = { deltaMode: 0, deltaX: 1, deltaY: -18, ctrlKey: false };
assert.equal(vm.runInContext('classifyViewerWheelInput(globalThis.__wheel)', context), 'trackpad-scroll', 'small vertical pixel deltas are identified as trackpad scrolling');
context.__wheel = { deltaMode: 0, deltaX: 0, deltaY: -30, ctrlKey: true };
assert.equal(vm.runInContext('classifyViewerWheelInput(globalThis.__wheel)', context), 'pinch', 'ctrl-modified pixel wheel input is treated as browser/trackpad pinch');
context.__wheel = { deltaMode: 0, deltaX: 45, deltaY: 8, ctrlKey: false };
assert.equal(vm.runInContext('classifyViewerWheelInput(globalThis.__wheel)', context), null, 'predominantly horizontal trackpad scrolling is not claimed');

// Integration contracts: ownership checks gate keyboard, touch, wheel and chevron handlers.
const appV135 = read('src/core/app.js');
const viewerV135 = read('src/core/viewer.js');
const templateV135 = read('src/core/template.js');
const webpV135 = read('src/core/webp-prober.js');
assert.match(appV135, /const webpProber = createWebpAnimationProber\(adapter \|\| \{\}\)/,
    'the app must construct its platform-backed WebP prober inside the app scope');
assert.ok(appV135.indexOf('const webpProber = createWebpAnimationProber') < appV135.indexOf('scanMedia();'),
    'the WebP prober must be initialized before the first media scan');
assert.match(appV135, /Promise\.resolve\(\)[\s\S]*?webpProber\.probe\(targetURL\)[\s\S]*?\.catch\(\(\) => \{/,
    'scheduled probes must guard asynchronous failures');
assert.match(webpV135, /typeof adapter\.fetchHeaderBytes !== 'function'/,
    'missing adapter fetch support must be handled safely');
assert.match(appV135, /function nativeVideoPlayerOwnsInteraction\(\)/);
assert.match(appV135, /viewerPrev\.hidden = !navigationAvailable/);
assert.match(appV135, /viewerNext\.hidden = !navigationAvailable/);
assert.match(appV135, /if \(state\.isViewerOpen && nativeVideoPlayerOwnsInteraction\(\)\) return/,
    'native player ownership must be checked before keyboard interception');
assert.match(appV135, /function syncViewerInteractionOwnership\(\)/);
assert.match(appV135, /'play', 'playing', 'pause', 'ended', 'emptied', 'loadedmetadata'/,
    'video playback events must refresh ownership');
assert.match(appV135, /document\.addEventListener\('fullscreenchange', syncViewerInteractionOwnership\)/);
assert.match(appV135, /shadow\.addEventListener\('fullscreenchange', syncViewerInteractionOwnership\)/);
assert.match(appV135, /if \(activeRecord\.type === 'video' && nativeVideoPlayerOwnsInteraction\(\)\)/,
    'touch handlers must immediately relinquish input while the native player owns it');
assert.match(appV135, /if \(activeRecord\.type === 'video' && state\.gesture\.type !== 'swipe'\)/,
    'video must never enter image pinch/pan zoom handling');
assert.match(appV135, /if \(event\.touches\.length > 1 && event\.cancelable\) event\.preventDefault\(\)/,
    'paused video touch pinches are suppressed without applying zoom');
assert.match(appV135, /if \(record\.type !== 'image'\) return/,
    'recognized touchpad gestures do not zoom videos');
assert.match(appV135, /const inputKind = classifyViewerWheelInput\(event\)/,
    'wheel handler must classify the input before consuming it');
assert.match(appV135, /if \(!inputKind\) return/,
    'unrecognised/ordinary wheel events must not be prevented');
assert.match(appV135, /viewerPrev\.addEventListener\('click', \(\) => \{ if \(!nativeVideoPlayerOwnsInteraction\(\)\)/);
assert.match(appV135, /viewerNext\.addEventListener\('click', \(\) => \{ if \(!nativeVideoPlayerOwnsInteraction\(\)\)/);
assert.match(viewerV135, /function nativeVideoOwnsInteraction\(/);
assert.match(viewerV135, /function classifyViewerWheelInput\(/);
assert.match(templateV135, /\.viewer\.is-native-player-owner,[\s\S]*?touch-action: auto/);
assert.match(templateV135, /\.viewer\.is-native-player-owner \.viewer-nav \{ pointer-events: none; \}/);

assert.match(featuresDocs, /paused inline video allows viewer navigation/i);
assert.match(featuresDocs, /do not consistently identify physical wheel hardware/i);

// v1.3.6 identity continuity and documentation architecture.
assert.match(projectMetadata, /name: "Gallery Mode"/);
assert.match(projectMetadata, /slug: "gallery-mode"/);
assert.match(projectMetadata, /version: "1\.3\.7"/);
assert.match(projectMetadata, /license: "MIT"/);
assert.match(projectMetadata, /Browse images and videos from any webpage in a clean, immersive gallery\./);
assert.match(projectMetadata, /Turn any webpage into a gallery of images and videos\./);
assert.match(read('package.json'), /"name": "gallery-mode"/);
assert.match(read('package.json'), /"version": "1\.3\.7"/);
assert.match(read('package.json'), /"license": "MIT"/);
assert.match(build, /dist\/gallery-mode\.user\.js/);
assert.match(build, /project\.literalName/);
assert.match(build, /metadata\/project\.yml/);
assert.equal(manifestTemplate.name, 'Gallery Mode');
assert.equal(manifestTemplate.short_name, 'Gallery Mode');
assert.equal(manifestTemplate.description, 'Turn any webpage into a gallery of images and videos.');
assert.match(read('src/adapters/userscript.js'), /Open Gallery Mode/);
assert.match(template, /aria-label="Open Gallery Mode"/);
assert.match(template, /aria-label="Gallery Mode"/);
assert.match(template, /aria-label="Gallery Mode views"/);
assert.match(changelog, /## 1\.3\.6 — Gallery Mode identity and documentation architecture/);
assert.match(changelog, /## 1\.3\.7 — Extension popup, launcher positioning and interaction hardening/);
assert.match(changelog, /## 1\.0\.0 — Initial image gallery/);
assert.match(readme, /dist\/gallery-mode\.user\.js/);
assert.doesNotMatch(readme, /dist\/via-gallery\.user\.js/);
const generatedUserscript = read('dist/gallery-mode.user.js');
const generatedManifest = JSON.parse(read('dist/chromium/manifest.json'));
assert.match(generatedUserscript, /^\/\/ ==UserScript==\n\/\/ @name\s+Gallery Mode/m);
assert.match(generatedUserscript, /@namespace\s+https:\/\/viayoo\.com\/userscripts\/via-gallery/);
assert.doesNotMatch(generatedUserscript, /Via Gallery/);
assert.equal(generatedManifest.name, 'Gallery Mode');
assert.equal(generatedManifest.short_name, 'Gallery Mode');
assert.equal(generatedManifest.version, '1.3.7');
assert.equal(generatedManifest.action.default_title, 'Gallery Mode');
assert.equal(generatedManifest.action.default_popup, 'popup/popup.html');
assert.equal(fs.existsSync(path.join(root, 'dist/via-gallery.user.js')), false);
for (const doc of [
    'docs/ARCHITECTURE.md', 'docs/FEATURES.md', 'docs/BUILDING.md',
    'docs/DISTRIBUTION.md', 'docs/PERMISSIONS.md', 'docs/POPUP.md', 'metadata/github.md',
    'metadata/chrome-web-store.md', 'screenshots/README.md', 'CONTRIBUTING.md', 'PRIVACY.md'
]) assert.ok(fs.existsSync(path.join(root, doc)), `Missing documentation file ${doc}`);
assert.match(contributing, /npm run build[\s\S]*npm run validate[\s\S]*npm test/);
assert.match(privacy, /does not include analytics, advertising, telemetry, crash reporting/);
assert.match(privacy, /WebP/);
assert.match(architectureDocs, /via-gallery\.preferences\.v1/);
assert.match(distributionDocs, /stable legacy metadata identifier/);
assert.match(permissionsDocs, /GM_xmlhttpRequest/);
assert.match(githubMetadata, /MIT License/);
assert.match(storeMetadata, /Not yet established/);
assert.match(screenshotsPlaceholder, /No screenshots or promotional artwork are included/);


// v1.3.7 popup, launcher position persistence, host-page hardening and UI polish.
const popupHtml = read('src/extension/popup/popup.html');
const popupCss = read('src/extension/popup/popup.css');
const popupJs = read('src/extension/popup/popup.js');
const serviceWorker = read('src/extension/service-worker.js');
assert.equal(manifestTemplate.action.default_popup, 'popup/popup.html');
assert.match(popupHtml, /id="toggleGallery"/);
assert.match(popupHtml, /id="launcherVisible"/);
assert.match(popupHtml, /id="launcherPosition"/);
assert.match(popupHtml, /id="mediaSummary"/);
for (const preset of ['top-left', 'top-centre', 'top-right', 'right-centre', 'bottom-right', 'bottom-centre', 'bottom-left', 'left-centre']) {
    assert.match(popupHtml, new RegExp(`value="${preset}"`));
    assert.ok(popupJs.includes(`'${preset}'`), `Popup preset ${preset} must map to an edge-relative position`);
}
assert.match(popupJs, /via-gallery:popup:get-state/);
assert.match(popupJs, /via-gallery:popup:toggle/);
assert.match(popupJs, /via-gallery:popup:set-launcher-visible/);
assert.match(popupJs, /via-gallery:popup:set-launcher-position/);
assert.match(popupJs, /via-gallery:popup-state/);
assert.match(chromiumAdapter, /function notifyPopupState|notifyPopupState\(snapshot\)/);
assert.match(chromiumAdapter, /via-gallery:popup:get-state/);
assert.match(chromiumAdapter, /handlers\.setLauncherPosition/);
assert.match(serviceWorker, /via-gallery:webp-header/);
assert.doesNotMatch(serviceWorker, /chrome\.action\.onClicked/);
assert.match(app, /function popupStateSnapshot\(\)/);
assert.match(app, /counts: \{ total: collection\.length, images, videos \}/);
assert.match(app, /function applyLauncherPosition\(/);
assert.match(app, /function handleLauncherPointerDown\(/);
assert.match(app, /function finalizeLauncherDrag\(/);
assert.match(app, /normalizeLauncherPosition\(position\)/);
assert.match(app, /launcherEnabled: state\.launcherVisible/);
assert.match(app, /launcher\.hidden = !adapter\.showFloatingLauncher \|\| !state\.launcherVisible/);
assert.match(state, /launcherVisible: typeof source\.launcherVisible === 'boolean'/);
assert.match(state, /launcherPosition: normalizeLauncherPosition\(source\.launcherPosition\)/);
assert.match(template, /id="safeAreaProbe"/);
assert.match(template, /\.app-close \{[^}]*cursor: pointer[^}]*touch-action: manipulation/);
assert.match(app, /host\.addEventListener\('click', \(event\) => \{[\s\S]*?event\.stopPropagation\(\)/);
assert.match(app, /if \(\!host\.isConnected && document\.documentElement\) ensureHostAttached\(\)/);
assert.match(app, /function locateCurrentMedia\(event\)/);
assert.match(app, /event\?\.preventDefault\?\.\(\)/);
assert.match(app, /closeGallery\(false, revealAfterRestore\)/);
assert.match(template, /M12 2\.5v6\.2M21\.5 12h-6\.2M12 21\.5v-6\.2M2\.5 12h6\.2/);
assert.match(template, /rgba\(0,0,0,\.40\).*rgba\(0,0,0,\.18\)/);
assert.match(popupCss, /width: 292px/);
assert.match(popupCss, /:focus-visible/);
assert.match(popupHtml, /<script src="popup\.js" defer><\/script>/);
assert.match(read('LICENSE'), /MIT License[\s\S]*Copyright \(c\) 2026 Elasto Chalwe/);
assert.match(read('package.json'), /"license": "MIT"/);
assert.match(projectMetadata, /license: "MIT"/);
assert.ok(fs.existsSync(path.join(root, 'tests/fixtures/chatbot-enabled-page.html')));
assert.ok(fs.existsSync(path.join(root, 'tests/fixtures/jump-to-media-page.html')));
assert.match(read('docs/POPUP.md'), /normalised offset/);

// Exercise the popup controller with a small dependency-free browser API/DOM harness.
function makePopupHarness({ url = 'https://example.test/article', initialState = null } = {}) {
    const ids = ['pageState', 'toggleGallery', 'launcherVisible', 'launcherPosition', 'mediaSummary', 'message'];
    const elements = new Map(ids.map((id) => [id, {
        id, textContent: '', disabled: false, checked: false, value: '', hidden: false,
        listeners: new Map(),
        addEventListener(type, handler) { this.listeners.set(type, handler); }
    }]));
    let state = initialState || {
        active: false, launcherEnabled: true, launcherVisible: true,
        launcherPosition: { edge: 'bottom', offset: 1 }, scanComplete: true,
        counts: { total: 12, images: 9, videos: 3 }
    };
    const runtimeListeners = [];
    const actions = [];
    const chromeApi = {
        runtime: {
            lastError: null,
            onMessage: { addListener(handler) { runtimeListeners.push(handler); } }
        },
        tabs: {
            query(_query, callback) { callback(url ? [{ id: 42, url }] : []); },
            sendMessage(tabId, payload, callback) {
                actions.push({ tabId, payload });
                if (payload.type === 'via-gallery:popup:get-state') {
                    callback({ ok: true, state });
                    return;
                }
                if (payload.type === 'via-gallery:popup:toggle') state = { ...state, active: !state.active };
                if (payload.type === 'via-gallery:popup:set-launcher-visible') {
                    state = { ...state, launcherEnabled: payload.visible, launcherVisible: payload.visible };
                }
                if (payload.type === 'via-gallery:popup:set-launcher-position') {
                    state = { ...state, launcherPosition: payload.position };
                }
                callback({ ok: true, state });
            }
        }
    };
    vm.runInNewContext(popupJs, {
        document: { getElementById: (id) => elements.get(id) },
        chrome: chromeApi,
        Number, Object, String, Promise, Error, RegExp, Math, setTimeout, clearTimeout
    }, { filename: 'popup.js test harness' });
    return { elements, actions, runtimeListeners, getState: () => state };
}

const popupHarness = makePopupHarness();
await new Promise((resolve) => setImmediate(resolve));
const popupElements = popupHarness.elements;
assert.equal(popupElements.get('toggleGallery').textContent, 'Launch Gallery Mode');
assert.equal(popupElements.get('pageState').textContent, 'Gallery Mode is closed');
assert.equal(popupElements.get('mediaSummary').textContent, '12 items · 9 images · 3 videos');
assert.equal(popupElements.get('launcherVisible').checked, true);
assert.equal(popupElements.get('launcherPosition').value, 'bottom-right');
await popupElements.get('toggleGallery').listeners.get('click')();
assert.equal(popupHarness.getState().active, true);
assert.equal(popupElements.get('toggleGallery').textContent, 'Exit Gallery Mode');
popupElements.get('launcherVisible').checked = false;
await popupElements.get('launcherVisible').listeners.get('change')();
await new Promise((resolve) => setImmediate(resolve));
assert.equal(popupHarness.getState().launcherEnabled, false, 'popup visibility control updates the persistent launcher preference');
popupElements.get('launcherPosition').value = 'top-centre';
await popupElements.get('launcherPosition').listeners.get('change')();
await new Promise((resolve) => setImmediate(resolve));
assert.deepEqual(JSON.parse(JSON.stringify(popupHarness.getState().launcherPosition)), { edge: 'top', offset: 0.5 });
const expectedPopupPositions = {
    'top-left': { edge: 'top', offset: 0 },
    'top-centre': { edge: 'top', offset: 0.5 },
    'top-right': { edge: 'top', offset: 1 },
    'right-centre': { edge: 'right', offset: 0.5 },
    'bottom-right': { edge: 'bottom', offset: 1 },
    'bottom-centre': { edge: 'bottom', offset: 0.5 },
    'bottom-left': { edge: 'bottom', offset: 0 },
    'left-centre': { edge: 'left', offset: 0.5 }
};
for (const [preset, expected] of Object.entries(expectedPopupPositions)) {
    popupElements.get('launcherPosition').value = preset;
    popupElements.get('launcherPosition').listeners.get('change')();
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(JSON.parse(JSON.stringify(popupHarness.getState().launcherPosition)), expected, `Popup preset ${preset} maps to the correct viewport edge and offset`);
}
popupHarness.runtimeListeners[0]({
    type: 'via-gallery:popup-state',
    state: { ...popupHarness.getState(), active: false, scanComplete: true, counts: { total: 0, images: 0, videos: 0 } }
}, { tab: { id: 42 } });
assert.equal(popupElements.get('toggleGallery').textContent, 'Launch Gallery Mode', 'popup state follows a live content-script update');
assert.equal(popupElements.get('mediaSummary').textContent, 'No supported media found on this page.');

const customPopupHarness = makePopupHarness({
    initialState: {
        active: false, launcherEnabled: true, launcherVisible: true,
        launcherPosition: { edge: 'left', offset: 0.37 }, scanComplete: false,
        counts: { total: 0, images: 0, videos: 0 }
    }
});
await new Promise((resolve) => setImmediate(resolve));
assert.equal(customPopupHarness.elements.get('launcherPosition').value, 'custom');
assert.equal(customPopupHarness.elements.get('mediaSummary').textContent, 'Scanning this page…');

const restrictedPopupHarness = makePopupHarness({ url: 'chrome://extensions' });
await new Promise((resolve) => setImmediate(resolve));
assert.equal(restrictedPopupHarness.elements.get('toggleGallery').disabled, true);
assert.equal(restrictedPopupHarness.elements.get('pageState').textContent, 'Not available on this page');
assert.match(restrictedPopupHarness.elements.get('message').textContent, /HTTP and HTTPS/);

console.log('Passed Gallery Mode v1.3.7 regression checks: core compatibility, canonical identity, metadata-driven builds, popup and launcher state, storage continuity, and documentation integrity.');

