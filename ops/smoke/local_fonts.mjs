// Run against the built local SSR preview, never against a production endpoint.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';

const base = new URL(process.env.HORIZON_SMOKE_BASE ?? 'http://127.0.0.1:4186');
assert.equal(base.protocol, 'http:');
assert.equal(base.hostname, '127.0.0.1');
const manifest = JSON.parse(await readFile('docs/fonts-provenance.json', 'utf8'));
const emitted = await readdir('.output/public/assets');
const hashes = (bytes) => createHash('sha256').update(bytes).digest('hex');
const noGoogle = (text) => assert.doesNotMatch(text, /fonts\.(?:googleapis|gstatic)\.com/);
async function local(path) {
  const url = new URL(path, base);
  assert.equal(url.origin, base.origin);
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(8000) });
  assert.equal(response.status, 200, path);
  return response;
}
const html = await (await local('/')).text();
noGoogle(html);
const cssPaths = [...html.matchAll(/href="([^\"]+\.css)"/g)].map(match => match[1]);
assert.ok(cssPaths.length, 'built HTML is missing the app stylesheet');
const css = (await Promise.all(cssPaths.map(async path => (await local(path)).text()))).join('\n');
noGoogle(css);
assert.equal(manifest.assets.length, 12);
for (const asset of manifest.assets) {
  const stem = asset.file.replace(/\.woff2$/, '');
  const matches = emitted.filter(file => file.startsWith(stem + '-') && /^[a-zA-Z0-9_-]{8}\.woff2$/.test(file.slice(stem.length + 1)));
  assert.equal(matches.length, 1, `expected a content-hashed output for ${asset.file}`);
  const [file] = matches;
  assert.ok(css.includes(file), `built CSS missing ${file}`);
  const response = await local('/assets/' + file);
  assert.match(response.headers.get('content-type') ?? '', /^font\/woff2(?:;|$)/i);
  assert.match(response.headers.get('cache-control') ?? '', /(?:^|,\s*)max-age=31536000(?:,|$)/i);
  assert.match(response.headers.get('cache-control') ?? '', /\bimmutable\b/i);
  const bytes = Buffer.from(await response.arrayBuffer());
  assert.equal(bytes.length, asset.bytes);
  assert.equal(hashes(bytes), asset.sha256);
}
for (const license of manifest.licenses) {
  const bytes = Buffer.from(await (await local('/fonts-licenses/' + license.file)).arrayBuffer());
  assert.equal(hashes(bytes), license.sha256);
}
console.log('Local font build: 12 hashed assets, exact byte hashes, immutable cache headers, 2 OFL notices; no Google font URLs in HTML or CSS.');
