import { createServer } from 'node:http';
import { once } from 'node:events';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { resolve, sep } from 'node:path';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { zipSync, strToU8, strFromU8 } from 'fflate';
import { download } from 'geckodriver';
import { Builder, By } from 'selenium-webdriver';
import firefox from 'selenium-webdriver/firefox.js';
import { build } from 'vite';

const [editorBuild] = await build({
  configFile:false, publicDir:false, logLevel:'warn', define:{'process.env.NODE_ENV':'"production"', global:'globalThis'},
  build:{write:false,lib:{entry:'tests/editor.jsx',name:'EditorFixture',formats:['iife']}}
});
const editor = editorBuild.output[0].code;
const html = await readFile('tests/mock.html','utf8');
let scenario = 'normal';
let partialLoads = 0;
let messageLoads = 0;
const events = [];
const app = createServer(async (req,res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.url.startsWith('/info?')) {
    console.log(decodeURIComponent(req.url));
    res.end('ok');
  } else if (req.url === '/editor.js') {
    res.setHeader('content-type','text/javascript');
    res.end(scenario === 'draftjs' ? editor : '');
  } else if (req.url === '/event' && req.method === 'POST') {
    let payload = '';
    for await (const chunk of req) payload += chunk;
    events.push(JSON.parse(payload));
    res.end('ok');
  } else if (req.url.startsWith('/delay/')) {
    const delays = {contacts:1500, 0:1100, 1:2300, 2:650};
    setTimeout(() => res.end('done'), delays[req.url.slice(7)]);
  } else if (req.url === '/late-image') {
    const timer = setTimeout(() => res.end(),5000);
    res.on('close',()=>clearTimeout(timer));
  } else if (req.url === '/messages') {
    if (scenario === 'offline') return req.socket.destroy();
    if (scenario === 'slow') await new Promise(resolve => setTimeout(resolve,22000));
    if (scenario === 'normal') await new Promise(resolve => setTimeout(resolve,850));
    res.setHeader('Content-Type','text/html; charset=utf-8');
    ++messageLoads;
    if (scenario === 'reloadLoop' || (['reloadOnce','reloadOther'].includes(scenario) && messageLoads === 1) || scenario === 'redirectLogin') {
      const action = scenario === 'redirectLogin' ? "location.replace('/login')" : 'location.reload()';
      return res.end(`<!doctype html><div data-e2e="dm-new-conversation-list">
        <div data-e2e="dm-new-conversation-item" id="more-action-icon-0:1:9999999:1234500">
          <span data-e2e="dm-new-conversation-nickname"></span>
        </div></div>
        <script>fetch('/delay/2').then(() => ${action})</script>`);
    }
    if (scenario === 'loginOnly' || scenario === 'captchaOnly') {
      const marker = scenario === 'loginOnly' ? 'dataset.e2e="login-modal"' : 'id="captcha_container"';
      return res.end(`<!doctype html><body><script>fetch('/delay/2').then(() => document.body.${marker})</script>`);
    }
    let mode = scenario;
    if (scenario === 'recoverInbox' && partialLoads++ === 0) mode = 'oneRow';
    if (scenario === 'reloadOther') mode = 'other';
    if (scenario === 'reloadSecond' && messageLoads > 1) mode = 'videos';
    res.end(html.replace('SCENARIO', mode));
  } else { res.writeHead(404); res.end(); }
});
app.listen(0,'127.0.0.1');
await once(app, 'listening');
let driver;
const uuid = 'ac128d2d-3424-4a56-aed1-72aa03209e73';
const id = 'autotiktok@local.invalid';
let pages;
const by = q => driver.findElement(By.css(q));
const click = async q => (await by(q)).click();
const wait = (fn, message, ms=22000) => driver.wait(fn, ms, message, 150);
const code = (script, ...args) => driver.executeScript(script, ...args);
const visible = q => code('return Boolean(document.querySelector(arguments[0])?.offsetWidth)',q);
async function harness(request) {
  return driver.executeAsyncScript(`
    const root = document.documentElement;
    root.dataset.command = JSON.stringify(arguments[0]);
    const reply = arguments[1];
    root.addEventListener('done',()=>reply(JSON.parse(root.dataset.answer)),{once:true});
    root.dispatchEvent(new Event('testCommand'));
  `, request);
}
const invoke = message => harness({message});
const toolbar = (count,total) => wait(async()=>{
  const title = await harness({title:true});
  return count==null ? title==='BurnTheTiktok' : new RegExp(count+' (of|из) '+total+'$').test(title);
},'Incorrect toolbar title for '+count+'/'+total);
async function checkType() {
  const fonts=await code("return Array.from(new Set(Array.from(document.querySelectorAll('body *')).filter(n=>n.offsetWidth&&n.textContent.trim()).map(n=>getComputedStyle(n).fontSize)))");
  assert.ok(fonts.length <= 4 && fonts.every(size=>['13px','14px','15px','17px'].includes(size)),fonts.join(' '));
}
async function view() {
  const r = await invoke({kind:'view'});
  if (!r?.view) throw Error('Could not inspect extension ' + JSON.stringify(r));
  return r.view;
}
async function open(page) {
  if (!(await driver.getCurrentUrl()).endsWith('/' + pages[page])) {
    await code('document.documentElement.dataset.page=arguments[0];document.documentElement.dispatchEvent(new Event("testNavigate"))',pages[page]);
    await wait(async ()=>(await driver.getCurrentUrl()).endsWith('/' + pages[page]), 'Navigate to ' + page);
  }
  await wait(() => visible('header'), 'Cannot open ' + page);
  if (page === 'popup') await wait(() => visible('.friend'), 'Popup has not loaded its recipients');
}
const screenshot = async name => {
  const shot = await (await by('body')).takeScreenshot(true);
  await writeFile('.cache/' + name + '.png',Buffer.from(shot,'base64'));
};
const finished = () => wait(async () => !(await view()).busy, 'Job timeout', 75000);
const start = async () => {
  await wait(() => code("return document.querySelector('#send')?.disabled === false"), 'Button disabled');
  await click('#send');
  await finished();
};
try {
  execFileSync(process.execPath,['scripts/build.mjs', String(app.address().port)], {stdio:'inherit'});
  const dir = '.cache/mock-extension/';
  const files = {};
  for (const file of await readdir(dir,{recursive:true}))
    if (/\.[a-z]+$/i.test(file)) files[file.split(sep).join('/')] = await readFile(dir + file);
  const manifest = JSON.parse(strFromU8(files['manifest.json']));
  assert.equal(manifest.incognito,'not_allowed');
  assert.equal(manifest.name,'BurnTheTiktok');
  assert.match(manifest.content_security_policy.extension_pages,/connect-src 'none'/);
  assert.deepEqual(manifest.permissions.sort(),['alarms','scripting','storage','tabHide']);
  const bridge = strFromU8(files['bridge-' + manifest.version + '.js']);
  assert.doesNotMatch(bridge,/wrappedJSObject|__reactFiber|time-separator|inspectHistory|messageMeta|messageText|data-sender-id|cloneNode|XMLHttpRequest|fetch\(/);
  // A hidden Firefox tab does not reliably emit native focus. Simulate the
  // page restoring its draft synchronously on focus, only in this fixture.
  const focus = 'editor?.focus({ preventScroll: true });';
  assert.ok(bridge.includes(focus));
  files['bridge-'+manifest.version+'.js'] = strToU8(bridge.replace(focus,focus +
    'if (editor?.dataset.testFocus) editor.dispatchEvent(new FocusEvent("focus"));'));
  pages = {popup:manifest.action.default_popup, options:manifest.options_ui.page};
  const background = manifest.background.scripts[0];
  // Only the mock XPI contains this driver. WebDriver cannot navigate to moz-extension URLs.
  const listener = 'browser.runtime.onMessage.addListener((request, sender) => {';
  assert.ok(strFromU8(files[background]).includes(listener));
  // Run the same initialization that a newly awakened event page performs.
  files[background] = strToU8(strFromU8(files[background]).replace(listener, listener +
    "if (request?.kind === 'testStartup') return enqueue(async () => {await onOpen();return true});" +
    "if (request?.kind === 'testRecover') return enqueue(async () => {await reconcile(true);return 'recovered'});") +
    '\nbrowser.runtime.onInstalled.addListener(() => browser.tabs.create({url:browser.runtime.getURL(browser.runtime.getManifest().options_ui.page)}));');
  files['harness.js'] = strToU8(`
    const root = document.documentElement;
    root.addEventListener('testNavigate', () => location.assign(root.dataset.page));
    root.addEventListener('testCommand', async () => {
      const request = JSON.parse(root.dataset.command);
      let out;
      try {
        if (request.message) out = await browser.runtime.sendMessage(request.message);
        if (request.state) {
          await browser.storage.local.set({state:request.state});
          await browser.storage.session.remove('outcome');
        }
        if (request.newWindow) out = (await browser.windows.create({type:'normal',url:'about:blank'})).id;
        if (request.closeWindow) await browser.windows.remove(request.closeWindow);
        if (request.session) out = await browser.storage.session.get(null);
        if (request.local) out = await browser.storage.local.get(null);
        if (request.uiLanguage) out = browser.i18n.getUILanguage();
        if (request.title) out = await browser.action.getTitle({});
        if (request.alarm) out = !!(await browser.alarms.get('daily-icon'));
        if (request.badge) out = await browser.action.getBadgeText({});
        if (request.untilIdle) {
          out = await new Promise(resolve=>{
            const done=()=>{browser.storage.onChanged.removeListener(changed);resolve(true)};
            function changed(changes,area) {
              if(area==='session' && changes.job && !changes.job.newValue)done();
            }
            browser.storage.onChanged.addListener(changed);
            browser.storage.session.get('job').then(({job})=>{if(!job)done()});
          });
        }
        if (request.tabs) out = (await browser.tabs.query({hidden:true})).length;
        if (request.report) out = (await browser.storage.session.get('report')).report;
        if (request.stop) {
          const {job} = await browser.storage.session.get('job');
          await browser.tabs.remove(job.runnerId);
        }
        if (request.revoke) out = await browser.permissions.remove({origins:['http://127.0.0.1/*']});
      } catch(e) {out={error:String(e)}}
      root.dataset.answer = JSON.stringify(out ?? null);
      root.dispatchEvent(new Event('done'));
    });`);
  for (const p of Object.values(pages)) files[p]=strToU8(strFromU8(files[p]).replace('</head>','<script defer src="harness.js"></script></head>'));
  const addon = resolve('.cache/test-only.xpi');
  await writeFile(addon,zipSync(files));
  const bin = process.env.GECKODRIVER || await download('0.37.1',resolve('.cache/driver'));
  const opts = new firefox.Options()
    // Firefox 153+ treats extension pages as privileged. Use only a disposable test profile.
    .addArguments('-headless')
    .setPreference('extensions.webextensions.uuids', JSON.stringify({[id]:uuid}))
    .setPreference('extensions.autoDisableScopes',0)
    .setPreference('ui.prefersReducedMotion',0)
    .setPreference('browser.shell.checkDefaultBrowser',false)
    .setPreference('browser.startup.page',0);
  driver = await new Builder().forBrowser('firefox').setFirefoxOptions(opts)
    .setFirefoxService(new firefox.ServiceBuilder(bin).addArguments('--allow-system-access')).build();
  await driver.manage().setTimeouts({script:70000});
  await driver.manage().window().setRect({width:920,height:1220});
  assert.equal(await driver.installAddon(addon,true),id);
  await wait(async ()=>(await driver.getAllWindowHandles()).length >= 2 || (await driver.getCurrentUrl()).endsWith('/'+pages.options), 'No options tab',8000);
  await driver.switchTo().window((await driver.getAllWindowHandles()).at(-1));
  await open('options');
  await wait(()=>code("return document.querySelector('#discover')?.disabled === false"), 'Settings have not loaded');
  if (process.argv.includes('--measure')) {
    scenario='draftjs';
    const {measure} = await import('./measure.mjs');
    await measure({driver,harness,open,click,events});
  } else if (process.argv.includes('--reconnect')) await exerciseReconnect();
  else await exerciseInterface(manifest);
} catch (e) {
  if (driver) console.error(await driver.getCurrentUrl().catch(()=>null),await code('return document.body?.innerText?.slice(0,850)').catch(e=>String(e)));
  throw e;
} finally {
  if (driver) await driver.quit();
  app.close();
}

async function exerciseReconnect() {
  const log = async () => (await harness({report:true})).lines.join('\n');
  async function discover(mode) {
    scenario = mode;
    messageLoads = 0;
    assert.ok((await invoke({kind:'discover'})).ok);
    await finished();
    return view();
  }
  const {inbox} = await discover('reloadOnce');
  assert.equal(inbox?.chats.length,6,await log());
  assert.equal(messageLoads,2);
  assert.match(await log(),/T03[^]*T04[^]*T05[^]*T06/);
  assert.doesNotMatch(await log(),/T08|A15/);
  assert.equal((await log()).match(/T04/g)?.length,1,await log());
  assert.equal((await log()).match(/T01/g)?.length,1);
  assert.equal(await harness({tabs:true}),0);
  console.log('PASS one connection after early document reload\n' + await log());
  const sample = {owner:inbox.owner,build:(await view()).state.build,friends:inbox.chats.slice(0,1)};
  const recipient = sample.friends[0].id;
  await harness({state:sample});
  await open('popup');
  messageLoads = 0;
  await start();
  assert.equal((await view()).state.entries[recipient]?.status,'sent',await log());
  assert.match(await log(),/T05[^]*S01/);
  assert.doesNotMatch(await log(),/T08|A15/);
  assert.equal((await log()).match(/T05/g)?.length,1,await log());
  assert.deepEqual(events.map(e=>e.n),[0]);
  assert.equal(messageLoads,2);
  console.log('PASS reconnect before sending, one click');
  await open('options');
  events.length = 0;
  await harness({state:{...sample,friends:inbox.chats.slice(0,2)}});
  scenario = 'reloadSecond';
  messageLoads = 0;
  await open('popup');
  await start();
  assert.match(await log(),/R03[^]*C01[^]*T08[^]*R03/);
  assert.deepEqual(events.map(e=>e.n),[0,1]);
  await open('options');
  events.length = 0;
  scenario = 'reloadOther';
  messageLoads = 0;
  await harness({state:sample});
  await open('popup');
  await start();
  assert.match((await view()).state.notice,/Сменился аккаунт/,await log());
  assert.equal(events.length,0);
  assert.equal((await harness({local:true})).state.today,undefined);
  console.log('PASS reconnect for next recipient without replay, changed account rejected');
  await open('options');
  await harness({state:{...sample,auto:[recipient]}});
  scenario = 'reloadOnClick';
  await invoke({kind:'testStartup'});
  await finished();
  assert.equal((await view()).state.entries[recipient]?.status,'unknown',await log());
  assert.match(await log(),/S04[^]*S06/);
  assert.doesNotMatch(await log(),/T08/);
  assert.deepEqual((await harness({local:true})).state.today.ids,[recipient]);
  await invoke({kind:'testStartup'});
  assert.equal((await view()).busy,undefined);
  assert.deepEqual(events.map(e=>e.n),[0]);
  console.log('PASS no replay after disconnect at commit or on next Auto');
  events.length = 0;
  await harness({state:sample});
  assert.match((await discover('redirectLogin')).state.notice,/T10/,await log());
  assert.equal(messageLoads,1);
  for (const [mode,expected] of [['loginOnly',/вход/i],['captchaOnly',/проверк/i]]) {
    assert.match((await discover(mode)).state.notice,expected,await log());
    assert.equal(messageLoads,1);
    assert.doesNotMatch(await log(),/A15|T08|T11/);
  }
  assert.match((await discover('reloadLoop')).state.notice,/T09/,await log());
  assert.doesNotMatch(await log(),/T04|T05|T08|A15/);
  assert.equal((await log()).match(/T11/g)?.length,2,await log());
  assert.equal(await harness({tabs:true}),0);
  assert.equal(events.length,0);
  console.log('PASS login redirect and bounded reload loop');
}

async function exerciseInterface(manifest) {
  const initialLanguage = /^ru(-|$)/i.test(await harness({uiLanguage:true}))?'ru':'en';
  assert.equal(await code("return document.documentElement.lang"),initialLanguage);
  assert.equal(await code("return document.querySelector('#language').value"),initialLanguage);
  assert.deepEqual(await code("return Array.from(document.querySelector('#language').options,o=>o.value)"),['ru','en']);
  assert.equal((await invoke({kind:'language',value:'auto'})).ok,false);
  // Paint exactly the packaged SVG resources using Firefox at toolbar and add-on sizes.
  const iconFiles = {...manifest.icons,...manifest.action.default_icon};
  const sizes = [16,32,48,96,128];
  const iconPreview = await code(`
    return (async () => {
      const [files,sizes] = arguments;
      const logo = document.querySelector('.brand img');
      await logo.decode();
      if (logo.getAttribute('src') !== files[48]) throw new Error('Wrong settings icon');
      const surface = document.createElement('canvas');
      surface.width = sizes.reduce((n,size)=>n+size+32,0);
      surface.height = 320;
      const ctx = surface.getContext('2d');
      const images = {};
      let x = 16;
      for (const size of sizes) {
        const image = new Image(size,size);
        image.src = files[size];
        await image.decode();
        const icon = document.createElement('canvas');
        icon.width = icon.height = size;
        const c = icon.getContext('2d');
        c.drawImage(image,0,0,size,size);
        if (image.naturalWidth !== image.naturalHeight ||
            c.getImageData(size*0.22,size*0.66,1,1).data[3] < 100 ||
            c.getImageData(size/2,size*0.68,1,1).data[3] > 30 ||
            c.getImageData(size/2,size*0.41,1,1).data[3] < 210)
          throw new Error('Unreadable flame at '+size);
        images[size] = icon.toDataURL();
        for (const [y,color] of [[0,'#fafafa'],[160,'#19191e']]) {
          ctx.fillStyle = color;
          ctx.fillRect(x-16,y,size+32,160);
          ctx.drawImage(icon,x,y+80-size/2);
        }
        x += size+32;
      }
      return {images, preview:surface.toDataURL()};
    })();`,iconFiles,sizes);
  for (const [name,png] of Object.entries({...iconPreview.images,preview:iconPreview.preview}))
    await writeFile('.cache/icon-'+name+'.png', Buffer.from(png.split(',')[1],'base64'));
  console.log('PASS Firefox renders transparent icons at '+sizes.join(', ')+' px');
  await click('#discover');
  await wait(async () => (await visible('.contact')) || await code("return !document.querySelector('#discover').disabled"),'No chats');
  assert.equal((await driver.findElements(By.css('.contact'))).length, 6, await code('return document.body.innerText'));
  const boxes = await driver.findElements(By.css('.contact input[type=checkbox]'));
  for (const c of boxes.slice(0,5)) await c.click();
  assert.equal(await boxes[5].isEnabled(),false);
  assert.equal((await driver.findElements(By.css('.contact input[type=text]'))).length,0);
  await code('window.scrollTo(0,0)');
  await checkType();
  await screenshot('options');
  await click('#save');
  await wait(()=>visible('#success'),'Friends not saved');
  const saved = (await harness({local:true})).state;
  assert.deepEqual(Object.keys(saved).sort(),['build','friends','language','owner']);
  assert.equal(saved.language,initialLanguage);
  assert.equal(saved.friends.length,5);
  const old = {...saved,build:'0.3.0',friends:saved.friends.slice(0,3).map(f=>({...f,text:'Приватный шаблон'}))};
  await harness({state:old});
  assert.equal(await invoke({kind:'testRecover'}),'recovered');
  assert.doesNotMatch(JSON.stringify(await harness({local:true})),/шаблон|notice|entries|report|text/);
  assert.equal((await invoke({kind:'fire',ids:[saved.friends[0].id],owner:saved.owner})).ok,false);
  await open('popup');
  await wait(()=>visible('.friend'),'No contacts after upgrade');
  assert.equal(await code("return document.querySelectorAll('#dry, #diagnostics, .manual, .message').length"),0);
  await toolbar(0,3);
  assert.equal(await harness({alarm:true}),false);
  await checkType();
  await wait(()=>code("const img=document.querySelector('#logo'); return img.complete && img.naturalWidth>0 && img.getAttribute('src')==='flame-idle.svg'"),'Idle icon missing');
  const counters=()=>code("return Array.from(document.querySelectorAll('.friend .days'),el=>el.textContent)");
  assert.deepEqual(await counters(),['0','0','0']);
  assert.equal(await code("return document.querySelectorAll('.friend .flame:not(.sent)').length"),3);
  await code(`
    document.documentElement.dataset.ignitions='0';
    document.addEventListener('animationstart',e=>{
      if(e.animationName==='kindle') document.documentElement.dataset.ignitions=String(+document.documentElement.dataset.ignitions+1);
    });
  `);
  assert.equal(await visible('#hint'),false);
  assert.equal(await code("return document.querySelector('#hint').textContent"),'');
  assert.equal(await code("return document.body.offsetWidth < 364 && document.body.offsetHeight < 400 && document.body.scrollWidth <= document.body.offsetWidth"),true);
  assert.equal(await code("return getComputedStyle(document.querySelector('.friend input'),'::after').clipPath.startsWith('path(')"),true);
  await screenshot('popup');
  assert.equal(await code("return document.querySelector('#message').value"),'🔥');
  assert.equal(await code("return document.querySelector('#auto').getAttribute('aria-pressed')"),'false');
  scenario='videos';
  const started = Date.now();
  await click('#send');
  await wait(()=>visible('.friend:first-child .flame.pending'),'No pending flame');
  assert.equal(await code("return document.querySelectorAll('.pending').length"),1);
  assert.equal(await code("return getComputedStyle(document.querySelector('.pending .blaze')).animationName"),'flicker');
  assert.equal(await code("return document.querySelector('.pending').classList.contains('sent')"),false);
  assert.equal(await code("return getComputedStyle(document.getElementById('rows')).overflowX"),'clip');
  await screenshot('pending');
  await toolbar(1,3);
  await wait(()=>code("return document.querySelector('#logo').getAttribute('src')==='flame-partial.svg'"),'Partial icon missing');
  assert.equal(await harness({alarm:true}),true);
  await finished();
  await toolbar(3,3);
  assert.equal(await code("return document.querySelector('#logo').getAttribute('src')"),iconFiles[48]);
  assert.deepEqual(events.map(x=>x.n),[0,1,2],JSON.stringify(await harness({report:true})));
  assert.ok(events.every(e=>e.text==='🔥'));
  const sent = (await view()).state;
  assert.deepEqual(sent.friends.map(f=>sent.entries[f.id]?.status),['sent','sent','sent']);
  console.log('PASS three fires after migration (' + (Date.now()-started) + ' ms)');
  await wait(()=>visible('.sent'),'Missing confirmation');
  await driver.sleep(880);
  assert.equal(await code("return document.documentElement.dataset.ignitions"),'3');
  assert.equal(await code("return document.querySelectorAll('.flame.sent').length"),3);
  assert.deepEqual(await counters(),['1','1','1']);
  await screenshot('sent');
  await click('.friend:nth-child(2) input');
  await start();
  assert.deepEqual(events.map(x=>x.n),[0,1,2,0,2]);
  assert.deepEqual(await counters(),['1','1','1']);
  await wait(()=>code("return document.documentElement.dataset.ignitions==='5'"),'Expected exactly two new ignitions');
  assert.equal(await harness({tabs:true}),0);
  assert.equal((await invoke({kind:'run', friends:saved.friends,dry:false})).ok,false);
  events.length = 0;
  await open('options');
  scenario='delayed';
  await wait(()=>code("return document.querySelector('#discover')?.disabled === false"), 'Settings unavailable');
  await click('#discover');
  await wait(async ()=>(await driver.findElements(By.css('.contact'))).length===6, 'Did not wait for full list');
  await click('#save');
  await wait(()=>visible('#success'),'Cannot save refreshed contacts');
  await open('popup');
  await start();
  const delayed = (await view()).state;
  assert.deepEqual(events.map(e=>e.n),[0,1,2],JSON.stringify(await harness({report:true})));
  assert.deepEqual(delayed.friends.map(f=>delayed.entries[f.id]?.status),['sent','sent','sent']);
  const delays = (await harness({report:true})).lines.join(' ');
  assert.match(delays,/S05.*был значок/);
  assert.doesNotMatch(delays,/R05|A15/);
  console.log('PASS refresh, one contact first, 3 delayed sends with temporary warnings');
  events.length = 0;
  scenario='stickyIcon';
  await start();
  const marked = (await harness({report:true})).lines;
  assert.deepEqual(events.map(e=>e.n),[0,1,2],JSON.stringify(marked));
  assert.ok(events.every(e=>e.hidden && e.text==='🔥'));
  assert.equal(marked.filter(line=>/S05.*поле очищено · outgoing-marked/.test(line)).length,3);
  assert.equal(marked.filter(line=>line.includes('R03')).length,3);
  assert.doesNotMatch(marked.join(' '),/R05|Возможен дубль/);
  await wait(()=>code("return document.querySelectorAll('.friend .sent').length === 3 && !document.querySelector('#send').disabled"),'Missing sent tags');
  assert.equal(await visible('#notice'),false);
  console.log('PASS 3 delayed sends with persistent dm-warning, no duplicate warning or retry');
  events.length = 0;
  await open('options');
  await harness({state:{...saved,friends:saved.friends.slice(0,1)}});
  await open('popup');
  scenario='recoverInbox';
  await start();
  assert.equal(partialLoads,2);
  assert.equal(events.length,1);
  assert.match((await harness({report:true})).lines.join(' '),/A15/);
  assert.equal(await harness({tabs:true}),0);
  console.log('PASS one read-only recovery before first click, no repeated sends');
  events.length = 0;
  for(const [mode,expected] of [['repaint','sent'],['fieldOnly','accepted'],['rejected','error'],['unreadable','sent'],['slowMedia','sent'],['draftjs','sent']]) {
    scenario=mode;
    await harness({state:{...saved,friends:saved.friends.slice(0,1)}});
    await toolbar(0,1);
    await start();
    const result = (await view()).state;
    assert.equal(result.entries[saved.friends[0].id]?.status,expected,JSON.stringify(await harness({report:true})));
    assert.deepEqual(events.map(e=>e.text),['🔥']);
    await toolbar(expected==='sent'?1:0,1);
    await wait(async()=>await visible('.flame.sent')===(expected==='sent'),'Unexpected flame state for '+mode);
    if(mode==='slowMedia') assert.equal(events[0].loaded,false);
    events.length=0;
    console.log('PASS '+mode+' => '+expected);
  }
  await open('options');
  await harness({state:saved});
  await open('popup');
  scenario='normal';
  await click('#send');
  const mid = await view();
  assert.ok(mid.busy);
  assert.equal(await invoke({kind:'testRecover'}),'recovered');
  assert.equal((await view()).busy.runnerId,mid.busy.runnerId);
  assert.equal((await invoke({kind:'fire',ids:mid.state.friends.map(f=>f.id),owner:saved.owner})).ok,false);
  await open('options');
  await finished();
  assert.deepEqual(events.map(x=>x.n),[0,1,2,3,4], JSON.stringify((await view()).state));
  assert.ok(events.every(e=>e.hidden && e.text==='🔥'));
  const report = (await harness({report:true})).lines.join(' ');
  assert.match(report,/S01.*S04.*R03/);
  assert.doesNotMatch(report,/Даша|Михаил|Привет|🔥|123450|999999|Входящее/);
  assert.doesNotMatch(JSON.stringify(await harness({local:true})),/notice|entries|report|text/);
  await click('#diagnostics summary');
  const reportText = () => code("return document.getElementById('report').value");
  await wait(async ()=>(await reportText()).includes('R03'),'Report missing in settings');
  await screenshot('diagnostics');
  assert.equal(await harness({tabs:true}),0);
  events.length = 0;
  console.log('PASS active lock, reordered chats, popup closure, private session log, cleanup');
  const original = (await view()).state;
  const sample = {owner:original.owner,build:original.build,friends:original.friends.slice(0,1)};
  await open('options');
  const useLanguage = async (value,lang) => {
    await wait(()=>code("return !document.querySelector('#language').disabled"),'Language not enabled');
    await code("const select=document.querySelector('#language');select.value=arguments[0];select.dispatchEvent(new Event('change'))",value);
    await wait(()=>code("return document.documentElement.lang === arguments[0] && !document.querySelector('#language').disabled",lang),'Language update failed');
  };
  await useLanguage('en','en');
  assert.equal((await harness({local:true})).state.language,'en');
  await invoke({kind:'testRecover'});
  assert.equal((await harness({local:true})).state.language,'en');
  assert.equal(await code("return document.querySelector('#discover').textContent"),'Load chats');
  await harness({state:{...saved,language:'en',friends:saved.friends.slice(0,3)}});
  await open('popup');
  assert.equal(await code("return document.querySelector('#label').textContent"),'Ignite');
  await click('.friend:nth-child(3) input');
  const setText = text => code("const m=document.querySelector('#message');m.value=arguments[0]; m.dispatchEvent(new Event('input'))",text);
  const input = '<b>hello</b>   Привет! 🌊';
  await setText('  ');
  assert.equal(await code("return document.querySelector('#message').value"),'🔥');
  assert.equal(await code("return document.querySelector('#send').disabled"),false);
  assert.equal(await code("return document.querySelector('#auto').disabled"),false);
  await setText('Первый вариант');
  await setText(input);
  await open('options');
  await wait(async()=>(await harness({local:true})).state.message===input,'Text lost when closing popup');
  assert.equal((await view()).state.message,undefined);
  assert.equal((await invoke({kind:'message',owner:saved.owner,text:'rejected'})).ok,false);
  await open('popup');
  assert.equal(await code("return document.querySelector('#message').value"),input);
  await click('.friend:nth-child(3) input');
  await click('#auto');
  await wait(()=>code("return document.querySelector('#auto').getAttribute('aria-pressed') === 'true' && !document.querySelector('#send').disabled"),'Auto not enabled');
  assert.equal(events.length,0);
  assert.deepEqual((await harness({local:true})).state.auto,saved.friends.slice(0,2).map(c=>c.id));
  await click('#message');
  await setText('');
  assert.equal(await visible('#hint'),false);
  assert.equal(await code("return document.querySelector('#message').value"),'');
  await click('.brand');
  assert.equal(await code("return document.querySelector('#message').value"),'🔥');
  await wait(async()=>(await harness({local:true})).state.message===undefined,'Empty field did not restore default');
  assert.equal(await visible('#hint'),false);
  assert.deepEqual((await harness({local:true})).state.auto,saved.friends.slice(0,2).map(c=>c.id));
  assert.equal(events.length,0);
  await setText(input);
  await wait(async()=>(await harness({local:true})).state.message===input,'Updated Auto message lost');
  await driver.sleep(180);
  assert.equal(await visible('#hint'),false);
  await screenshot('popup-en');
  assert.equal((await invoke({kind:'message',owner:'other',text:'rejected'})).ok,false);
  assert.equal((await invoke({kind:'message',owner:saved.owner,text:'x'.repeat(1001)})).ok,false);
  await click('.friend:nth-child(2) input');
  scenario='draftjs';
  await start();
  assert.deepEqual(events.map(e=>e.text),[input],JSON.stringify(await harness({report:true})));
  assert.equal((await harness({local:true})).state.message,input);
  assert.equal(JSON.stringify(await harness({session:true})).includes(input),false);
  assert.equal((await harness({local:true})).state.streaks[saved.friends[0].id].days,1);
  assert.equal(await code("return document.querySelector('#message').value"),input);
  await start();
  assert.deepEqual(events.map(e=>e.text),[input,input]);
  assert.deepEqual((await harness({local:true})).state.today.ids,[saved.friends[0].id]);
  const revised = 'Доброе утро! ☀️';
  await setText(revised);
  await wait(async()=>(await harness({local:true})).state.message===revised,'Auto did not see the edit');
  scenario='videos';
  const windowId = await harness({newWindow:true});
  await wait(async()=>!!(await view()).busy || events.length>=3, 'Auto did not start in new window');
  await invoke({kind:'testStartup'});
  await finished();
  assert.deepEqual(events.map(e=>e.n),[0,0,1],JSON.stringify(await harness({report:true})));
  assert.equal(events[2].text,revised);
  assert.equal(JSON.stringify(await harness({session:true})).includes(revised),false);
  await harness({closeWindow:windowId});
  assert.equal(await invoke({kind:'testRecover'}),'recovered');
  assert.equal(await invoke({kind:'testStartup'}),true);
  assert.equal((await view()).busy,undefined);
  assert.equal(events.length,3);
  assert.equal((await invoke({kind:'daily',owner:saved.owner,ids:[saved.friends[0].id]})).ok,false);
  await start();
  assert.deepEqual(events.map(e=>e.n),[0,0,1,0]);
  await open('options');
  await useLanguage('ru','ru');
  await open('popup');
  assert.equal(await code("return document.querySelector('#message').value"),revised);
  assert.equal(events[3].text,revised);
  assert.equal(await code("return document.querySelectorAll('.flame.sent:not(.ignite)').length"),2);
  await driver.sleep(180);
  await toolbar(2,3);
  assert.deepEqual(await counters(),['1','1','0']);
  assert.match(await harness({title:true}),/2 из 3/);
  assert.equal(await visible('#hint'),false);
  assert.equal(await code("return document.querySelector('#language')===null && document.documentElement.lang==='ru'"),true);
  await screenshot('popup-ru');
  await click('#auto');
  await wait(async()=>!(await harness({local:true})).state.auto,'Auto still enabled');
  assert.equal(await invoke({kind:'testStartup'}),true);
  assert.equal(events.length,4);
  console.log('PASS language switch, private custom text via Draft.js, opt-in, real window, daily lock, manual repeat, opt-out');
  events.length = 0;
  scenario='slow';
  await open('options');
  assert.equal((await invoke({kind:'reset'})).ok,true);
  await toolbar(null);
  assert.equal(await harness({alarm:true}),false);
  assert.equal((await harness({local:true})).state.message,undefined);
  assert.equal((await harness({local:true})).state.streaks,undefined);
  await harness({state:sample});
  await open('popup');
  await click('#send');
  await wait(async () => (await view()).busy?.title.includes('T03'),'Slow page did not start');
  // No popup, options page or repeated view requests for the entire slow load.
  await driver.get('about:blank');
  await driver.sleep(36000);
  await driver.navigate().back();
  await open('popup');
  await finished();
  const slow = (await view()).state;
  assert.equal(slow.entries[sample.friends[0].id]?.status,'sent',JSON.stringify(await harness({report:true})));
  assert.equal(events.length,1);
  events.length=0;
  assert.equal(await harness({tabs:true}),0);
  console.log('PASS slow >30s operation with closed UI and no polling');
  for (const [mode, pattern] of [
    ['other',/аккаунт/], ['login',/Войди|вход/], ['captcha',/провер/], ['draft',/черновик/], ['focusDraft',/черновик/],
    ['changed',/Сменился/], ['twins',/однозначно/], ['missing',/не найден/], ['wrongPane',/D2/],
    ['oneRow',/A13/], ['offline',/сеть|соединение|вход|Войди|страниц/], ['lost',/Нет подтверждения/]
  ]) {
    scenario=mode;
    await open('options');
    await harness({state:sample});
    await open('popup');
    await start();
    const result = (await view()).state;
    assert.match(result.notice || result.entries[sample.friends[0].id]?.detail || '',pattern, mode + ' ' + JSON.stringify(result));
    assert.equal(events.length,mode==='lost'?1:0);
    assert.equal(await harness({tabs:true}),0);
    console.log('PASS ' + mode);
  }
  await open('popup');
  await wait(()=>visible('.unknown'),'Missing unknown-status warning');
  assert.equal(await code("return document.querySelector('#send').disabled"),false);

  assert.equal(events.length,1);
  assert.equal(await harness({tabs:true}),0);
  scenario='existing';
  await start();
  assert.equal(events.length,2);
  assert.equal((await view()).state.entries[sample.friends[0].id].status,'sent');
  console.log('PASS uncertain result, no automatic retry, explicit new click still works');
  scenario='lost';
  await open('options');
  await harness({state:sample});
  await open('popup');
  await click('#send');
  await wait(async () => (await view()).busy?.title.includes('S04'), 'Waiting for simulated unacknowledged click');
  await harness({stop:true});
  await finished();
  const crash = (await view()).state;
  assert.match(crash.notice,/F31/);
  assert.equal(crash.entries[sample.friends[0].id].status,'unknown');
  assert.equal(await code("return document.querySelector('#send').disabled"),false);
  assert.equal(await harness({tabs:true}),0);
  assert.equal(events.length,3);
  assert.deepEqual((await harness({local:true})).state.today.ids,[sample.friends[0].id]);
  await click('#auto');
  await wait(async()=>!!(await harness({local:true})).state.auto,'Could not enable Auto');
  await invoke({kind:'testStartup'});
  assert.equal((await view()).busy,undefined);
  assert.equal(events.length,3);
  await toolbar(0,1);
  console.log('PASS runner stopped after click, no replay, durable diagnostic and cleanup');
  await open('options');
  const ids = [sample.friends[0].id];
  const yesterday=new Date(); yesterday.setDate(yesterday.getDate()-1);
  const localDay = [yesterday.getFullYear(),String(yesterday.getMonth()+1).padStart(2,'0'),String(yesterday.getDate()).padStart(2,'0')].join('-');
  await harness({state:{...sample,auto:ids,message:'',today:{date:localDay,ids},streaks:{[ids[0]]:{date:localDay,days:4}}}});
  scenario='videos';
  await invoke({kind:'testStartup'});
  await finished();
  assert.equal(events.length,4,JSON.stringify(await harness({report:true})));
  await invoke({kind:'testStartup'});
  assert.equal((await view()).busy,undefined);
  assert.equal(events.length,4);
  assert.equal(events[3].text,'🔥');
  assert.equal((await harness({local:true})).state.streaks[ids[0]].days,5);
  console.log('PASS next-day Auto, blank fallback, streak increases exactly once');
  events.length = 0;
  await exerciseReconnect();
  await harness({state:{...sample,auto:ids}});
  assert.equal(await harness({revoke:true}), true);
  await invoke({kind:'testStartup'});
  assert.match((await view()).state.notice,/F01/);
  assert.equal(await harness({tabs:true}),0);
  await open('popup');
  await start();
  assert.match((await view()).state.notice,/F01/);
  await open('options');
  await click('#diagnostics summary');
  await wait(async () => /Доступ к TikTok · нет|TikTok access · missing/.test(await reportText()),'Missing host permission not reported');
  assert.equal(await harness({tabs:true}),0);
  assert.equal(events.length,0);
  console.log('PASS revoked site permission detected before opening any tab');
}
