import { localDate, markSent, messageFor, reserve, validText, validateFriends, type Command, type Job, type Result, type State, type Task } from './model';
import { active, closeOwnedTab, fault, manifest, messagesUrl, persist, saveSettings, Problem, record, state, type Report } from './runtime';
import { origin } from './access';
import { sel } from './dom';

const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const missingLogin = 'T10 · Не открылась страница сообщений. Проверь вход в обычном окне Firefox.';
let job: Job;
let report: Report;
let prefix = '';
async function progress(text: string) {
  job.title = prefix + text;
  job.updated = Date.now();
  await record(report, job.title, false, job);
}
browser.runtime.onMessage.addListener((message: {kind?:string; code?:string; ms:number}, sender) => {
  if (sender.id !== browser.runtime.id || !job?.tabId || sender.tab?.id !== job.tabId ||
      sender.frameId !== 0) return undefined;
  if (message?.kind === 'delay' && Number.isInteger(message.ms) && message.ms > 0 && message.ms <= 2000)
    return pause(message.ms).then(() => true);
  if (message?.kind === 'stage' && message.code === 'clicked')
    return progress('S04 · Кнопка нажата').then(() => true);
  return undefined;
});

async function checkTab(id: number) {
  const tab = await browser.tabs.get(id);
  if (tab.discarded) throw new Problem('F11 · Firefox выгрузил вкладку TikTok.');
  if (tab.windowId !== job.windowId || tab.incognito || tab.active || !tab.hidden) throw new Problem('Служебная вкладка открыта. Операция остановлена.');
  if (!tab.url || !tab.url.startsWith(__ORIGIN__ + '/')) throw new Problem(missingLogin);
  const url = new URL(tab.url);
  if (!/^\/messages\/?$/.test(url.pathname)) {
    if (url.pathname.includes('captcha')) throw new Problem('Нужна проверка TikTok. Открой настройки.');
    throw new Problem(missingLogin);
  }
  return tab;
}

// Start on the committed messages URL. Images and video previews need not
// finish loading before the extension can watch for the editor.
function navigate(id: number) {
  return new Promise<void>((resolve, reject) => {
    let navigating = false;
    const timer = setTimeout(() => finish(new Problem('TikTok не загрузился. Проверь соединение и вход.')), 30000);
    function finish(error?: unknown) {
      clearTimeout(timer);
      browser.tabs.onUpdated.removeListener(updated);
      browser.tabs.onRemoved.removeListener(removed);
      if (error) reject(error); else resolve();
    }
    function removed(tabId: number) {
      if (id === tabId) finish(new Problem('F21 · Служебная вкладка закрыта.'));
    }
    function updated(tabId: number, change: {url?:string;status?:string}, tab: browser.tabs.Tab) {
      if (tabId !== id) return;
      if (change.status === 'loading') navigating = true;
      if (tab.url?.startsWith(__ORIGIN__ + '/')) finish();
      else if (navigating && change.status === 'complete' && tab.url !== 'about:blank')
        finish(new Problem(missingLogin));
    }
    browser.tabs.onUpdated.addListener(updated, {tabId:id});
    browser.tabs.onRemoved.addListener(removed);
    browser.tabs.update(id, {url:messagesUrl}).catch(finish);
  });
}

async function checkAccess() {
  if (!await browser.permissions.contains({ origins: [origin] }))
    throw new Problem('F01 · Доступ к сайту отозван. Проверь разрешения Firefox.');
}

async function openInbox(): Promise<number> {
  await progress('T01 · Создаю вкладку сообщений');
  await checkAccess();
  const tab = await browser.tabs.create({ windowId: job.windowId, active: false, url: 'about:blank', muted: true });
  const id = tab.id!;
  job.tabId = id;
  await progress('T02 · Скрываю вкладку TikTok');
  const hidden = await browser.tabs.hide(id);
  if (!hidden.includes(id)) throw new Problem('Firefox не разрешил скрыть вкладку.');
  await progress('T03 · Загружаю страницу сообщений');
  await navigate(id);
  return id;
}

const unstable = 'T09 · Страница сообщений постоянно перезагружается или не отвечает. Проверь её в Firefox.';
const inaccessible = 'T07 · Нет доступа к загруженной странице. Проверь сеть, вход и блокировки сайта.';
class Disconnected extends Problem {}
class LoadingPage extends Disconnected {}

// Firefox serializes this function into the isolated top frame. Only watch
// for the structure of a chat row or a sign-in/challenge screen, never text.
function watchInbox(expectedOrigin: string, selector: string) {
  return new Promise<'ready'|'left'>(resolve => {
    const observer = new MutationObserver(check);
    function done(result: 'ready'|'left') {
      observer.disconnect();
      window.removeEventListener('pagehide', leave);
      window.removeEventListener('offline', check);
      document.removeEventListener('visibilitychange', check);
      resolve(result);
    }
    function leave() { done('left'); }
    function check() {
      if (location.origin !== expectedOrigin || !/^\/messages\/?$/.test(location.pathname) ||
          !document.hidden || !navigator.onLine || document.querySelector(selector)) done('ready');
    }
    window.addEventListener('pagehide', leave);
    window.addEventListener('offline', check);
    document.addEventListener('visibilitychange', check);
    observer.observe(document, {subtree:true, childList:true, characterData:true, attributeFilter:['data-e2e','id','src']});
    check();
  });
}

// The initial /messages document may be replaced before TikTok renders its
// list. Keep the deadline in the runner, independent of the page's timers.
async function waitForInbox(id: number) {
  await checkTab(id);
  const row = sel.list + ' ' + sel.row + '[id*="0:1:"] ' + sel.name + ':not(:empty)';
  const selector = [row,sel.login,sel.captcha].join(',');
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const frames = await Promise.race([
      browser.scripting.executeScript({
        target:{tabId:id,frameIds:[0]}, injectImmediately:true, func:watchInbox, args:[__ORIGIN__,selector]
      }).catch(() => []),
      new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), 12000); })
    ]);
    if (!frames) {
      await checkAccess();
      await checkTab(id);
      return false;
    }
    const frame = frames.find(item => item.frameId === 0);
    if (!frame || frame.error != null) throw new LoadingPage(inaccessible);
    if (await frame.result !== 'ready') throw new LoadingPage(unstable);
    return true;
  } finally { clearTimeout(timer); }
}

async function connect(id: number) {
  await checkTab(id);
  await progress('T04 · Подключаюсь к странице сообщений');
  const results = await browser.scripting.executeScript({
    target:{tabId:id,frameIds:[0]}, injectImmediately:true, files:['bridge-' + __BUILD__ + '.js']
  }).catch(() => []);
  const frame = results.find(item => item.frameId === 0);
  if (!frame || frame.error != null)
    throw new Disconnected(inaccessible);
  const version = await send(id, { op: 'version' });
  if (version.kind !== 'version' || version.value !== __BUILD__ || manifest.version !== __BUILD__)
    throw new Problem('Версии скриптов различаются. Обнови BurnTheTiktok в about:debugging.');
  await progress('T05 · Связь со страницей установлена');
}

async function send(id: number, command: Command): Promise<Result> {
  await checkTab(id);
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const reply = await Promise.race([
      browser.tabs.sendMessage(id, command, { frameId: 0 }).catch(() => undefined),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Problem('TikTok долго не отвечает. Операция остановлена.')), 65000);
      })
    ]) as Result | undefined;
    if (!reply) throw new Disconnected(unstable);
    return reply;
  } catch (error) {
    // The click may already have reached TikTok, even without an S04 acknowledgement.
    if (command.op === 'commit') return {kind:'failure',uncertain:true,fatal:true,
      reason:'S06 · Ответ потерян во время отправки. Перед повтором проверь чат.'};
    throw error;
  } finally { clearTimeout(timer); }
}

type ReadCommand = Extract<Command,{op:'discover'|'prepare'}>;

// A reload can replace the document after T05, even at the same URL.
// Only reconnect for operations that cannot type or submit a message.
async function read(id: number, command: ReadCommand, freshTab = false): Promise<Result> {
  for (let attempt = 0; ; attempt++) {
    try {
      if (freshTab || attempt > 0) {
        if (!await waitForInbox(id))
          return {kind:'failure',incomplete:true,fatal:true,reason:'A10 · Не загрузился список чатов'};
        await connect(id);
      }
      await progress(command.op === 'discover' ? 'Загружаю список личных чатов…' : 'C01 · Открываю диалог');
      return await send(id, command);
    } catch (error) {
      if (!(error instanceof Disconnected)) throw error;
      await checkAccess();
      await checkTab(id);
      if (attempt >= 2) throw error;
      // Keep transient navigation details in diagnostics. The task is still loading.
      await record(report,prefix + (error instanceof LoadingPage ?
        'T11 · Жду готовности списка чатов' : 'T08 · Связь прервалась. Подключаюсь заново'));
    }
  }
}

// An incomplete list, unlike a lost connection, can require a fresh page.
async function firstRead(id: number, command: ReadCommand) {
  const reply = await read(id, command, true);
  if (reply.kind !== 'failure' || !reply.incomplete) return {id,reply};
  await progress('A15 · ' + reply.reason + '. Обновляю список один раз');
  await closeOwnedTab(id);
  job.tabId = undefined;
  const fresh = await openInbox();
  return {id:fresh,reply:await read(fresh,command,true)};
}

async function discover(current: State) {
  const id = await openInbox();
  const {reply} = await firstRead(id, { op: 'discover', owner: current.owner });
  if (reply.kind === 'failure') throw new Problem(reply.reason);
  if (reply.kind !== 'inbox') throw new Problem('Не удалось получить список друзей.');
  if (current.owner && current.owner !== reply.inbox.owner)
    throw new Problem('Сменился аккаунт TikTok. Вернись в прежний аккаунт или сбрось настройки.');
  await browser.storage.session.set({ inbox: reply.inbox });
  await progress('T06 · Список чатов загружен');
  current.notice = '';
}

async function run(current: State, req: Exclude<Task,{kind:'discover'}>) {
  if (!current.owner || current.owner !== req.owner) throw new Problem('Сменился аккаунт');
  const automatic = req.kind === 'daily';
  const text = messageFor(current);
  if (!validText(text)) throw new Problem('Проверь текст сообщения.');
  const queue = validateFriends(req.ids, {owner:current.owner,chats:current.friends});
  let tab = await openInbox();
  job.total = queue.length;
  for (const [i,friend] of queue.entries()) {
    if (automatic && (req.date !== localDate() || !current.auto?.includes(friend.id)))
      throw new Problem('Авто остановлено. Проверь дату и список получателей.');
    job.index = i+1;
    job.recipient = friend.id;
    prefix = '[' + (i+1) + '/' + queue.length + '] ';
    const prepare = {op:'prepare' as const,owner:current.owner,friend};
    let result: Result;
    let date: string | undefined;
    if (i === 0) {
      const first = await firstRead(tab,prepare);
      tab = first.id;
      result = first.reply;
    } else result = await read(tab,prepare);
    if (result.kind === 'ready') {
      current.entries[friend.id] = {status:'unknown',detail:'Операция прервалась. Возможна повторная отправка'};
      await Promise.all([persist(current),progress('S01 · Отправляю сообщение')]);
      const lock = await active();
      if (lock?.runnerId !== job.runnerId || lock.started !== job.started || lock.done)
        throw new Problem('F36 · Задача уже остановлена');
      // Both manual and automatic sends use the same message and daily guard.
      date = localDate();
      const reserved = current.today?.date === date && current.today.ids.includes(friend.id);
      if ((automatic && req.date !== date) || !reserve(current,friend.id,automatic,date))
        throw new Problem('Авто остановлено. Проверь дату и список получателей.');
      if (!reserved) await saveSettings(current);
      result = await send(tab, {op:'commit',id:friend.id,text,date});
    }
    if ('diagnostic' in result && result.diagnostic) await record(report,prefix + result.diagnostic);
    if (result.kind === 'sent' || result.kind === 'accepted') {
      current.entries[friend.id] = {status:result.kind};
      if (date && result.kind === 'sent' && markSent(current,friend.id,date)) await saveSettings(current);
      await record(report,prefix + (result.kind === 'sent' ? 'R03 · Появилось исходящее' :
        'R06 · Поле очистилось, статус доставки неизвестен'));
    } else if (result.kind === 'failure') {
      if (!result.incomplete) current.entries[friend.id] = {status:result.uncertain ? 'unknown' : 'error',detail:result.reason};
      await record(report,prefix + 'R05 · ' + result.reason);
      if (result.fatal) throw new Problem(result.reason);
    } else throw new Problem('Неизвестный ответ вкладки');
    await persist(current);
  }
  prefix = '';
}

async function main() {
  const tab = await browser.tabs.getCurrent();
  if (tab?.id === undefined) return;
  const session = await browser.storage.session.get(['job','task']) as {job?:Job;task?:Task};
  if (session.job?.runnerId !== tab.id || !session.task || session.job.done) {
    await closeOwnedTab(tab.id);
    return;
  }
  job = session.job;
  // Claim once. A reload, a copied runner URL and a restored tab cannot replay a send.
  await browser.storage.session.remove('task');
  const current = await state();
  report = (await browser.storage.session.get('report')).report as Report;
  try {
    if (!report || report.started !== job.started || report.build !== __BUILD__) throw new Problem('F35 · Задача устарела.');
    if (tab.incognito || tab.windowId !== job.windowId || !tab.hidden || tab.active) throw new Problem('F07 · Служебная страница не скрыта.');
    await progress('A04 · Задача запущена');
    if (session.task.kind === 'discover') await discover(current);
    else if (session.task.kind === 'fire' || session.task.kind === 'daily') await run(current, session.task);
    else throw new Problem('Недоступная команда');
  } catch (e) {
    current.notice = fault(e);
  } finally {
    if (job.tabId !== undefined) await closeOwnedTab(job.tabId);
    await persist(current);
    job.done = true;
    if (report) await record(report, current.notice || 'Готово', true, job);
    else await browser.storage.session.set({job});
  }
}
main().finally(async () => {
  const tab = await browser.tabs.getCurrent();
  if (tab?.id !== undefined) await closeOwnedTab(tab.id);
});
