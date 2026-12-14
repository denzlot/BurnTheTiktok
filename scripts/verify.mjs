// Static release checks, independent of the fixture-only Selenium build.
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { sep } from 'node:path';
import { unzipSync } from 'fflate';

const manifest = JSON.parse(await readFile('dist/manifest.json','utf8'));
const v = manifest.version;
assert.equal(manifest.name,'BurnTheTiktok');
assert.equal(manifest.manifest_version,3);
assert.equal(manifest.incognito,'not_allowed');
assert.deepEqual(manifest.host_permissions,['https://www.tiktok.com/*']);
assert.deepEqual(manifest.permissions.sort(),['alarms','scripting','storage','tabHide']);
assert.deepEqual(manifest.browser_specific_settings.gecko.data_collection_permissions,{required:['personalCommunications']});
for (const key of ['optional_permissions','optional_host_permissions','content_scripts','externally_connectable','web_accessible_resources'])
  assert.ok(!(key in manifest),key);
assert.equal(manifest.content_security_policy.extension_pages,
  "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'");
const names = ['manifest.json','LICENSE','flame-small.svg','flame-chat.svg','flame-idle.svg','flame-partial.svg','_locales/en/messages.json','_locales/ru/messages.json',
  'style-'+v+'.css', ...['background','bridge','runner','options','popup'].map(n=>n+'-'+v+'.js'),
  ...['runner','options','popup'].map(n=>n+'-'+v+'.html')].sort();
for (const icons of [manifest.action.default_icon,manifest.icons]) {
  for (const [size,name] of Object.entries(icons)) {
    assert.equal(name,size === '16' ? 'flame-small.svg' : 'flame-chat.svg');
    assert.ok(names.includes(name));
  }
}
const actual = (await readdir('dist',{recursive:true,withFileTypes:true})).filter(f=>!f.isDirectory())
  .map(f=>(f.parentPath+sep+f.name).split(sep).slice(1).join('/')).sort();
assert.deepEqual(actual,names);
const pkg = unzipSync(await readFile('artifacts/burnthetiktok-'+v+'.zip'));
assert.deepEqual(Object.keys(pkg).filter(n=>!n.endsWith('/')).sort(),names);
for (const name of names) {
  const file = await readFile('dist/'+name);
  assert.ok(file.equals(pkg[name]),name);
  const source = file.toString();
  assert.doesNotMatch(source,/127\.0\.0\.1|localhost|testFocus|testRecover|testCommand|testStartup|testNavigate|mock-extension|selenium/i,name);
  if (name.endsWith('.js')) {
    assert.doesNotMatch(source,/wrappedJSObject|__reactFiber|time-separator|inspectHistory|messageMeta|messageText|data-sender-id|XMLHttpRequest|\bfetch\s*\(|WebSocket|sendBeacon|document\.cookie|\.cookies\.|\.webRequest\.|\.storage\.sync|clipboard\.read|postMessage\(|\.innerHTML|\.outerHTML|insertAdjacentHTML|\beval\s*\(|new Function\(/,name);
  }
  if (name.endsWith('.svg')) assert.doesNotMatch(source,/<script|<foreignObject|\bhref=|\bon\w+=|url\((?!#)/i,name);
  if (name.endsWith('.html')) assert.doesNotMatch(source,/\son[a-z]+=|https?:|<script(?! defer src=)/i,name);
}
const src = unzipSync(await readFile('artifacts/burnthetiktok-source.zip'));
for (const [path,bytes] of Object.entries(src)) {
  assert.match(path,/^(?:LICENSE|docs\/popup\.png|[a-zA-Z_-]+\.md|PRIVACY\.en\.md|(?:package(?:-lock)?|tsconfig)\.json|(?:extension|scripts|src|tests)\/[\w.-]+)$/);
  assert.ok((await readFile(path)).equals(bytes),path);
}
console.log('Verified '+names.length+' packaged files and '+Object.keys(src).length+' source files.');
