import { localDate, type Settings } from './model';
import { resolveLanguage } from './i18n';

export const rollover = 'daily-icon';

export function nextMidnight(now = new Date()) {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime();
}

// The saved friends are the stable selection. Attempts and the Auto subset
// must never count as confirmed sends or change the denominator.
export function indicator(current: Settings, ui: string, date = localDate()) {
  const total = current.friends.length;
  const count = current.friends.filter(friend => current.streaks?.[friend.id]?.date === date).length;
  const status = !total || count === total ? 'full' : count ? 'partial' : 'idle';
  const en = resolveLanguage(current.language, ui) === 'en';
  const title = 'BurnTheTiktok' + (!total ? '' : en ?
    ' · Sent today to ' + count + ' of ' + total :
    ' · Отправлено сегодня · ' + count + ' из ' + total);
  const icon = status === 'full' ? 'flame-chat.svg' : 'flame-' + status + '.svg';
  return {count, icon, title, small:status === 'full' ? 'flame-small.svg' : icon};
}
