import { resolveLanguage } from './i18n';
import { indicator, nextMidnight, rollover } from './indicator';
import { settings, dailyTask, messageFor, InvalidSelection, validText, validateFriends, type Inbox, type Request, type Response, type Job, type State, type Task, type View } from './model';
import { access } from './access';
import { active, saveSettings, closeOwnedTab, fault, manifest, messagesUrl, newReport, persist, Problem, record,
  runnerUrl, state, type Report } from './runtime';

const permitted = new Set([manifest.action!.default_popup!, manifest.options_ui!.page].map(p => browser.runtime.getURL(p)));
async function view(includeInbox = true): Promise<View> {
  const [current, busy, data] = await Promise.all([state(),active(),
    includeInbox ? browser.storage.session.get('inbox') : Promise.resolve({inbox:undefined})]);
  if (includeInbox) delete current.message; // Only the popup needs to display the saved text.
  return { state:current, busy, inbox:data.inbox as Inbox | undefined };
}

const watchdog = 'check-runner';
const stallLimit = 110000;
let runnerTab: number | undefined;
function arm(updated: number) {
  browser.alarms.create(watchdog, {when:updated + stallLimit});
}
async function clearJob() {
  runnerTab = undefined;
  await browser.alarms.clear(watchdog);
  await browser.storage.session.remove(['task','job']);
}

// The event page is disposable. Only the runner tab owns the live transaction.
// Never discard a live job merely because the background was loaded again.
async function reconcile(startup = false) {
  const {job, report} = await browser.storage.session.get(['job','report']) as {job?:Job;report?:Report};
  runnerTab = job?.runnerId;
  if (!job) {
    if (startup) {
      // Waking the Firefox event page must not rewrite unchanged settings.
      const saved = await browser.storage.local.get(['state','report']);
      const current = settings(saved.state as State | undefined, __BUILD__);
      current.language ??= resolveLanguage(undefined, browser.i18n.getUILanguage());
      if (JSON.stringify(saved.state) !== JSON.stringify(current))
        await browser.storage.local.set({state:current});
      if (saved.report !== undefined) await browser.storage.local.remove('report');
      if (report && !report.finished) {
        const recovered = await state();
        recovered.notice = 'F32 · Сессия расширения завершилась. См. последний этап в диагностике.';
        await record(report, recovered.notice, true);
        await persist(recovered);
      }
    }
    return;
  }
  const tab = job.runnerId == null ? undefined : await browser.tabs.get(job.runnerId).catch(() => undefined);
  const expired = Date.now() - job.updated >= stallLimit;
  if (tab && !tab.discarded && !expired && !job.done) {
    if (startup) {
      const { wakes } = await browser.storage.session.get('wakes');
      await browser.storage.session.set({wakes: Number(wakes ?? 0) + 1});
    }
    arm(job.updated);
    return;
  }
  // Old releases stored only tabId. Never resume a request after a crash.
  if (tab) await closeOwnedTab(job.runnerId);
  if (job.tabId !== undefined) await closeOwnedTab(job.tabId);
  if (!job.done) {
    const current = await state();
    current.notice = !job.runnerId ? 'F30 · Незавершённая задача старой версии остановлена.' :
      expired ? 'F33 · Служебная страница не ответила за 110 с.' :
      tab?.discarded ? 'F34 · Firefox выгрузил служебную страницу.' :
      'F31 · Служебная страница закрылась до завершения.';
    if (report && report.started === job.started) await record(report, current.notice, true);
    await persist(current);
  }
  await clearJob();
}

async function begin(task: Task, current: State, win?: browser.windows.Window) {
  const target = win ?? await browser.windows.getLastFocused({windowTypes:['normal']});
  if (target.id === undefined || target.incognito || target.type !== 'normal')
    throw new Problem('F04 · Используй обычное окно Firefox.');
  if (task.kind !== 'discover') {
    if (!current.owner || current.owner !== task.owner) throw new Problem('Сменился аккаунт. Открой окно заново');
    if (!messageFor(current)) throw new Problem('Проверь текст сообщения.');
    validateFriends(task.ids, {owner:current.owner,chats:current.friends});
    current.entries = {};
  } else await browser.storage.session.remove('inbox');
  current.notice = '';
  await persist(current);
  const report = newReport();
  let runnerId: number | undefined;
  try {
    await browser.storage.session.set({wakes:0});
    const mode = task.kind === 'discover' ? 'Загрузка списка' :
      (task.kind === 'daily' ? 'Авто' : 'Ручная отправка') + ' · ' + task.ids.length;
    await record(report,'A01 · ' + mode);
    const check = await access();
    if (check.issue) throw new Problem(check.issue);
    await record(report,'A02 · Разрешения проверены. Создаю служебную страницу');
    const tab = await browser.tabs.create({windowId:target.id, active:false, url:'about:blank', muted:true});
    runnerId = tab.id!;
    if (!(await browser.tabs.hide(runnerId)).includes(runnerId))
      throw new Problem('F06 · Firefox не разрешил скрыть служебную страницу.');
    const title = 'A03 · Запускаю задачу';
    await record(report,title);
    const job = { title, windowId:target.id, runnerId, started:report.started, updated:Date.now(),
      recipient:task.kind === 'discover' ? undefined : task.ids[0] };
    await browser.storage.session.set({task,job});
    runnerTab = runnerId;
    arm(job.updated);
    await browser.tabs.update(runnerId,{url:runnerUrl});
  } catch (e) {
    if (runnerId !== undefined) await closeOwnedTab(runnerId);
    await clearJob();
    await record(report, fault(e), true);
    throw e;
  }
}

async function change(request: Request): Promise<Response> {
  if (await active()) return {ok:false,error:'Дождись завершения текущей операции.'};
  const current = await state();
  try {
    switch (request.kind) {
      case 'login':
        await browser.tabs.create({ url: messagesUrl, active: true });
        break;
      case 'reset':
        await browser.storage.session.remove('inbox');
        delete current.auto; delete current.today; delete current.streaks; delete current.message;
        current.owner = ''; current.friends = []; current.entries = {}; current.notice = '';
        await browser.storage.session.remove(['report','wakes']);
        await saveSettings(current);
        break;
      case 'save': {
        const { inbox } = await view();
        const source = inbox ?? { owner: current.owner, chats: current.friends };
        if (source.owner !== request.owner || (current.owner && current.owner !== source.owner))
          throw new Problem('Обнови список друзей.');
        current.friends = validateFriends(request.ids, source);
        current.owner = source.owner;
        // A newly saved friend is never opted in implicitly.
        const retained = current.auto?.filter(id=>current.friends.some(c=>c.id === id));
        if (retained?.length) current.auto = retained; else delete current.auto;
        current.entries = {};
        await saveSettings(current);
        current.notice = '';
        await browser.storage.session.remove('inbox');
        break;
      }

      case 'language':
        if (request.value === 'ru' || request.value === 'en') current.language = request.value;
        else throw new Problem('Недоступная команда');
        await saveSettings(current);
        return {ok:true};
      case 'message':
        if (!current.owner || current.owner !== request.owner) throw new Problem('Сменился аккаунт. Открой окно заново');
        if (!validText(request.text)) throw new Problem('Проверь текст сообщения.');
        if (messageFor(current) !== request.text) {
          current.message = request.text;
          await saveSettings(current);
        }
        return {ok:true};
      case 'auto':
        if (!current.owner || request.owner !== current.owner || !Array.isArray(request.ids))
          throw new Problem('Сменился аккаунт. Открой окно заново');
        if (request.ids.length) {
          if (!validText(request.text)) throw new Problem('Проверь текст сообщения.');
          current.auto = validateFriends(request.ids,{owner:current.owner,chats:current.friends}).map(c=>c.id);
          current.message = request.text;
        } else delete current.auto;
        await saveSettings(current);
        return {ok:true};
      case 'discover': await begin({kind:'discover'},current); return {ok:true};
      case 'fire':
        if (!current.owner || request.owner !== current.owner) throw new Problem('Сменился аккаунт. Открой окно заново');
        if (!validText(request.text)) throw new Problem('Проверь текст сообщения.');
        validateFriends(request.ids,{owner:current.owner,chats:current.friends});
        if (request.text !== messageFor(current)) {
          current.message = request.text;
          await saveSettings(current);
        }
        await begin({kind:'fire',ids:request.ids,owner:request.owner},current);
        return {ok:true};
    }
    await persist(current);
    return {ok:true};
  } catch (e) {
    current.notice = e instanceof InvalidSelection ? e.message : fault(e);
    await persist(current);
    return {ok:false,error:current.notice};
  }
}

// Serialize only short administrative operations. No pending runtime.sendMessage
// or popup connection is required to keep a verification or send alive.
let serial = reconcile(true);
function enqueue<T>(fn: () => Promise<T>) {
  const next = serial.then(fn);
  serial = next.then(() => undefined, () => undefined);
  return next;
}
// Keep toolbar updates independent of sending. This alarm only resets the icon.
let lastIndicator = '';
async function refreshToolbar() {
  const {count, icon, small, title} = indicator(await state(), browser.i18n.getUILanguage());
  const midnight = count ? nextMidnight() : 0;
  const key = [title,icon,midnight].join('|');
  if (lastIndicator === key) return;
  if (midnight) browser.alarms.create(rollover, {when:midnight});
  else await browser.alarms.clear(rollover);
  await Promise.all([
    browser.action.setIcon({path:{16:small,32:icon}}),
    browser.action.setTitle({title})
  ]);
  lastIndicator = key;
}
void enqueue(refreshToolbar).catch(() => undefined);
browser.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || !changes.state) return;
  const before = changes.state.oldValue as State | undefined;
  const after = changes.state.newValue as State | undefined;
  if (before && after && before.language === after.language &&
      before.friends?.length === after.friends?.length &&
      JSON.stringify(before.streaks) === JSON.stringify(after.streaks)) return;
  return enqueue(refreshToolbar);
});
// A popup, alarm, page load or background wake must never start Auto.
// Both startup events can fire together. Use the same queue and lock as manual sends.
async function onOpen(created?: browser.windows.Window) {
  if (created && (created.incognito || created.type !== 'normal')) return;
  if (await active()) return;
  const current = await state();
  const task = dailyTask(current);
  if (!task) return;
  const win = created ?? await browser.windows.getLastFocused({windowTypes:['normal']}).catch(()=>undefined);
  if (!win || win.type !== 'normal' || win.incognito || win.id === undefined) return;
  try { await begin(task,current,win); }
  catch (e) { current.notice = fault(e); await persist(current); }
}
browser.runtime.onStartup.addListener(() => enqueue(() => onOpen()));
browser.windows.onCreated.addListener(win => enqueue(() => onOpen(win)));
browser.alarms.onAlarm.addListener(alarm => enqueue(async () => {
  if (alarm.name === watchdog) return reconcile();
  if (alarm.name === rollover) return refreshToolbar();
}));
browser.tabs.onRemoved.addListener(id => enqueue(async () => {
  if (runnerTab === id) await reconcile();
}));
browser.runtime.onMessage.addListener((request: Request, sender) => {
  if (!request || sender.tab?.incognito || sender.id !== browser.runtime.id || !permitted.has(sender.url || '')) return undefined;
  return enqueue(async (): Promise<Response> => {
    const popup = sender.url === browser.runtime.getURL(manifest.action!.default_popup!);
    if (request.kind === 'view') return { ok:true, view:await view(!popup) };
    if (popup ? !['fire','auto','message'].includes(request.kind) : !['login','discover','save','reset','language'].includes(request.kind))
      return {ok:false,error:'Недоступная команда'};
    return change(request);
  }).catch((e): Response => ({ok:false,error:fault(e)}));
});
