import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const context = vm.createContext({ Uint8Array, Array, Number, Math, String, Map, Set });

for (const file of ['src/core/gif-loop.js', 'src/core/grid.js']) {
    vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), context, { filename: file });
}

const api = vm.runInContext('({ readGifLoopMetadata, normalizeGifLoopingBytes, distributeMasonryRecords })', context);

function makeGif(loopCount = null) {
    const bytes = [
        ...Array.from('GIF89a', (char) => char.charCodeAt(0)),
        1, 0, 1, 0, 0, 0, 0
    ];
    if (loopCount !== null) {
        bytes.push(
            0x21, 0xFF, 0x0B,
            ...Array.from('NETSCAPE2.0', (char) => char.charCodeAt(0)),
            0x03, 0x01, loopCount & 0xFF, (loopCount >> 8) & 0xFF, 0x00
        );
    }
    bytes.push(
        0x2C, 0, 0, 0, 0, 1, 0, 1, 0, 0,
        0x02, 0x02, 0x44, 0x01, 0x00,
        0x3B
    );
    return new Uint8Array(bytes);
}

const infinite = makeGif(0);
assert.equal(api.readGifLoopMetadata(infinite).status, 'infinite');
const untouched = api.normalizeGifLoopingBytes(infinite);
assert.equal(untouched.changed, false, 'already-infinite GIFs should not be rewritten');

const finite = makeGif(1);
const finiteNormalized = api.normalizeGifLoopingBytes(finite);
assert.equal(finiteNormalized.changed, true, 'finite loop count should be normalized');
assert.equal(api.readGifLoopMetadata(finiteNormalized.bytes).status, 'infinite');
assert.equal(finiteNormalized.bytes.length, finite.length, 'patching an existing loop extension should not change file length');

const noLoop = makeGif(null);
const noLoopNormalized = api.normalizeGifLoopingBytes(noLoop);
assert.equal(noLoopNormalized.changed, true, 'GIF without loop metadata should receive an infinite-loop extension');
assert.equal(api.readGifLoopMetadata(noLoopNormalized.bytes).status, 'infinite');
assert.equal(noLoopNormalized.bytes.length, noLoop.length + 19, 'missing loop extension should add the expected 19 bytes');

const legacyGif87a = makeGif(null);
legacyGif87a[4] = 0x37;
const legacyNormalized = api.normalizeGifLoopingBytes(legacyGif87a);
assert.equal(String.fromCharCode(...legacyNormalized.bytes.subarray(0, 6)), 'GIF89a',
    'adding an application loop extension to GIF87a must upgrade the file signature');
assert.equal(api.readGifLoopMetadata(legacyNormalized.bytes).status, 'infinite');

for (const [file, expectedStatus] of [
    ['gif-loop-infinite.gif', 'infinite'],
    ['gif-loop-finite.gif', 'finite'],
    ['gif-no-loop-extension.gif', 'missing']
]) {
    const fixture = new Uint8Array(fs.readFileSync(path.join(root, 'tests/fixtures', file)));
    const fixtureMetadata = api.readGifLoopMetadata(fixture);
    assert.equal(fixtureMetadata.status, expectedStatus, `${file} should be parsed correctly`);
    const fixtureNormalized = api.normalizeGifLoopingBytes(fixture);
    assert.equal(api.readGifLoopMetadata(fixtureNormalized.bytes).status, 'infinite', `${file} should be infinite after normalization`);
}

const filteredDiscoveryOrder = ['media-01', 'media-05', 'media-06', 'media-10', 'media-12'];
const columns = api.distributeMasonryRecords(filteredDiscoveryOrder, 3);
assert.deepEqual(Array.from(columns, (column) => Array.from(column, (entry) => entry.record)), [
    ['media-01', 'media-10'],
    ['media-05', 'media-12'],
    ['media-06']
]);
assert.deepEqual(Array.from(columns, (column) => Array.from(column, (entry) => entry.itemIndex)), [
    [0, 3], [1, 4], [2]
]);
const fourColumnAssignment = api.distributeMasonryRecords(filteredDiscoveryOrder, 4);
assert.deepEqual(Array.from(fourColumnAssignment, (column) => Array.from(column, (entry) => entry.record)), [
    ['media-01', 'media-12'], ['media-05'], ['media-06'], ['media-10']
], 'changing the column count must recompute assignments from the filtered source order');

const template = fs.readFileSync(path.join(root, 'src/core/template.js'), 'utf8');
assert.match(template, /\.gallery-column\s*\{/);
assert.match(template, /--gallery-column-count:\s*3/);
assert.match(template, /--gallery-column-count:\s*4/);
assert.doesNotMatch(template, /^\s*columns\s*:/m, 'masonry must not rely on CSS multi-column layout');
assert.doesNotMatch(template, /display:\s*grid-lanes/, 'masonry must not rely on experimental grid-lanes ordering');

const app = fs.readFileSync(path.join(root, 'src/core/app.js'), 'utf8');
assert.match(app, /distributeMasonryRecords\(records, columnCount\)/);
assert.match(app, /gifLoopNormalizer\.getSource\(record, true\)/, 'Lightroom must use the independent GIF loop normalizer');
assert.match(app, /startGridGifPlayback\(record, tile/);
assert.match(app, /image\.dataset\.viaGallerySource\s*=\s*viewerURL/);
assert.match(app, /const useAnimatedGif = record\.isGif && gifsShouldAnimateInGrid\(\) && \(record\.gifURL \|\| record\.src\)/);

const state = fs.readFileSync(path.join(root, 'src/core/state.js'), 'utf8');
assert.match(state, /playGifsInGrid:\s*false/, 'grid GIF playback must remain off by default');
const grid = fs.readFileSync(path.join(root, 'src/core/grid.js'), 'utf8');
assert.match(grid, /return state\.playGifsInGrid && state\.activeTab === 'grid' && state\.isOpen && !state\.isViewerOpen/,
    'the grid toggle must not govern Lightroom playback');
assert.match(grid, /gifsShouldAnimateInGrid\(\) \? 1 : 0/, 'tile reconciliation must respond to playback-context changes');

const gifLoop = fs.readFileSync(path.join(root, 'src/core/gif-loop.js'), 'utf8');
assert.match(gifLoop, /GIF_LOOP_CACHE_MAX_BYTES/);
assert.match(gifLoop, /entryIsInUse/);

console.log('Passed regression checks for real GIF fixtures (infinite, finite and no-loop), synthetic GIF normalization, row-major filtered masonry assignment, natural-height layout constraints, default-off grid playback, Lightroom/grid playback separation and bounded GIF cache integration.');
