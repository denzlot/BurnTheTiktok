import { identifyOwner, participants, type Chat, type Inbox } from './model';

const dm = (key: string) => '[data-e2e="dm-new-' + key + '"]';
export const sel = {
  list: dm('conversation-list'), row: dm('conversation-item'), name: dm('conversation-nickname'),
  header: dm('chat-nickname') + ', ' + dm('conversation-header') + ' [class*="PNickname"]',
  handle: dm('conversation-header') + ' [class*="UniqueId"], ' + dm('conversation-header') + ' a[href^="/@"]',
  messages: dm('message-list'), message: dm('chat-item'),
  layout: '[class*="MessageHorizontalContainer"], [data-e2e="dm-new-message-container"]',
  editor: dm('input-editor') + ' [contenteditable="true"]', send: dm('send-btn'),
  error: dm('message-error'), warning: '[data-e2e="dm-warning"]',
  captcha: '#captcha_container, iframe[src*="captcha"], [id^="captcha-verify"]',
  login: '[data-e2e="top-login-button"],[data-e2e="login-modal"],[data-e2e="login-form"]'
};

export const norm = (value: string | null | undefined) => (value ?? '').replace(/\s+/g,' ').trim();
const handle = (el: Element | null) => {
  const name = el?.getAttribute('href')?.slice(1) || norm(el?.textContent);
  return /^@[\w.]+$/.test(name) ? name : undefined;
};
export function rows() {
  return [...document.querySelectorAll<HTMLElement>(sel.list + ' ' + sel.row)];
}
export const rowId = (row: Element) => row.id.replace(/^more-action-icon-/, '');
export function rowChat(row: Element): Chat | undefined {
  const id = rowId(row);
  const name = norm(row.querySelector(sel.name)?.textContent);
  if (!participants(id).length || !name) return;
  const username = handle(row.querySelector('a[href^="/@"], [class*="UniqueId"]'));
  return username ? { id, name, handle: username } : { id, name };
}

export function profileHandle(): string | undefined {
  const nav = document.querySelectorAll('[data-e2e="profile-icon"], [data-e2e="nav-profile"], [data-e2e="nav-profile-link"]');
  for (const link of nav) {
    if (link.closest(sel.messages + ',' + sel.list)) continue;
    const account = handle(link.closest('a[href^="/@"]') ?? link.querySelector('a[href^="/@"]'));
    if (account) return account;
  }
}

export function asInbox(chats: Chat[], self?: string, profile?: string, expected?: string): Inbox {
  const owner = self ?? identifyOwner(chats.map(c => c.id));
  if (!chats.length) throw new Error('Пока нет личных чатов');
  if (owner && !chats.every(c => participants(c.id).includes(owner))) throw new Error('Не удалось подтвердить аккаунт.');
  if (expected?.startsWith('@')) {
    if (!profile || (!owner && chats.length > 1)) throw new Error('Профиль ещё не загружен');
    return {owner:profile, chats};
  }
  if (!expected && profile && !owner && chats.length === 1) return {owner:profile, chats};
  if (!owner)
    throw new Error('Не вижу профиль или достаточно личных чатов для проверки аккаунта.');
  return { owner, chats };
}

export function nickname(text: string | null) {
  // Some clients insert direction marks and a dotted circle for isolated combining characters.
  return norm(text).normalize('NFC').replace(/[\u061c\u200b\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '')
    .trim().replace(/^\u25cc(?=\p{M}+$)/u, '');
}

export function dialogIssue(friend: Chat, panel = document.querySelector(sel.messages)): string | undefined {
  const list = rows();
  const matching = list.filter(el => rowId(el) === friend.id);
  if (matching.length !== 1) return 'D1 · Чат исчез из списка';
  const active = list.filter(el => el.getAttribute('aria-selected') === 'true');
  const pane = panel?.getAttribute('data-conversation-id');
  if (pane && pane !== friend.id) return 'D2 · Панель другого чата';
  const verifiedId = pane === friend.id;
  if (active.length > 1 || (active.length && active[0] !== matching[0]) ||
      (!active.length && (!verifiedId || matching[0]!.getAttribute('aria-selected') === 'false')))
    return 'D3 · TikTok не выделил нужный чат';
  const chat = rowChat(matching[0]!);
  if (!chat || nickname(chat.name) !== nickname(friend.name)) return 'D4 · Изменилось имя в списке';
  const panelUser = handle(document.querySelector(sel.handle));
  const expectedUser = friend.handle ?? chat.handle;
  if ((friend.handle && chat.handle && chat.handle !== friend.handle) || (panelUser && expectedUser && panelUser !== expectedUser))
    return 'D5 · Не совпадает @ник';
  const matchedHandle = panelUser && panelUser === expectedUser;
  const sameName = list.some(el => rowId(el) !== friend.id && nickname(rowChat(el)?.name ?? '') === nickname(friend.name));
  if (sameName && !matchedHandle && !verifiedId) return 'D6 · Одинаковые имена без подтверждения';
  const title = nickname(document.querySelector(sel.header)?.textContent ?? '');
  const key = nickname(chat.name);
  if ((title && title !== key) || (!title && !matchedHandle && !verifiedId))
    return 'D7 · Не совпадает заголовок чата';
}

export function selected(friend: Chat): boolean {
  return !dialogIssue(friend);
}


// Only newly inserted UI controls are eligible. No text, dates, React state,
// network traffic or searches through older messages.
export type SendSignal = 'empty' | 'outgoing' | 'outgoing-marked' | 'pending' | 'confirmed' | 'conflict' | 'failed';
function visibleMarker(el: Element, panel: Element) {
  for (let node: Element | null = el; node; node = node.parentElement) {
    if (node.matches('[hidden],[aria-hidden="true"]')) return false;
    const style = getComputedStyle(node);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
    if (node === panel) return true;
  }
  return false;
}

export function observeSend(panel: Element) {
  const candidates = new Set<Element>();
  const signals = [sel.message,'[data-is-self]','[data-outgoing]','[data-send-status]'].join(',');
  const incoming = '[data-is-self="false"],[data-outgoing="false"]';
  let generic = false;
  function collect(records: MutationRecord[]) {
    for (const record of records) {
      for (const node of record.addedNodes) {
        if (!(node instanceof Element)) continue;
        if (node.matches(sel.warning) || node.querySelector(sel.warning)) generic = true;
        if (node.matches(signals)) candidates.add(node);
        for (const el of node.querySelectorAll(signals)) candidates.add(el);
      }
    }
  }
  const observer = new MutationObserver(collect);
  observer.observe(panel,{subtree:true,childList:true});
  // Re-evaluate the *current* state instead of permanently latching a warning
  // which might have been rendered as part of a hidden or optimistic template.
  function result(): SendSignal {
    collect(observer.takeRecords());
    let displayed = false, pending = false, marked = false, failed = false, confirmed = false;
    for (const el of candidates) {
      if (!panel.contains(el)) { candidates.delete(el); continue; }
      if (el.closest(incoming)) continue;
      const row = el.closest(sel.message) ?? el;
      if (row !== el && !candidates.has(row)) continue;
      const status = el.getAttribute('data-send-status');
      const layout = row.matches(sel.layout) ? row : row.querySelector(sel.layout);
      const mine = row.matches('[data-is-self="true"],[data-outgoing="true"]') ||
        el.matches('[data-is-self="true"],[data-outgoing="true"]') ||
        !!(layout && getComputedStyle(layout).flexDirection === 'row-reverse');
      if (!mine && !(status && row.matches(sel.message))) continue;
      if (status === 'sent' || status === 'delivered' || status === 'read') confirmed = true;
      if ((status === 'failed' || status === 'error') && visibleMarker(el,panel)) failed = true;
      if (status === 'sending' || status === 'pending' || el.matches('[aria-busy="true"]')) pending = true;
      if (!mine) continue;
      displayed = true;
      if ([...row.querySelectorAll(sel.error)].some(icon => visibleMarker(icon,panel))) failed = true;
      if ([...row.querySelectorAll(sel.warning)].some(icon => visibleMarker(icon,panel))) marked = true;
    }
    if (confirmed && failed) return 'conflict';
    if (confirmed) return 'confirmed';
    if (pending) return 'pending';
    if (failed) return 'failed';
    // TikTok can leave dm-warning on a successfully sent outgoing row.
    // This marker alone is neither a rejection nor a delivery receipt.
    if (marked) return 'outgoing-marked';
    return displayed ? 'outgoing' : 'empty';
  }
  return {result, genericWarning:() => generic, close() { observer.disconnect(); candidates.clear(); }};
}
