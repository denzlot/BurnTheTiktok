import { translate } from './i18n';
import type { Request, Response, View } from './model';

export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
export const button = (id: string) => $<HTMLButtonElement>(id);
export function element<K extends keyof HTMLElementTagNameMap>(tag: K, text = '', className = '') {
  const node = document.createElement(tag);
  node.textContent = text;
  node.className = className;
  return node;
}
export function person(name: string, detail: string) {
  const block = element('div', '', 'person');
  const display = /^\p{M}+$/u.test(name) ? '◌' + name : name;
  block.append(element('bdi', display));
  if (detail) block.append(element('small',detail));
  block.title = detail ? display + ' · ' + detail : display;
  return block;
}
export function notice(text: string, busy = false) {
  $('notice').textContent = text;
  $('notice').hidden = !text;
  $('notice').classList.toggle('busy', busy);
}
export async function call(request: Request) {
  const reply: Response = await browser.runtime.sendMessage(request);
  if (!reply?.ok) throw new Error(reply?.error || 'Нет связи с расширением.');
  return reply.view;
}
export function showError(e: unknown) {
  notice(translate(e instanceof Error ? e.message : 'Операция прервана.'));
}
export async function current(): Promise<View> {
  const data = await call({ kind: 'view' });
  if (!data) throw new Error('Перезапусти расширение.');
  return data;
}
