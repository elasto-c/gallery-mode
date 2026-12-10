import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const read = (relativePath) => fs.readFileSync(path.join(root, relativePath), 'utf8');

const context = vm.createContext({
    Node: { DOCUMENT_POSITION_PRECEDING: 2, DOCUMENT_POSITION_FOLLOWING: 4 },
    MAX_GIF_PREVIEW_CACHE: 32,
    MIN_MASONRY_TILE_WIDTH: 64
});
const coreForTests = [
    'src/core/constants.js',
    'src/core/state.js',
    'src/core/discovery.js',
    'src/core/grid.js',
    'src/core/viewer.js'
].map(read).join('\n\n');
vm.runInContext(coreForTests, context, { filename: 'Via Gallery core test context' });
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
    masonryDensity: 'default', mediaType: 'all', orientation: 'all', minWidth: 0, minHeight: 0
});
context.__savedPrefs = {
    playGifsInGrid: true, hideSmall: false, excludeDuplicates: false,
    masonryDensity: 'dense', mediaType: 'video', orientation: 'portrait',
    minWidth: 1550, minHeight: 250, unexpected: 'ignored', pageUrl: 'https://private.test/'
};
assert.deepEqual(JSON.parse(JSON.stringify(vm.runInContext('normalizePreferences(globalThis.__savedPrefs)', context))), {
    playGifsInGrid: true, hideSmall: false, excludeDuplicates: false,
    masonryDensity: 'dense', mediaType: 'video', orientation: 'portrait', minWidth: 1600, minHeight: 300
});
context.__badPrefs = { playGifsInGrid: 'yes', hideSmall: 1, masonryDensity: 'extreme', mediaType: 'audio', orientation: 'diagonal', minWidth: 'bad', minHeight: -500 };
assert.deepEqual(JSON.parse(JSON.stringify(vm.runInContext('normalizePreferences(globalThis.__badPrefs)', context))), defaults, 'malformed and unknown preference values must fall back to defaults');

// Both platform adapters read and write preferences through installation-scoped storage.
let userscriptStore = { masonryDensity: 'dense', playGifsInGrid: true };
context.__userscriptStore = userscriptStore;
vm.runInContext(`
    GM_getValue = (key, fallback) => globalThis.__userscriptStore ?? fallback;
    GM_setValue = (key, value) => { globalThis.__userscriptStore = value; };
`, context);
vm.runInContext(read('src/adapters/userscript.js'), context, { filename: 'userscript adapter test context' });
const userscriptRuntimeAdapter = vm.runInContext('createUserscriptAdapter()', context);
assert.deepEqual(JSON.parse(JSON.stringify(await userscriptRuntimeAdapter.loadPreferences())), userscriptStore);
const updatedUserscriptPrefs = { playGifsInGrid: false, masonryDensity: 'large' };
await userscriptRuntimeAdapter.savePreferences(updatedUserscriptPrefs);
assert.deepEqual(JSON.parse(JSON.stringify(context.__userscriptStore)), updatedUserscriptPrefs);

context.__chromeStore = { hideSmall: false, orientation: 'portrait' };
context.chrome = {
    storage: {
        local: {
            get(key, callback) { callback({ [key]: context.__chromeStore }); },
            set(values, callback) { context.__chromeStore = values['via-gallery.preferences.v1']; callback(); }
        }
    },
    runtime: { lastError: null }
};
vm.runInContext(read('src/adapters/chromium.js'), context, { filename: 'Chromium adapter test context' });
const chromiumRuntimeAdapter = vm.runInContext('createChromiumAdapter()', context);
assert.deepEqual(JSON.parse(JSON.stringify(await chromiumRuntimeAdapter.loadPreferences())), context.__chromeStore);
const updatedChromiumPrefs = { hideSmall: true, masonryDensity: 'dense' };
await chromiumRuntimeAdapter.savePreferences(updatedChromiumPrefs);
assert.deepEqual(JSON.parse(JSON.stringify(context.__chromeStore)), updatedChromiumPrefs);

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

assert.match(app, /await adapter\.loadPreferences\?\./, 'preferences must load before UI construction');
assert.match(app, /schedulePreferenceSave\(/, 'preference changes must be persisted');
assert.match(app, /closeGallery\(\);[\s\S]*?element\.scrollIntoView/, 'Find on page must restore/close the gallery before page scrolling');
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
assert.match(readme, /1\.3\.3/);
assert.match(readme, /masonry density/i);
assert.match(readme, /remember.*preferences|persistent preferences/i);

console.log('Passed Via Gallery v1.3.3 regression checks: intrinsic dimension pairs, symmetric orientation boundaries, strict unknown-dimension filtering, async metadata eligibility, minimum-size/tiny semantics, type-scoped duplicates, AND filter composition, document order, 1–4-column modulo masonry, responsive density mappings, preference validation and both platform storage adapters, and feature integration contracts.');
