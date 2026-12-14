import { localDate, settings, type Settings, type Outcome, type State, type Job } from './model';

export class Problem extends Error {}
export const messagesUrl = __ORIGIN__ + '/messages';
export const runnerUrl = browser.runtime.getURL('runner-' + __BUILD__ + '.html');
export const manifest = browser.runtime.getManifest();

export async function state(): Promise<State> {
  const [values, data] = await Promise.all([browser.storage.local.get('state'),browser.storage.session.get('outcome')]);
  const saved = values.state as Settings | undefined;
  const outcome = data.outcome as (Outcome & { date?:string }) | undefined;
  return { ...settings(saved,__BUILD__), entries:outcome?.date === localDate() ? outcome.entries : {}, notice:outcome?.notice ?? '' };
}
export async function persist({entries,notice}: State) {
  await browser.storage.session.set({outcome:{entries,notice,date:localDate()}});
}
export async function saveSettings(current: State) {
  await browser.storage.local.set({state:settings(current,__BUILD__)});
}

export async function closeOwnedTab(id: number) {
  await browser.tabs.remove(id).catch(() => undefined);
}

export async function active(): Promise<Job | undefined> {
  const values = await browser.storage.session.get('job');
  return values.job as Job | undefined;
}

export type Report = { build: string; started: number; lines: string[]; finished?: boolean };
export function newReport(): Report {
  return { build: __BUILD__, started: Date.now(), lines: [] };
}

// Only fixed extension-generated stage descriptions and numbers belong here.
// Never log a thrown exception, URL, sender id, recipient name or message text.
export async function record(report: Report, title: string, finished = false, job?: Job) {
  const seconds = ((Date.now() - report.started) / 1000).toFixed(1);
  report.lines.push('+' + seconds + ' c  ' + title);
  if (report.lines.length > 128) report.lines.splice(1,1);
  report.finished = finished;
  await browser.storage.session.set(job ? {report,job} : {report});
}

export function fault(error: unknown) {
  if (error instanceof Problem) return error.message;
  const message = error instanceof Error ? error.message : '';
  if (/no tab|invalid tab|tab .*closed/i.test(message)) return 'F21 · Служебная вкладка закрыта.';
  if (/receiving end|connection|message port|channel closed/i.test(message))
    return 'F22 · Пропала связь со страницей сообщений. Проверь вход и доступ к сайту.';
  if (/permission|not allowed|denied/i.test(message)) return 'F23 · Firefox запретил действие. Проверь разрешения.';
  if (/quota|storage/i.test(message)) return 'F24 · Ошибка хранилища Firefox.';
  return 'F25 · Операция не выполнена. См. последний этап в диагностике.';
}
