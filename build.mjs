import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8'));
const version = pkg.version || '1.2.2';

const userscriptHeader = `// ==UserScript==
// @name         Via Gallery
// @namespace    https://viayoo.com/userscripts/via-gallery
// @version      ${version}
// @description  Turn the current webpage's images, GIFs, animated WebPs and videos into a clean, touch- and desktop-accessible media gallery.
// @author       OpenAI
// @match        *://*/*
// @run-at       document-end
// @grant        GM_download
// @grant        GM_registerMenuCommand
// @grant        GM_xmlhttpRequest
// @connect      *
// ==/UserScript==`;

const moduleOrder = [
    'src/core/constants.js',
    'src/core/state.js',
    'src/core/webp-prober.js',
    'src/core/discovery.js',
    'src/core/grid.js',
    'src/core/viewer.js',
    'src/core/template.js',
    'src/core/app.js',
    'src/adapters/userscript.js',
    'src/entries/userscript.entry.js'
];

const body = moduleOrder
    .map((relPath) => {
        const content = fs.readFileSync(path.join(__dirname, relPath), 'utf8').trim();
        return `    // --- ${relPath} ---
${indentBlock(content, 4)}`;
    })
    .join('\n\n');

const output = `${userscriptHeader}

(function () {
    'use strict';

${body}
})();
`;

const distDir = path.join(__dirname, 'dist');
fs.mkdirSync(distDir, { recursive: true });
const outFile = path.join(distDir, 'via-gallery.user.js');
fs.writeFileSync(outFile, output, 'utf8');
console.log(`Built ${path.relative(__dirname, outFile)} (v${version})`);

function indentBlock(text, spaces) {
    const pad = ' '.repeat(spaces);
    return text
        .split(/\r?\n/)
        .map((line) => (line.length > 0 ? pad + line : ''))
        .join('\n');
}
