import { indicator, nextMidnight } from './indicator';
import { localize, resolveLanguage, tr, translate } from './i18n';
import { FIRE, localDate, messageFor, MAX_TEXT, streakFor, type View, type Entry } from './model';
import { $, button, call, current, element, notice, person, showError } from './ui';

const statuses:Record<Entry['status'], [string,string]> = {
  sent:['В чате','In chat'], accepted:['Принято','Accepted'], unknown:['Нет ответа','Unconfirmed'], error:['Ошибка','Error']
};
const message = $<HTMLInputElement>('message');
const auto = button('auto');
let edited = false;
let saveError = false;
let editNumber = 0;
const composerText = () => messageFor({message:message.value});
function restoreDefault() {
  if (!message.value.trim()) message.value = FIRE;
}
message.onblur = restoreDefault;
// A click on a non-focusable part of a Firefox popup need not move focus.
document.addEventListener('pointerdown',event => {
  if (event.target instanceof Element && !event.target.closest('.composer')) restoreDefault();
});
message.oninput = () => {
  edited = true;
  saveError = false;
  actions();
  // Dispatch immediately. Firefox can destroy the popup without a blur event.
  const ticket = ++editNumber;
  const text = composerText();
  if (!text) return;
  if (document.activeElement !== message) restoreDefault();
  call({kind:'message', owner:view.state.owner, text}).catch(e => {
    if (ticket !== editNumber) return;
    saveError = true;
    actions();
    showError(e);
  });
};
message.onfocus = () => { if (message.value === FIRE) message.select(); };
let view: View;
let running = false;
let revision = 0;
let dayTimer: number | undefined;
const selected = new Set<string>();
const options = () => browser.runtime.openOptionsPage().catch(showError);
button('options').onclick = options;
button('setup').onclick = options;

function actions() {
  const count = view.state.friends.filter(f => selected.has(f.id)).length;
  const busy = running || !!view.busy;
  const enabled = !!view.state.auto?.length;
  const valid = !!composerText();
  $('count').textContent = tr('Выбрано ' + count + ' из ','Selected ' + count + ' of ') + view.state.friends.length;
  button('send').disabled = busy || !count || !valid;
  message.disabled = busy;
  message.setAttribute('aria-invalid',String(!valid));
  auto.disabled = busy || (!enabled && (!count || !valid));
  auto.setAttribute('aria-pressed',String(enabled));
  auto.title = enabled ? tr('Выключить ежедневную отправку','Turn off daily sends') :
    tr('Отправлять выбранным друзьям раз в день при открытии Firefox','Send to selected friends once a day when Firefox opens');
  const hint = $('hint');
  hint.hidden = valid && !saveError;
  if (saveError) {
    hint.textContent = tr('Текст не сохранился.', 'Text not saved.') +
      (enabled ? tr(' «Авто» может отправить прежний вариант.', ' Auto may send your previous message.') : '');
  } else if (!valid) {
    const issue = message.value.length > MAX_TEXT
      ? tr('Не больше ' + MAX_TEXT + ' символов.', 'Limit your message to ' + MAX_TEXT + ' characters.')
      : tr('Введи текст в одну строку.', 'Enter a single line of text.');
    hint.textContent = issue + (enabled ? tr(' Для «Авто» остался прежний текст.', ' Auto still uses the previous text.') : '');
  } else hint.textContent = '';
  const job = view.busy;
  $('label').textContent = job?.index && job.total ? tr('Отправляю ','Sending ') + job.index + ' / ' + job.total :
    busy ? tr('Подключаюсь…','Connecting…') : tr('Зажечь','Ignite');
  button('send').classList.toggle('working',busy);
}
function makeRow(friend: View['state']['friends'][number]) {
  const {id,name,handle} = friend;
  const label = element('label','','friend');
  const check = element('input');
  check.type = 'checkbox';
  check.value = id;
  check.onchange = () => {
    if (check.checked) selected.add(id); else selected.delete(id);
    actions();
  };
  const repeated = view.state.friends.some(x => x.id !== id && x.name === name);
  const detail = repeated ? handle || 'ID · ' + id.split(':').filter(s=>s !== view.state.owner).at(-1)?.slice(-6) : '';
  const badge = element('span',tr('Авто','Auto'),'auto-friend');
  const tag = element('span');
  const flame = $<HTMLTemplateElement>('flame').content.firstElementChild!.cloneNode(true) as HTMLElement;
  const streak = element('span','','streak');
  const days = element('span','0','days');
  streak.append(flame,days);
  label.append(check,person(name,detail),badge,tag,streak);
  return {id,label,check,badge,tag,flame,days,streak};
}

let rows: ReturnType<typeof makeRow>[] = [];
async function render() {
  const ticket = ++revision;
  const data = await current();
  if (ticket !== revision) return;
  const ownerChanged = !view || view.state.owner !== data.state.owner;
  const friendsChanged = ownerChanged || JSON.stringify(view.state.friends) !== JSON.stringify(data.state.friends);
  const locale = resolveLanguage(data.state.language, browser.i18n.getUILanguage());
  const localeChanged = !view || document.documentElement.lang !== locale;
  view = data;
  const { state, busy } = view;
  const { friends, entries } = state;
  const {icon,title} = indicator(state,browser.i18n.getUILanguage());
  const logo = $<HTMLImageElement>('logo');
  if (logo.getAttribute('src') !== icon) logo.src = icon;
  logo.title = title;
  clearTimeout(dayTimer);
  if (state.today || state.streaks || Object.keys(entries).length) {
    dayTimer = window.setTimeout(() => render().catch(showError), Math.max(100,nextMidnight() - Date.now() + 50));
  }
  if (ownerChanged) {
    edited = false;
    saveError = false;
    editNumber++;
  }
  if (!edited) message.value = messageFor(state);
  if (localeChanged) {
    localize(locale);
  }
  if (friendsChanged) {
    selected.clear();
    for (const f of friends) selected.add(f.id);
  }
  // Preserve the SVG nodes during job updates. Only a new confirmation starts the animation.
  const rebuild = friendsChanged || localeChanged;
  if (rebuild) {
    rows = friends.map(makeRow);
    $('rows').replaceChildren(...rows.map(r=>r.label));
  }
  $('welcome').hidden = !!friends.length;
  $('dashboard').hidden = !friends.length;
  const problems: string[] = [];
  let accepted = false;
  const date = localDate();
  for (const [index,{id,check,badge,tag,flame,days,streak}] of rows.entries()) {
    const entry = entries[id];
    check.disabled = !!busy || running;
    check.checked = selected.has(id);
    badge.hidden = !state.auto?.includes(id);
    const pending = busy?.recipient === id && !busy.done && (!entry || entry.status === 'unknown');
    const last = streakFor(state,id,date);
    const lit = !pending && last?.date === date;
    const value = String(last?.days ?? 0);
    if (days.textContent !== value) days.textContent = value;
    streak.title = tr('Дней подряд в BurnTheTiktok · ', 'Consecutive days in BurnTheTiktok · ') + value;
    days.setAttribute('aria-label',streak.title);
    flame.classList.toggle('pending',pending);
    if (flame.classList.contains('sent') !== lit) {
      flame.classList.toggle('sent',lit);
      flame.classList.toggle('ignite',lit && !rebuild && entry?.status === 'sent');
    }
    flame.title = streak.title + '\n' + (lit ? tr('Сегодня в чате появилось исходящее сообщение', 'Outgoing message seen in chat today') :
      pending ? tr('Идёт отправка','Sending') :
      tr('Сегодня нет подтверждённой отправки','No confirmed send today'));
    flame.setAttribute('aria-label',flame.title);
    tag.hidden = true;
    tag.className = 'tag';
    if (entry && !pending && entry.status !== 'sent') {
      tag.hidden = false;
      tag.textContent = tr(...statuses[entry.status]);
      tag.classList.add(entry.status);
      if (entry.detail) problems.push(friends[index]!.name + ' — ' + translate(entry.detail));
      if (entry.status === 'accepted') accepted = true;
    }
  }
  actions();
  const issue = state.notice && !friends.some(f => entries[f.id]?.detail === state.notice);
  const info = accepted ? tr('Поле очистилось. Доставка не подтверждена.','The field cleared. Delivery is unconfirmed.') : '';
  notice(busy ? '' : [issue && translate(state.notice), ...problems, info].filter(Boolean).join('\n'));
  $('notice').classList.toggle('warn',!!(issue || problems.length));
}
async function submit(kind:'auto'|'fire') {
  if (running || !view || view.busy) return;
  const owner = view.state.owner;
  const disable = kind === 'auto' && !!view.state.auto?.length;
  const ids = disable ? [] : view.state.friends.filter(f => selected.has(f.id)).map(f => f.id);
  restoreDefault();
  const text = composerText();
  if (!disable && (!ids.length || !text)) return;
  running = true;
  actions();
  notice('');
  try {
    await call({kind,ids,owner,text});
    if (!disable) saveError = false;
    running = false;
    await render();
  } catch (e) {
    running = false;
    actions();
    showError(e);
  }
}
auto.onclick = () => submit('auto');
button('send').onclick = () => submit('fire');
// Progress diagnostics and each saved keystroke do not change the friend list.
// Coalesce visible changes into one read per frame.
let refreshPending = false;
browser.storage.onChanged.addListener(changes => {
  if (refreshPending || !(changes.state || changes.outcome || changes.job)) return;
  if (changes.job && !changes.outcome) {
    const a = changes.job.oldValue as View['busy'];
    const b = changes.job.newValue as View['busy'];
    if (a && b && a.index === b.index && a.done === b.done && a.recipient === b.recipient) return;
  }
  if (edited && changes.state) {
    const a = changes.state.oldValue as View['state'] | undefined;
    const b = changes.state.newValue as View['state'] | undefined;
    if (a && b && a.message !== b.message && a.owner === b.owner) return;
  }
  refreshPending = true;
  requestAnimationFrame(() => {
    refreshPending = false;
    render().catch(showError);
  });
});
render().catch(showError);
