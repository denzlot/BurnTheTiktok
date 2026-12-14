import { localize, tr, translate } from './i18n';
import { LIMIT, peer, type Language, type View } from './model';
import { $, button, call, current, element, notice, person, showError } from './ui';
import { diagnostics } from './diagnostics';

const filter = $<HTMLInputElement>('filter');
const language = $<HTMLSelectElement>('language');
let refreshDiagnostics: () => void;
function setLanguage() {
  localize(data.state.language);
  language.value = document.documentElement.lang;
  document.title = tr('Друзья','Friends') + ' · BurnTheTiktok';
  if (!refreshDiagnostics) refreshDiagnostics = diagnostics();
  else refreshDiagnostics();
}
language.onchange = async () => {
  const value = language.value as Language;
  working = true;
  controls();
  try {
    await call({kind:'language',value});
    data.state.language = value;
    setLanguage();
    const empty = document.querySelector<HTMLElement>('.empty');
    if (empty) empty.textContent = invitation();
    notice(translate(data.state.notice));
  } catch (e) { language.value = document.documentElement.lang; showError(e); }
  finally { working = false; controls(); }
};
function invitation() {
  return tr('Войди в TikTok и загрузи чаты.','Sign in to TikTok, then load your chats.');
}
$('build').textContent = 'v' + __BUILD__;
const choices = new Set<string>();
let data: View;
let working = false;
function controls() {
  $('count').textContent = choices.size + ' / ' + LIMIT;
  $('success').hidden = true;
  const disabled = working || !!data.busy;
  language.disabled = disabled;
  button('save').disabled = disabled || !choices.size;
  button('login').disabled = button('reset').disabled = button('discover').disabled = disabled;
  for (const row of document.querySelectorAll<HTMLElement>('.contact')) {
    const tick = row.querySelector<HTMLInputElement>('input[type=checkbox]')!;
    tick.disabled = disabled || (!tick.checked && choices.size >= LIMIT);
    row.hidden = !row.dataset.search?.includes(filter.value.trim().toLowerCase());
  }
}
function draw() {
  const { state, inbox } = data;
  const list = $('list');
  const chats = inbox?.chats ?? state.friends;
  const owner = inbox?.owner ?? state.owner;
  list.replaceChildren();
  filter.hidden = chats.length <= LIMIT;
  choices.clear();
  const saved = new Map(state.friends.map(f => [f.id, f]));
  for (const chat of [...chats].sort((a,b) => Number(saved.has(b.id)) - Number(saved.has(a.id)))) {
    const friend = saved.get(chat.id);
    const row = element('div', '', 'contact');
    const label = element('label');
    const check = element('input');
    check.type = 'checkbox';
    check.checked = !!friend;
    const uid = peer(chat.id, owner);
    const description = chat.handle || (chats.some(c => c.id!==chat.id && c.name===chat.name) ? 'ID · ' + uid.slice(-6) : '');
    row.dataset.search = (chat.name + ' ' + description).toLowerCase();
    label.append(check, person(chat.name, description));
    if (friend) choices.add(chat.id);
    check.onchange = () => {
      if (check.checked) choices.add(chat.id); else choices.delete(chat.id);
      controls();
    };
    row.append(label);
    list.append(row);
  }
  if (!chats.length) list.append(element('p',invitation(),'empty'));
  button('reset').hidden = !state.owner;
  controls();
  notice(data.busy ? tr('Подожди…','Working…') : translate(state.notice), !!data.busy);
}

async function action(kind: 'save' | 'login' | 'discover' | 'reset') {
  if (working) return;
  if (kind === 'reset' && !confirm(tr('Удалить список друзей, текст и счётчики дней? «Авто» выключится.', 'Delete friends, saved message and streaks? Auto will turn off.'))) return;
  working = true;
  controls();
  notice(kind === 'discover' ? tr('Загружаю список…','Loading chats…') : '', true);
  try {
    if (kind === 'save') {
      await call({ kind, owner: data.inbox?.owner ?? data.state.owner, ids: [...choices] });
    } else await call({ kind });
    data = await current();
    while (kind === 'discover' && data.busy) {
      notice(translate(data.busy.title), true);
      await new Promise(resolve => setTimeout(resolve, 300));
      data = await current();
    }
    filter.value = '';
    draw();
  } catch (e) {
    showError(e);
    working = false;
    controls();
    return;
  }
  working = false;
  controls();
  $('success').hidden = kind !== 'save';
}
for (const kind of ['login','save','reset','discover'] as const) {
  button(kind).onclick = () => action(kind).catch(showError);
}
filter.oninput = controls;
current().then(value => { data = value; setLanguage(); draw(); }).catch(showError);
browser.storage.onChanged.addListener((changes, area) => {
  if (area !== 'session' || !changes.job || working || !data) return;
  const busy = changes.job.newValue as View['busy'];
  if (!!busy === !!data.busy) return;
  data.busy = busy;
  controls();
  notice(busy ? tr('Подожди…','Working…') : '',!!busy);
});
// Discard unsaved contacts as soon as the selector is closed.
window.addEventListener('pagehide', () => {
  if (data?.inbox) void browser.storage.session.remove('inbox');
});
