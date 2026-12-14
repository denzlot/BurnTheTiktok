import { build } from 'vite';
import { mkdir, readFile, writeFile, copyFile } from 'node:fs/promises';

const port = process.argv[2];
if (port && !/^\d{1,5}$/.test(port)) throw new Error('Invalid test port');
const outDir = port ? '.cache/mock-extension' : 'dist';
const origin = port ? 'http://127.0.0.1:' + port : 'https://www.tiktok.com';
const manifest = JSON.parse(await readFile('extension/manifest.json', 'utf8'));
const {version} = manifest;
if (JSON.parse(await readFile('package.json', 'utf8')).version !== version) throw new Error('Version mismatch');
// A reloaded temporary add-on keeps its Firefox origin. Give each release its own URLs.
const asset = name => name.replace(/\.(js|html|css)$/, '-' + version + '.$1');
await mkdir(outDir, { recursive: true });
for (const name of ['background', 'runner', 'bridge', 'popup', 'options']) {
  await build({
    configFile: false, publicDir: false, logLevel: 'warn',
    define: { __ORIGIN__: JSON.stringify(origin), __BUILD__: JSON.stringify(version) },
    build: {
      target: 'firefox140', minify: false, outDir, emptyOutDir: name === 'background',
      lib: { entry: 'src/' + name + '.ts', name: 'BurnTheTiktok', formats: ['iife'], fileName: () => asset(name + '.js') }
    }
  });
}
await copyFile('LICENSE', outDir + '/LICENSE');
manifest.background.scripts = manifest.background.scripts.map(asset);
for (const name of [manifest.action.default_popup, manifest.options_ui.page, 'runner.html']) {
  const html = await readFile('extension/' + name, 'utf8');
  await writeFile(outDir + '/' + asset(name), html.replace(/\b(?:popup\.js|options\.js|runner\.js|style\.css)\b/g,asset));
}
manifest.action.default_popup = asset(manifest.action.default_popup);
manifest.options_ui.page = asset(manifest.options_ui.page);
if (port) manifest.host_permissions = ['http://127.0.0.1/*'];
for (const name of new Set(['style.css','flame-idle.svg','flame-partial.svg',...Object.values(manifest.icons),...Object.values(manifest.action.default_icon)])) await copyFile('extension/' + name, outDir + '/' + asset(name));
for (const [locale, message] of Object.entries({
  ru:'Отправляй сообщения друзьям в TikTok без ленты. Вручную или раз в день при открытии Firefox.',
  en:'Message TikTok friends without opening the feed. Send manually or once a day when Firefox opens.'
})) {
  const folder = outDir + '/_locales/' + locale;
  await mkdir(folder, {recursive:true});
  await writeFile(folder + '/messages.json', JSON.stringify({description:{message}}));
}
await writeFile(outDir + '/manifest.json', JSON.stringify(manifest,null,2));
console.log('Built ' + outDir);
