// Run after build-test.mjs, with terser 5.44.1 installed.
import { readFileSync, writeFileSync } from 'node:fs';
import { minify } from 'terser';
const path = new URL('../ro-idle-helper.test.user.js', import.meta.url);
const input = readFileSync(path, 'utf8');
const end = input.indexOf('// ==/UserScript==') + '// ==/UserScript=='.length;
const result = await minify(input.slice(end), { compress: {passes: 2}, mangle: true });
writeFileSync(path, input.slice(0, end) + '\n' + result.code + '\n');
