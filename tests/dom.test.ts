// @vitest-environment jsdom
import { beforeEach, it, expect } from 'vitest';
import { asInbox, dialogIssue, observeSend, rowChat, rows, selected } from '../src/dom';
import { settle, settleIn } from '../src/receipt';
const friend = { id:'0:1:101:222', name:'Яна' };
beforeEach(() => {
  document.body.innerHTML = '<div data-e2e="dm-new-conversation-list">' +
    '<div id="more-action-icon-0:1:101:222" data-e2e="dm-new-conversation-item" aria-selected="true"><div data-e2e="dm-new-conversation-nickname">Яна</div></div></div>' +
    '<div data-e2e="dm-new-chat-nickname">Яна</div>';
});
it('сверяет id активного чата с заголовком', () => {
  expect(rowChat(rows()[0]!)).toEqual(friend);
  expect(selected(friend)).toBe(true);
  document.querySelector('[data-e2e="dm-new-chat-nickname"]')!.textContent='Ася';
  expect(selected(friend)).toBe(false);
});
it('сравнивает имя из одного диакритического знака со служебными символами заголовка', () => {
  const mark = { ...friend, name: '\u0652' };
  rows()[0]!.firstElementChild!.textContent = mark.name;
  document.querySelector('[data-e2e="dm-new-chat-nickname"]')!.textContent = '\u200f\u25cc\u0652\u200e';
  expect(selected(mark)).toBe(true);
  expect(selected({...mark, name:'\u0651'})).toBe(false);
});
it('проверяет id панели без заголовка и не игнорирует явное несовпадение', () => {
  const panel = document.createElement('div');
  panel.dataset.conversationId = '0:1:101:333';
  expect(dialogIssue(friend, panel)).toMatch(/^D2/);
  panel.dataset.conversationId = friend.id;
  document.querySelector('[data-e2e="dm-new-chat-nickname"]')!.textContent = 'Ася';
  expect(dialogIssue(friend, panel)).toMatch(/^D7/);
  document.querySelector('[data-e2e="dm-new-chat-nickname"]')!.remove();
  rows()[0]!.removeAttribute('aria-selected');
  expect(dialogIssue(friend, panel)).toBeUndefined();
  rows()[0]!.setAttribute('aria-selected','false');
  expect(dialogIssue(friend, panel)).toMatch(/^D3/);
});
it('блокирует совпадение имён без подтверждённого ника', () => {
  const other = rows()[0]!.cloneNode(true) as HTMLElement;
  other.id='more-action-icon-0:1:101:333';
  other.setAttribute('aria-selected','false');
  rows()[0]!.parentElement!.append(other);
  expect(selected(friend)).toBe(false);
});
function protectedPanel() {
  const panel = document.createElement('section');
  panel.dataset.e2e = 'dm-new-message-list';
  document.body.append(panel);
  const old = document.createElement('div');
  old.dataset.e2e = 'dm-new-chat-item';
  panel.append(old);
  const fail = () => { throw new Error('Forbidden history access'); };
  for (const key of ['textContent','innerText','innerHTML','outerHTML','__reactFiber$test','wrappedJSObject'])
    Object.defineProperty(old,key,{get:fail});
  old.cloneNode = old.querySelector = old.querySelectorAll = old.getAttribute = fail;
  panel.querySelector = panel.querySelectorAll = fail;
  return panel;
}
it('проверяет адресата и результат, не обходя старые сообщения', () => {
  const panel = protectedPanel();
  expect(selected(friend)).toBe(true);
  const watcher = observeSend(panel);
  expect(watcher.result()).toBe('empty');
  const added = document.createElement('div');
  added.dataset.outgoing = 'true';
  Object.defineProperty(added,'textContent',{get(){throw new Error('Message content must remain private');}});
  panel.append(added);
  expect(watcher.result()).toBe('outgoing');
  watcher.close();
});
it('не засчитывает входящее, пока отправка не подтверждена', () => {
  const panel = protectedPanel();
  const watcher = observeSend(panel);
  const bubble = document.createElement('div');
  bubble.dataset.isSelf = 'false';
  panel.append(bubble);
  expect(watcher.result()).toBe('empty');
  watcher.close();
});
for (const status of ['sent','failed'] as const) {
  it('учитывает смену состояния sending → ' + status, () => {
    const panel = protectedPanel();
    const watcher = observeSend(panel);
    const bubble = document.createElement('div');
    bubble.dataset.outgoing = 'true';
    bubble.dataset.sendStatus = 'sending';
    panel.append(bubble);
    expect(watcher.result()).toBe('pending');
    bubble.dataset.sendStatus = status;
    expect(watcher.result()).toBe(status === 'sent' ? 'confirmed' : 'failed');
    watcher.close();
  });
}
it('предупреждение об ошибке важнее появления исходящего', () => {
  const panel = protectedPanel();
  const watcher = observeSend(panel);
  const bubble = document.createElement('div');
  bubble.dataset.isSelf = 'true';
  bubble.innerHTML = '<div data-e2e="dm-new-message-error"></div>';
  panel.append(bubble);
  expect(watcher.result()).toBe('failed');
  watcher.close();
});
it('не принимает посторонние ошибки и скрытые предупреждения за отказ', () => {
  const panel = protectedPanel();
  const watcher = observeSend(panel);
  const wrapper = document.createElement('div');
  wrapper.innerHTML = '<div data-e2e="dm-warning"></div><div aria-invalid="true"></div>' +
    '<div data-is-self="false" data-send-status="failed"></div>' +
    '<div data-outgoing="true"><div style="opacity:0"><i data-e2e="dm-new-message-error"></i></div></div>';
  panel.append(wrapper);
  expect(watcher.result()).toBe('outgoing');
  expect(watcher.genericWarning()).toBe(true);
  wrapper.remove();
  expect(watcher.result()).toBe('empty');
  watcher.close();
});
it('показывает исходящее с постоянным значком dm-warning после очистки поля', () => {
  const panel = protectedPanel();
  const watcher = observeSend(panel);
  const row = document.createElement('div');
  row.dataset.e2e = 'dm-new-chat-item';
  row.innerHTML = '<div data-e2e="dm-new-message-container" style="flex-direction:row-reverse">' +
    '<i data-e2e="dm-warning"></i></div>';
  panel.append(row);
  const signal = watcher.result();
  for (const ms of [4054,3766,3204]) {
    expect(settle({signal,cleared:true},ms,ms,true)).toBe('sent');
    expect(settle({signal,cleared:false},ms,ms,true)).toBeUndefined();
  }
  expect(settle({signal,cleared:true},2300,2100,true)).toBeUndefined();
  row.dataset.sendStatus = 'sending';
  expect(watcher.result()).toBe('pending');
  row.dataset.sendStatus = 'failed';
  expect(watcher.result()).toBe('failed');
  watcher.close();
});
it('не считает значок без нового исходящего подтверждением отправки', () => {
  const panel = protectedPanel();
  const watcher = observeSend(panel);
  const icon = document.createElement('i');
  icon.dataset.e2e = 'dm-warning';
  panel.append(icon);
  expect(watcher.result()).toBe('empty');
  const row = document.createElement('div');
  row.dataset.isSelf = 'false';
  row.append(icon);
  panel.append(row);
  expect(watcher.result()).toBe('empty');
  watcher.close();
});
it('оставляет результат неопределённым при одновременных признаках отправки и отказа', () => {
  const panel = protectedPanel();
  const watcher = observeSend(panel);
  const row = document.createElement('div');
  row.dataset.outgoing = 'true';
  row.dataset.sendStatus = 'sent';
  row.innerHTML = '<i data-e2e="dm-warning"></i><i data-e2e="dm-new-message-error"></i>';
  panel.append(row);
  const signal = watcher.result();
  expect(settle({signal,cleared:true},4054,3000,true)).toBe('unknown');
  watcher.close();
});
it('пересматривает временное предупреждение у новой исходящей реплики', () => {
  const panel = protectedPanel();
  const watcher = observeSend(panel);
  const row = document.createElement('div');
  row.dataset.outgoing='true';
  row.innerHTML='<i data-e2e="dm-warning"></i>';
  panel.append(row);
  expect(watcher.result()).toBe('outgoing-marked');
  row.firstElementChild!.remove();
  expect(watcher.result()).toBe('outgoing');
  row.dataset.sendStatus='sent';
  expect(watcher.result()).toBe('confirmed');
  watcher.close();
});
it('различает временный статус и устойчивый результат', () => {
  expect(settle({signal:'empty',cleared:true},10,10,false)).toBeUndefined();
  expect(settle({signal:'outgoing',cleared:true},200,200,false)).toBeUndefined();
  expect(settle({signal:'failed',cleared:true},2000,100,false)).toBeUndefined();
  expect(settle({signal:'failed',cleared:true},2000,1400,false)).toBe('failed');
  expect(settle({signal:'pending',cleared:true},7700,5000,true)).toBeUndefined();
  expect(settle({signal:'confirmed',cleared:true},600,350,true)).toBe('sent');
  expect(settle({signal:'outgoing',cleared:true},1800,800,true)).toBe('sent');
  expect(settle({signal:'conflict',cleared:true},3500,2000,false)).toBe('unknown');
  expect(settle({signal:'empty',cleared:true},3500,2000,true)).toBe('unknown');
  expect(settle({signal:'empty',cleared:true},3500,2000,false)).toBe('accepted');
});
it('не подменяет числовой аккаунт ником при неполном списке', () => {
  expect(() => asInbox([friend],undefined,'@me','101')).toThrow();
  const chats=[friend,{id:'0:1:101:333',name:'Ася'}];
  expect(asInbox(chats,undefined,'@me','101').owner).toBe('101');
  expect(() => asInbox(chats,undefined,undefined,'@me')).toThrow();
  expect(asInbox(chats,undefined,'@me','@me').owner).toBe('@me');
});

it('schedules the last check at the stability deadline without rounding it to a full tick', () => {
  expect(settleIn({signal:'outgoing',cleared:true},1500,1200)).toBe(100);
  expect(settleIn({signal:'outgoing',cleared:true},1550,100)).toBe(550);
  expect(settleIn({signal:'outgoing-marked',cleared:true},3000,1200)).toBe(200);
  expect(settleIn({signal:'pending',cleared:true},5000,3500)).toBe(Infinity);
  expect(settleIn({signal:'confirmed',cleared:true},2000,199)).toBe(1);
  expect(settleIn({signal:'confirmed',cleared:true},2000,200)).toBe(0);
});
