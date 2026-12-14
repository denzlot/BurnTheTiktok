const site = new URL(__ORIGIN__);
export const origin = site.protocol + '//' + site.hostname + '/*';

export async function access(diagnostics = false) {
  const [host, granted, browserInfo] = await Promise.all([
    browser.permissions.contains({ origins: [origin] }),
    browser.permissions.getAll() as Promise<{permissions?: string[]; data_collection?: string[]}>,
    diagnostics ? browser.runtime.getBrowserInfo() : undefined
  ]);
  const missing = ['storage','scripting','tabHide','alarms'].filter(p => !granted.permissions?.includes(p));
  const consent = granted.data_collection?.includes('personalCommunications');
  const issue = !host ? 'F01 · Нет доступа к сайту. Разреши его в разделе «Диагностика».' :
    missing.length ? 'F02 · Нет разрешений Firefox для ' + missing.join(', ') + '.' :
    !navigator.onLine ? 'F03 · Firefox работает без сети.' :
    browser.extension.inIncognitoContext ? 'F04 · Используй обычное окно Firefox.' :
    consent === false ? 'F05 · В Firefox нет разрешения на личные сообщения.' : '';
  const summary = !browserInfo ? '' : [
    'Firefox ' + browserInfo.version + ' · ' + (browser.extension.inIncognitoContext ? 'приватное окно' : 'обычное окно'),
    'Доступ к TikTok · ' + (host ? 'есть' : 'нет'),
    'Права расширения · ' + (missing.length ? 'нет ' + missing.join(', ') : 'есть'),
    'Личные сообщения · ' + (consent === undefined ? 'браузер не сообщил' : consent ? 'разрешены' : 'нет согласия'),
    'Сеть · ' + (navigator.onLine ? 'включена' : 'отключена')
  ].join('\n');
  return {host, issue, summary};
}
