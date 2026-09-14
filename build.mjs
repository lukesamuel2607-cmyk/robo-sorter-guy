import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { rollup } from '@rollup/wasm-node';

const require = createRequire(import.meta.url);
const three = dirname(require.resolve('three'));
const cannon = dirname(require.resolve('cannon-es'));
const sources = {
  'three': resolve(three, 'three.module.js'),
  'three/addons/controls/OrbitControls.js': resolve(three, '../examples/jsm/controls/OrbitControls.js'),
  'cannon-es': resolve(cannon, 'cannon-es.js'),
};

const bundle = await rollup({
  input: fileURLToPath(new URL('app.mjs', import.meta.url)),
  plugins: [{ name: 'local-dependencies', resolveId: id => sources[id] || null }],
});
const { output: [{ code }] } = await bundle.generate({ format: 'iife' });
await bundle.close();
const license = await Promise.all([
  readFile(resolve(three, '../LICENSE'), 'utf8'),
  readFile(resolve(cannon, '../LICENSE'), 'utf8'),
]);
const page = await readFile(new URL('interface.html', import.meta.url), 'utf8');
const script = ['<script>', `/*! Third-party notices\n${license.join('\n\n').replaceAll('*/', '* /')} */`, code.replaceAll('</script', '<\\/script'), '</script>'].join('\n');
await mkdir(new URL('dist/', import.meta.url), { recursive: true });
await writeFile(new URL('dist/sort-cell.html', import.meta.url), page.replace('<!-- BUNDLE -->', () => script));
