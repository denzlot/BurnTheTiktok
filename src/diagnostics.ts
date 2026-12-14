import { tr, translate } from './i18n';
import { access, origin } from './access';
import type { Report } from './runtime';
import { $, element } from './ui';

export function diagnostics() {
  const box = $<HTMLDetailsElement>('diagnostics');
  const status = element('p','','meta');
  const report = element('textarea');
  report.id = 'report';
  report.readOnly = true;
  report.spellcheck = false;

  const tools = element('div','','line buttons');
  const copy = element('button');
  const refresh = element('button');
  const grant = element('button','','primary');
  grant.hidden = true;
  const feedback = element('small');
  feedback.setAttribute('role','status');
  tools.append(copy, refresh);
  box.append(status,grant,report,tools,feedback);
  let revision = 0;
  let check: Awaited<ReturnType<typeof access>> | undefined;
  async function draw(recheck = false) {
    if (!box.open) return;
    const token = ++revision;
    const [rights, data, session] = await Promise.all([
      recheck || !check ? access(true) : check, browser.storage.session.get('report'), browser.storage.session.get('wakes')
    ]);
    if (token !== revision) return;
    check = rights;
    grant.hidden = rights.host;
    status.textContent = translate(rights.issue) || tr('Права Firefox проверены. В отчёте нет имён и текста сообщений.','Permissions checked. Reports omit names and message text.');
    status.classList.toggle('warn', !!rights.issue);
    const log = data.report as Report | undefined;
    const lines = ['BurnTheTiktok v' + __BUILD__, translate(rights.summary)];
    if (rights.issue) lines.push(translate(rights.issue));
    if (log) {
      const start = new Date(log.started).toLocaleString(tr('ru-RU','en-GB'),{timeZoneName:'short'});
      lines.push('', 'v' + log.build + ' · ' + start, tr('Перезапуски фона во время задачи · ','Background restarts · ') + Number(session.wakes ?? 0),
        ...log.lines.map(translate));
    } else lines.push('', tr('Операций пока нет.','No activity yet.'));
    report.value = lines.join('\n');
    if (log && document.activeElement !== report) report.scrollTop = report.scrollHeight;
  }
  function unavailable() {
    status.textContent = tr('Не удалось прочитать разрешения или журнал. Проверь BurnTheTiktok в about:addons.','Cannot read permissions or report. Check BurnTheTiktok in about:addons.');
    status.classList.add('warn');
  }
  function update() { draw(true).catch(unavailable); }
  box.ontoggle = update;
  refresh.onclick = () => { feedback.textContent = ''; update(); };
  grant.onclick = async () => {
    try {
      const ok = await browser.permissions.request({origins:[origin]});
      feedback.textContent = ok ? tr('Доступ разрешён.','Access granted.') : tr('Разреши доступ к TikTok в about:addons.','Allow TikTok access in about:addons.');
    } catch { feedback.textContent = tr('Проверь доступ к TikTok в about:addons.','Check TikTok access in about:addons.'); }
    update();
  };
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(report.value);
      feedback.textContent = tr('Отчёт скопирован.','Report copied.');
    } catch {
      report.focus();
      report.select();
      feedback.textContent = tr('Нажми Ctrl+C, чтобы скопировать отчёт.','Press Ctrl+C to copy.');
    }
  };
  browser.storage.onChanged.addListener(changes => {
    if (changes.report || changes.wakes) draw().catch(unavailable);
  });
  browser.permissions.onAdded.addListener(update);
  browser.permissions.onRemoved.addListener(update);
  function languageChanged() {
    report.setAttribute('aria-label',tr('Журнал последней операции','Latest activity'));
    copy.textContent = tr('Скопировать отчёт','Copy report');
    refresh.textContent = tr('Проверить права','Check permissions');
    grant.textContent = tr('Разрешить доступ к TikTok','Allow TikTok access');
    feedback.textContent = '';
    update();
  }
  languageChanged();
  return languageChanged;
}
