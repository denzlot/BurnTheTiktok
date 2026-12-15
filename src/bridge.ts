import { asInbox, dialogIssue, nickname, observeSend, profileHandle, rowChat, rowId, rows, sel, selected } from './dom';
import { settle, settleIn, type Observation } from './receipt';
import { localDate, validText, type Chat, type Command, type Result } from './model';

// A hidden website can throttle a short timer to many seconds. Schedule waits
// in the extension's own runner, with its independent overall request deadline.
async function sleep(ms: number) {
  const ok = await browser.runtime.sendMessage({kind:'delay', ms}).catch(() => false);
  if (ok !== true) throw new Stop('F22 · Нет связи со служебной страницей.');
}
const get = (s: string) => document.querySelector<HTMLElement>(s);
class Issue extends Error {}
class Stop extends Issue {}
class IncompleteInbox extends Stop {}
async function stage(code: 'clicked') {
  const ok = await browser.runtime.sendMessage({kind:'stage', code}).catch(() => false);
  if (ok !== true) throw new Stop('F22 · Нет связи со служебной страницей.');
}
let prepared: { friend: Chat; panel: HTMLElement } | undefined;

function guard() {
  if (location.origin !== __ORIGIN__ || !/^\/messages\/?$/.test(location.pathname) || get(sel.login))
    throw new Stop('Нужен вход в TikTok. Открой настройки расширения.');
  if (get(sel.captcha)) throw new Stop('TikTok запрашивает проверку. Пройди её в браузере.');
  if (!navigator.onLine) throw new Stop('Нет подключения к сети.');
  if (!document.hidden) throw new Stop('Служебная вкладка стала видимой. Отправка остановлена.');
}
// Background tabs throttle timers. React to page changes, retaining a timer for
// non-DOM state (network/visibility) and the upper bound.
async function wait<T>(read: () => T | undefined | null | false, message: string | (() => string), ms: number,
    nextCheck?: () => number) {
  const until = Date.now() + ms;
  let wake: (() => void) | undefined;
  const observer = new MutationObserver(() => wake?.());
  observer.observe(document, { subtree: true, childList: true, characterData: true,
    attributeFilter: ['aria-selected','aria-busy','aria-disabled','disabled','data-send-status','contenteditable','data-conversation-id','data-e2e','id','href','data-outgoing','data-is-self'] });
  let tick: Promise<void> | undefined;
  try {
    while (true) {
      guard();
      const found = read();
      if (found) return found;
      const left = until - Date.now();
      if (left <= 0) throw new Issue(typeof message === 'string' ? message : message());
      // When the outgoing row is already present, let the observer handle
      // changes and make one scheduled recheck at its stability deadline.
      tick ??= sleep(Math.min(left,Math.max(1,nextCheck?.() ?? 500))).then(() => { tick = undefined; });
      await Promise.race([tick, new Promise<void>(resolve => { wake = resolve; })]);
    }
  } finally {
    observer.disconnect();
  }
}
function scrollBox(el: HTMLElement) {
  for (let box: HTMLElement | null = el; box && box !== document.body; box = box.parentElement) {
    if (box.scrollHeight > box.clientHeight + 5 && /auto|scroll/.test(getComputedStyle(box).overflowY)) return box;
  }
  return el;
}
async function scrollList(box: HTMLElement, top: number) {
  const previous = new Set(rows().map(rowId));
  box.scrollTop = top;
  box.dispatchEvent(new Event('scroll'));
  // Virtualized lists often render synchronously. Resume as soon as the
  // next contacts appear. A static list may not change at all.
  try {
    await wait(() => rows().some(el => !previous.has(rowId(el)) && rowChat(el)), '', 550);
  } catch (e) {
    if (!(e instanceof Issue) || e.message) throw e;
  }
}

// A row container or a nickname may mount before the ids, profile and other
// conversations. Re-read the live page while it hydrates. Never count the saved
// recipient list as proof of the account in this worker tab.
async function scan(target?: string, expected?: string) {
  const prior = new Map<string, Chat>();
  let priorSelf: string | undefined;
  let reason = 'A10 · Не загрузился список чатов';
  function snapshot() {
    const contacts = new Map(prior);
    let self = priorSelf;
    let conflict = false;
    for (const el of rows()) {
      const match = /^0:1:(\d+):\1$/.exec(rowId(el));
      if (match) {
        if (self && self !== match[1]) conflict = true;
        self = match[1];
      }
      const chat = rowChat(el);
      if (chat) contacts.set(chat.id, chat);
    }
    const chats = [...contacts.values()];
    const profile = profileHandle();
    let inbox;
    if (!conflict && chats.length) {
      try { inbox = asInbox(chats, self, profile, expected); }
      catch { /* Await independent identity evidence, never guess from one id. */ }
    }
    reason = !chats.length ? 'A11 · Не загрузились данные личных чатов' :
      expected?.startsWith('@') && !profile ? 'A12 · Не загрузился профиль TikTok' :
      chats.length === 1 && !self ? 'A13 · Для проверки аккаунта виден только один личный чат' :
      'A14 · Данные аккаунта в списке чатов расходятся';
    return {chats,self,inbox};
  }

  try {
    await wait(() => rows().some(el => rowChat(el)), () => reason, 12000);
    let box = scrollBox(get(sel.list)!);
    if (box.scrollTop > 0 && !(target && rows().some(el => rowId(el) === target)))
      await scrollList(box, 0);
    for (let page = 0; page < 24; page++) {
      guard();
      const sample = snapshot();
      if (sample.inbox && target && sample.inbox.chats.some(c => c.id === target)) return sample.inbox;
      const list = get(sel.list);
      if (!list) break;
      box = scrollBox(list);
      const bottom = box.scrollHeight - box.clientHeight;
      if (box.scrollTop >= bottom - 2) break;
      for (const chat of sample.chats) prior.set(chat.id, chat);
      priorSelf = sample.self;
      await scrollList(box, Math.min(bottom, box.scrollTop + Math.max(100,box.clientHeight * 0.85)));
    }
    let missingSince = 0;
    let onlyOneSince = 0;
    return await wait(() => {
      const {inbox} = snapshot();
      if (!inbox) { missingSince = onlyOneSince = 0; return; }
      if (expected && inbox.owner !== expected) return inbox;
      if (!target && inbox.chats.length === 1) {
        onlyOneSince ||= Date.now();
        if (Date.now() - onlyOneSince < 1200) return;
      }
      if (target && !inbox.chats.some(c => c.id === target)) {
        missingSince ||= Date.now();
        if (Date.now() - missingSince < 2000) return;
      }
      return inbox;
    }, () => reason, 6500);
  } catch (e) {
    if (e instanceof Stop || !(e instanceof Issue)) throw e;
    throw new IncompleteInbox(e.message);
  }
}

async function prepare(cmd: Extract<Command, { op: 'prepare' }>): Promise<Result> {
  const { friend, owner } = cmd;
  guard();
  const inbox = await scan(friend.id, owner);
  if (owner !== inbox.owner) throw new Stop('Сменился аккаунт TikTok. Отправка отменена.');
  guard();
  const matches = rows().filter(el => rowId(el) === friend.id);
  const row = matches[0];
  if (!row || matches.length !== 1) throw new Issue('D1 · Диалог не найден. Обнови список.');
  if (nickname(rowChat(row)?.name ?? '') !== nickname(friend.name))
    throw new Issue('D4 · Диалог переименован. Обнови список.');
  if (!friend.handle && inbox.chats.some(c => nickname(c.name) === nickname(friend.name) && c.id !== friend.id))
    throw new Issue('D6 · Не удалось однозначно различить одинаковые имена.');
  const old = get(sel.messages);
  const oldEditor = get(sel.editor);
  const switched = row.getAttribute('aria-selected') !== 'true' || !!dialogIssue(friend, old);
  let panelChanged = false;
  const transition = new MutationObserver(() => { panelChanged = true; });
  if (old && switched) transition.observe(old, {childList:true,subtree:true});
  if (switched || !old || !oldEditor) row.click();
  let issue = '';
  const panel = await wait(() => {
    const current = get(sel.messages);
    if (!current) issue = 'D8 · Не загрузилась панель диалога';
    else if (!get(sel.editor)) issue = 'D9 · Нет поля для ввода';
    else if (current.matches('[aria-busy="true"]') || get(sel.editor)?.closest('[aria-busy="true"]'))
      issue = 'D11 · Диалог ещё загружается';
    else {
      issue = dialogIssue(friend, current) ?? '';
      if (!issue && switched && old === current && oldEditor === get(sel.editor) &&
          current.getAttribute('data-conversation-id') !== friend.id && !panelChanged)
        issue = 'D10 · Ещё открыт предыдущий диалог';
      if (!issue) return current;
    }
  }, () => issue, 4500).finally(() => transition.disconnect());
  guard();
  if (!selected(friend) || get(sel.messages) !== panel) throw new Stop('Сменился открытый чат.');
  const editor = get(sel.editor);
  if (!editor || editor.closest(sel.messages)) throw new Stop('D9 · Не удалось проверить редактор');
  if (!empty(editor)) throw new Issue('В чате есть черновик. Он сохранён');
  prepared = { friend, panel };
  return { kind: 'ready' };
}

function empty(editor: HTMLElement) {
  if (editor.querySelector('img,video,[contenteditable="false"]')) return false;
  const walker = document.createTreeWalker(editor,NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode())
    if ((node as Text).length) return false;
  return true;
}

function fill(editor: HTMLElement, text:string) {
  const selection = document.getSelection();
  const range = document.createRange();
  range.selectNodeContents(editor);
  range.collapse(false);
  selection?.removeAllRanges();
  selection?.addRange(range);
  // Firefox uses dataType/data for synthetic paste. It ignores the Chromium clipboardData option.
  const init = { bubbles: true, cancelable: true, dataType: 'text/plain', data: text };
  const paste = new ClipboardEvent('paste', init);
  editor.dispatchEvent(paste);
}

async function commit({id,text,date}: Extract<Command,{op:'commit'}>): Promise<Result> {
  const plan = prepared;
  prepared = undefined;
  if (!plan || plan.friend.id !== id) throw new Stop('Нет подтверждённого адресата.');
  if (!validText(text)) throw new Stop('Проверь текст сообщения.');
  const { friend, panel } = plan;
  const editor = get(sel.editor);
  function confirm() {
    guard();
    if (date && date !== localDate()) throw new Stop('День изменился. Открой окно заново.');
    if (!selected(friend) || get(sel.messages) !== panel || !editor || get(sel.editor) !== editor ||
        document.querySelectorAll(sel.editor).length !== 1 ||
        panel.matches('[aria-busy="true"]') || editor.closest(sel.messages + ',[aria-busy="true"]'))
      throw new Stop('Сменился диалог или редактор');
  }
  confirm();
  editor?.focus({preventScroll:true});
  // Focus can activate a different editor or restore a saved draft.
  confirm();
  if (!editor || !empty(editor)) throw new Issue('В чате есть черновик');
  fill(editor, text);
  const matches = () => editor.textContent === text;
  const button = await wait(() => {
    const send = get(sel.send);
    if (send && !send.closest(sel.messages) && !send.matches(':disabled,[aria-disabled="true"]') &&
        matches()) return send;
  }, 'Редактор не принял текст. Отправки не было', 3200);
  confirm();
  if (button !== get(sel.send) || document.querySelectorAll(sel.send).length !== 1 || !matches())
    throw new Issue('Содержимое редактора изменилось');
  const signal = observeSend(panel);
  const started = Date.now();
  let changed = started;
  let previous: Observation = {signal:'empty', cleared:false};
  let hadSignal = false;
  let hadPending = false;
  const diagnostic = () => 'S05 · ' + (Date.now() - started) + ' мс · ' +
    (previous.cleared ? 'поле очищено' : 'поле не очищено') + ' · ' + previous.signal +
    (hadPending ? ' · было ожидание' : '') + (signal.genericWarning() ? ' · был значок' : '');
  try {
    button.dispatchEvent(new MouseEvent('click', { bubbles:true, cancelable:true, view:window }));
    await stage('clicked');
    const result = await wait(() => {
      if (!selected(friend)) throw new Stop('Сменился диалог после отправки');
      const current = get(sel.editor);
      const cleared = !!current && !current.closest(sel.messages) && empty(current);
      const status = signal.result();
      const now = Date.now();
      if (previous.signal !== status || previous.cleared !== cleared) changed = now;
      previous = {signal:status, cleared};
      if (status !== 'empty') hadSignal = true;
      if (status === 'pending') hadPending = true;
      return settle(previous, now - started, now - changed, hadSignal);
    }, 'Нет окончательного ответа от TikTok', 8000, () => {
      const now = Date.now();
      const remaining = settleIn(previous,now-started,now-changed);
      return Math.min(previous.signal === 'outgoing' && previous.cleared ? 1600 : 500,remaining);
    });
    if (result === 'failed') return {kind:'failure',reason:'TikTok отклонил новое сообщение',diagnostic:diagnostic()};
    if (result === 'unknown') return {kind:'failure',reason:'TikTok не подтвердил отправку. Возможен дубль',
      uncertain:true,diagnostic:diagnostic()};
    return {kind:result, diagnostic:diagnostic()};
  } catch (e) {
    return { kind:'failure', reason:'Нет подтверждения от TikTok. Повторный клик может создать дубль',
      uncertain:true, fatal:e instanceof Stop,diagnostic:diagnostic() };
  } finally { signal.close(); }
}

async function execute(command: Command): Promise<Result> {
  try {
    if (command.op === 'version') return { kind: 'version', value: __BUILD__ };
    guard();
    if (command.op === 'commit') return await commit(command);
    prepared = undefined;
    if (command.op === 'discover') return { kind: 'inbox', inbox: await scan(undefined, command.owner) };
    if (command.op !== 'prepare') throw new Stop('Недоступная команда');
    return await prepare(command);
  } catch (e) {
    return { kind: 'failure', reason: e instanceof Issue ? e.message : 'Изменилась страница TikTok.', fatal: e instanceof Stop, incomplete:e instanceof IncompleteInbox };
  }
}

// Reconnecting to an unchanged document must not register another handler.
// This flag lives in the extension's isolated world, never in the page DOM.
const scope = globalThis as typeof globalThis & { burnTheTiktokBridge?: string };
if (scope.burnTheTiktokBridge !== __BUILD__) {
  browser.runtime.onMessage.addListener((command: Command, sender) => {
    if (sender.id === browser.runtime.id && sender.url === browser.runtime.getURL('runner-' + __BUILD__ + '.html'))
      return execute(command);
    return undefined;
  });
  scope.burnTheTiktokBridge = __BUILD__;
}
