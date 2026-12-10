import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const read = (relativePath) => fs.readFileSync(path.join(root, relativePath), 'utf8');

// Exercise the actual filtering, duplicate exclusion, document-order fallback,
// and modulo-assignment functions without adding a DOM/test-framework dependency.
const context = vm.createContext({
    Node: {
        DOCUMENT_POSITION_PRECEDING: 2,
        DOCUMENT_POSITION_FOLLOWING: 4
    },
    MAX_GIF_PREVIEW_CACHE: 32,
    isTinyRecord: (record) => Boolean(record.width && record.height && record.width < 96 && record.height < 96)
});
vm.runInContext(read('src/core/grid.js'), context, { filename: 'src/core/grid.js' });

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
    src,
    type = 'image',
    position = null,
    order = 0,
    width = 640,
    height = 480,
    isGif = false,
    gifURL = ''
}) {
    return {
        type,
        src,
        element: position === null ? makeElement(order, false) : makeElement(position, true),
        order,
        width,
        height,
        isGif,
        gifURL
    };
}

function setState(records, overrides = {}) {
    context.state = {
        records,
        excludeDuplicates: true,
        mediaType: 'all',
        hideSmall: false,
        orientation: 'all',
        minWidth: 0,
        minHeight: 0,
        ...overrides
    };
}

function filtered() {
    return Array.from(vm.runInContext('filteredRecords()', context));
}

function assignment(records, count) {
    context.__records = records;
    return Array.from(vm.runInContext(`distributeMasonryRecords(globalThis.__records, ${count})`, context),
        (column) => Array.from(column, (entry) => ({ record: entry.record, itemIndex: entry.itemIndex })));
}

// Modulo masonry: assignment is recalculated from the supplied ordered list.
const ordered = Array.from({ length: 16 }, (_, index) => ({ id: String(index + 1).padStart(2, '0') }));
context.__records = ordered;
assert.deepEqual(assignment(ordered, 4).map((column) => column.map(({ record }) => record.id)), [
    ['01', '05', '09', '13'],
    ['02', '06', '10', '14'],
    ['03', '07', '11', '15'],
    ['04', '08', '12', '16']
], 'four-column masonry must assign filtered sequence by itemIndex modulo columnCount');

for (const count of [1, 2, 3, 4]) {
    const columns = assignment(ordered, count);
    assert.equal(columns.length, count, `${count} columns should be produced`);
    const flattened = columns.flat();
    assert.deepEqual(flattened.map(({ record }) => record).slice().sort((a, b) => a.id.localeCompare(b.id)), ordered, 'each record must appear exactly once across the independent columns');
    columns.forEach((column, columnIndex) => {
        assert.deepEqual(column.map(({ itemIndex }) => itemIndex),
            Array.from({ length: column.length }, (_, index) => columnIndex + index * count),
            'each column must retain its relative item order and modulo positions');
    });
}

assert.deepEqual(assignment([], 4), [[], [], [], []], 'empty collections should produce empty columns');
assert.deepEqual(assignment(ordered.slice(0, 3), 0).map((column) => column.length), [3], 'invalid column counts should safely fall back to one column');

// Filtering and duplicate exclusion must happen before masonry positions are assigned.
const duplicateFirst = makeRecord({ src: 'https://media.test/shared.jpg', position: 1, order: 1 });
const duplicateSecond = makeRecord({ src: 'https://media.test/shared.jpg', position: 2, order: 2 });
const video = makeRecord({ src: 'https://media.test/video.mp4', type: 'video', position: 3, order: 3 });
const small = makeRecord({ src: 'https://media.test/tiny.jpg', position: 4, order: 4, width: 32, height: 32 });
const portrait = makeRecord({ src: 'https://media.test/portrait.jpg', position: 5, order: 5, width: 400, height: 800 });
const detached = makeRecord({ src: 'https://media.test/detached.jpg', position: null, order: 6 });
setState([duplicateFirst, duplicateSecond, video, small, portrait, detached], {
    excludeDuplicates: true,
    mediaType: 'image',
    hideSmall: true,
    orientation: 'portrait'
});
assert.deepEqual(filtered(), [portrait], 'type, duplicate, tiny and orientation filters must be applied before distribution');
assert.deepEqual(assignment(filtered(), 3).map((column) => column.map(({ record }) => record.src)), [
    ['https://media.test/portrait.jpg'], [], []
]);

setState([duplicateFirst, duplicateSecond, portrait], {
    excludeDuplicates: true,
    mediaType: 'all',
    hideSmall: false,
    orientation: 'all'
});
const deduplicated = filtered();
assert.deepEqual(deduplicated, [duplicateFirst, portrait], 'duplicate exclusion must retain the first occurrence in collection order');
assert.deepEqual(assignment(deduplicated, 2).map((column) => column.map(({ record }) => record)), [
    [duplicateFirst], [portrait]
], 'excluded duplicates must not consume modulo column positions');

// Connected elements follow current document order; detached elements retain
// discovery order. Re-running the filter must pick up a later DOM reorder.
const docA = makeRecord({ src: 'https://media.test/a.jpg', position: 20, order: 2 });
const docB = makeRecord({ src: 'https://media.test/b.jpg', position: 10, order: 1 });
const detachedA = makeRecord({ src: 'https://media.test/detached-a.jpg', position: null, order: 4 });
const detachedB = makeRecord({ src: 'https://media.test/detached-b.jpg', position: null, order: 3 });
setState([docA, docB, detachedA, detachedB], { excludeDuplicates: false });
assert.deepEqual(filtered().map((record) => record.src), [
    'https://media.test/b.jpg',
    'https://media.test/a.jpg',
    'https://media.test/detached-b.jpg',
    'https://media.test/detached-a.jpg'
]);
docA.element.position = 5;
const docC = makeRecord({ src: 'https://media.test/c.jpg', position: 15, order: 5 });
context.state.records.push(docC);
assert.deepEqual(filtered().map((record) => record.src), [
    'https://media.test/a.jpg',
    'https://media.test/b.jpg',
    'https://media.test/c.jpg',
    'https://media.test/detached-b.jpg',
    'https://media.test/detached-a.jpg'
], 'reordered connected page elements and newly discovered items must be reflected in fresh assignments');

// Verify the application contracts that cannot be fully exercised without a browser DOM.
const app = read('src/core/app.js');
const grid = read('src/core/grid.js');
const state = read('src/core/state.js');
const template = read('src/core/template.js');
const webpProber = read('src/core/webp-prober.js');
const userscriptAdapter = read('src/adapters/userscript.js');
const chromiumAdapter = read('src/adapters/chromium.js');
const serviceWorker = read('src/extension/service-worker.js');
const build = read('build.mjs');
const readme = read('README.md');

assert.match(app, /distributeMasonryRecords\(records, columnCount\)/, 'the app must build its masonry from the filtered records');
assert.match(app, /column\.insertBefore\(tile, currentAtPosition\)/, 'existing tile nodes must be moved/reconciled within independent columns');
assert.match(app, /state\.tiles\.delete\(record\)/, 'tiles excluded by changed filters must be removed from the tile map');
assert.match(app, /state\.tileObserver\?\.unobserve\(tile\)/, 'removed tiles must be unobserved');
assert.match(app, /galleryGrid\.replaceChildren\(\.\.\.nextColumns\)/, 'responsive column changes must replace only the column wrappers');
assert.match(app, /new ResizeObserver\(/, 'responsive column changes must remain observed');
assert.match(app, /image\.getAttribute\('src'\) !== source\) image\.src = source/, 'grid animation should assign the original source only when needed');
assert.doesNotMatch(app, /forceRestart|gifLoopNormalizer|viaGalleryLoopSource|viaGallerySource/, 'grid movement and viewer navigation must not carry normalization state or force source restarts');
assert.match(app, /viewerImage\.src = viewerURL/, 'Lightroom must assign the original discovered source');
assert.match(app, /const viewerURL = record\.isGif && record\.gifURL \? record\.gifURL : record\.src/, 'Lightroom must prefer the discovered original animated URL');
const viewerBlock = app.slice(app.indexOf('    function showViewerMedia()'), app.indexOf('    function navigateViewer('));
assert.doesNotMatch(viewerBlock, /gifsShouldAnimateInGrid|playGifsInGrid/, 'Lightroom source selection must be independent of the grid setting');
assert.match(app, /new IntersectionObserver\(/, 'grid media loading must remain viewport-aware');
assert.match(app, /captureStaticGifPreview\(record/, 'the existing static canvas preview path must remain');
assert.match(app, /className = 'gif-placeholder'/, 'the existing placeholder fallback must remain');
assert.match(app, /if \(!useAnimatedGif\) image\.src = record\.src/, 'static grid tiles must continue to use the page display source');
assert.match(state, /playGifsInGrid:\s*false/, 'grid animation must remain disabled by default');
assert.match(grid, /return state\.playGifsInGrid && state\.activeTab === 'grid' && state\.isOpen && !state\.isViewerOpen/, 'the setting must apply only to the open grid context');
assert.match(template, /In Lightroom, animation follows your browser’s settings\./, 'Details must explain browser-owned animation behaviour');
assert.match(template, /--gallery-column-count:\s*3/);
assert.match(template, /--gallery-column-count:\s*4/);
assert.match(template, /\.gallery-column\s*\{/);
assert.doesNotMatch(template, /^\s*columns\s*:/m, 'masonry must not use CSS multi-column layout');
assert.doesNotMatch(template, /display:\s*grid-lanes/, 'masonry must not depend on experimental grid-lanes');
assert.match(template, /\.gallery-column\s*\{[^}]*display:\s*flex;[^}]*flex-direction:\s*column/s, 'each masonry column must independently stack items vertically');
assert.match(template, /\.tile img, \.tile canvas\s*\{[^}]*height:\s*auto/s, 'media must retain natural variable height');

// Native GIF playback means there is no application GIF inspection, rewrite,
// normalization, or GIF-specific privileged messaging path.
for (const [label, source] of [
    ['app', app],
    ['userscript adapter', userscriptAdapter],
    ['Chromium adapter', chromiumAdapter],
    ['service worker', serviceWorker]
]) {
    assert.doesNotMatch(source, /createGifLoopNormalizer|fetchGifHeaderBytes|fetchGifBytes|via-gallery:gif-(?:cancel|header|bytes)|viaGalleryLoopSource|gif-loop\.js/i,
        `${label} must not retain the obsolete GIF normalization path`);
}

// WebP probing, downloads, and extension messaging remain separate capabilities.
assert.match(webpProber, /adapter\.fetchHeaderBytes/);
assert.match(userscriptAdapter, /fetchHeaderBytes\(/);
assert.match(chromiumAdapter, /fetchHeaderBytes\(/);
assert.match(chromiumAdapter, /via-gallery:webp-header/);
assert.match(serviceWorker, /via-gallery:webp-header/);
assert.match(serviceWorker, /via-gallery:webp-cancel/);
assert.match(serviceWorker, /chrome\.downloads\.download/);
assert.match(chromiumAdapter, /via-gallery:download/);
assert.match(userscriptAdapter, /GM_download/);

assert.doesNotMatch(readme, /gif-loop\.js|gif-loop-(?:infinite|finite)|8 MiB response|normalize finite|loop metadata are changed|in-memory Blob URL|forced infinite looping/i,
    'README must not describe removed GIF normalization implementation');
assert.match(readme, /browser.?s own animation preference/i);
assert.match(readme, /1\.3\.2/);
assert.match(build, /obsoleteGifNormalization/, 'build validation must reject obsolete normalization code in generated distributions');

console.log('Passed v1.3.2 regression checks: modulo masonry for 1–4 columns, empty/filtered/duplicate collections, DOM reorder and detached fallback ordering, native GIF source policy, grid/Lightroom separation, WebP and download preservation, and removal of GIF normalization.');
