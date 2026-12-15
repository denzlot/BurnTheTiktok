import type { Language } from './model';

export function resolveLanguage(choice: Language | undefined, ui: string) {
  return choice ?? (/^ru(-|$)/i.test(ui) ? 'ru' : 'en');
}

let english = false;
export const tr = (ru:string, en:string) => english ? en : ru;

// New profiles start in the language selected from the Firefox UI.
// Only translate our own fixed markup. User names and messages are never keys.
const original = new WeakMap<HTMLElement,string>();
export function localize(choice?: Language) {
  const language = resolveLanguage(choice,browser.i18n.getUILanguage());
  english = language === 'en';
  document.documentElement.lang = language;
  for (const el of document.querySelectorAll<HTMLElement>('[data-en]')) {
    if (!original.has(el)) original.set(el,el.textContent ?? '');
    el.textContent = tr(original.get(el)!,el.dataset.en!);
  }
  for (const el of document.querySelectorAll<HTMLElement>('[data-label]')) {
    const [ru,en] = el.dataset.label!.split('|');
    const label = tr(ru!,en!);
    el.setAttribute('aria-label',label);
    if (el.hasAttribute('title')) el.title = label;
    if (el instanceof HTMLInputElement && el.type === 'search') el.placeholder = label;
  }
}

// Keep stage codes stable in both languages and render the latest report
// in the selected language even when it changed after the job.
const phrases: Record<string,string> = {
  "F01 · Нет доступа к сайту. Разреши его в разделе «Диагностика».": "F01 · Grant site access under Diagnostics.",
  "F02 · Нет разрешений Firefox для ": "F02 · Missing Firefox permissions for ",
  "F03 · Firefox работает без сети.": "F03 · Firefox is offline.",
  "F04 · Используй обычное окно Firefox.": "F04 · Use a regular Firefox window.",
  "F05 · В Firefox нет разрешения на личные сообщения.": "F05 · Firefox has not granted access to personal communications.",
  "приватное окно": "private window",
  "обычное окно": "regular window",
  "Доступ к TikTok · ": "TikTok access · ",
  "есть": "granted",
  "нет": "missing",
  "Права расширения · ": "Extension permissions · ",
  "нет ": "missing ",
  "Личные сообщения · ": "Personal communications · ",
  "браузер не сообщил": "not reported",
  "разрешены": "allowed",
  "нет согласия": "no consent",
  "Сеть · ": "Network · ",
  "включена": "online",
  "отключена": "offline",
  "F32 · Сессия расширения завершилась. См. последний этап в диагностике.": "F32 · Session ended. Check the last step in Diagnostics.",
  "F30 · Незавершённая задача старой версии остановлена.": "F30 · Stopped an incomplete task from an older version.",
  "F33 · Служебная страница не ответила за 110 с.": "F33 · The task page did not respond for 110 seconds.",
  "F34 · Firefox выгрузил служебную страницу.": "F34 · Firefox discarded the task page.",
  "F31 · Служебная страница закрылась до завершения.": "F31 · The task page closed before completion.",
  "Сменился аккаунт. Открой окно заново": "Account changed. Reopen the popup",
  "Проверь текст сообщения.": "Check your message.",
  "Загрузка списка": "Loading chats",
  "Авто": "Auto",
  "Ручная отправка": "Manual send",
  "A02 · Разрешения проверены. Создаю служебную страницу": "A02 · Permissions checked. Creating the task page",
  "F06 · Firefox не разрешил скрыть служебную страницу.": "F06 · Firefox could not hide the task page.",
  "A03 · Запускаю задачу": "A03 · Starting task",
  "Дождись завершения текущей операции.": "Wait for the current task to finish.",
  "Обнови список друзей.": "Refresh the list of friends.",
  "Недоступная команда": "Command unavailable",
  "F21 · Служебная вкладка закрыта.": "F21 · Task tab closed.",
  "F22 · Пропала связь со страницей сообщений. Проверь вход и доступ к сайту.": "F22 · Lost connection to Messages. Check sign-in and site access.",
  "F23 · Firefox запретил действие. Проверь разрешения.": "F23 · Blocked by Firefox. Check permissions.",
  "F24 · Ошибка хранилища Firefox.": "F24 · Firefox storage error.",
  "F25 · Операция не выполнена. См. последний этап в диагностике.": "F25 · Task failed. Check the last step in Diagnostics.",
  "Не удалось подтвердить аккаунт.": "Could not verify the account.",
  "Выбери от одного до пяти друзей": "Choose one to five friends",
  "Список изменился. Обнови чаты": "List changed. Reload chats",
  "Получатель повторяется": "Duplicate recipient",
  "F22 · Нет связи со служебной страницей.": "F22 · Cannot reach the task page.",
  "Нужен вход в TikTok. Открой настройки расширения.": "Sign in to TikTok from the extension settings.",
  "TikTok запрашивает проверку. Пройди её в браузере.": "Complete the TikTok verification in your browser.",
  "Нет подключения к сети.": "No network connection.",
  "Служебная вкладка стала видимой. Отправка остановлена.": "Task tab became visible. Sending stopped.",
  "A10 · Не загрузился список чатов": "A10 · Chat list did not load",
  "A11 · Не загрузились данные личных чатов": "A11 · Direct chats did not load",
  "A12 · Не загрузился профиль TikTok": "A12 · TikTok profile did not load",
  "A13 · Для проверки аккаунта виден только один личный чат": "A13 · Only one chat is available to verify the account",
  "A14 · Данные аккаунта в списке чатов расходятся": "A14 · Inconsistent account details in chat list",
  "Сменился аккаунт TikTok. Отправка отменена.": "TikTok account changed. Send canceled.",
  "D1 · Диалог не найден. Обнови список.": "D1 · Chat missing. Reload chats.",
  "D4 · Диалог переименован. Обнови список.": "D4 · Chat renamed. Reload chats.",
  "D6 · Не удалось однозначно различить одинаковые имена.": "D6 · Cannot distinguish identical names.",
  "D8 · Не загрузилась панель диалога": "D8 · Chat pane did not load",
  "D9 · Нет поля для ввода": "D9 · Missing message field",
  "D11 · Диалог ещё загружается": "D11 · Chat still loading",
  "D10 · Ещё открыт предыдущий диалог": "D10 · Previous chat still open",
  "Сменился открытый чат.": "Active chat changed.",
  "D9 · Не удалось проверить редактор": "D9 · Cannot verify the editor",
  "В чате есть черновик. Он сохранён": "Chat contains a draft. It was left intact",
  "Нет подтверждённого адресата.": "No verified recipient.",
  "День изменился. Открой окно заново.": "Date changed. Reopen the popup.",
  "Сменился диалог или редактор": "Chat or editor changed",
  "В чате есть черновик": "Chat contains a draft",
  "Редактор не принял текст. Отправки не было": "The editor did not accept the text. Nothing was sent",
  "Содержимое редактора изменилось": "Editor contents changed",
  " мс · ": " ms · ",
  "поле очищено": "field cleared",
  "поле не очищено": "field not cleared",
  " · было ожидание": " · pending observed",
  " · был значок": " · icon observed",
  "Сменился диалог после отправки": "Chat changed after sending",
  "Нет окончательного ответа от TikTok": "No final response from TikTok",
  "TikTok отклонил новое сообщение": "TikTok rejected the new message",
  "TikTok не подтвердил отправку. Возможен дубль": "Send unconfirmed. Resending may create a duplicate",
  "Нет подтверждения от TikTok. Повторный клик может создать дубль": "No confirmation from TikTok. Resending may create a duplicate",
  "Изменилась страница TikTok.": "TikTok page changed.",
  "Пока нет личных чатов": "No direct chats available",
  "Профиль ещё не загружен": "Profile still loading",
  "Не вижу профиль или достаточно личных чатов для проверки аккаунта.": "Not enough data to verify your TikTok account.",
  "D1 · Чат исчез из списка": "D1 · Chat disappeared",
  "D2 · Панель другого чата": "D2 · Wrong chat pane",
  "D3 · TikTok не выделил нужный чат": "D3 · TikTok did not select the requested chat",
  "D4 · Изменилось имя в списке": "D4 · Name in list changed",
  "D5 · Не совпадает @ник": "D5 · Username mismatch",
  "D6 · Одинаковые имена без подтверждения": "D6 · Unverified identical names",
  "D7 · Не совпадает заголовок чата": "D7 · Chat title mismatch",
  "T10 · Не открылась страница сообщений. Проверь вход в обычном окне Firefox.": "T10 · Cannot open Messages. Check sign-in in a regular Firefox window.",
  "S04 · Кнопка нажата": "S04 · Click dispatched",
  "F11 · Firefox выгрузил вкладку TikTok.": "F11 · Firefox discarded the TikTok tab.",
  "Служебная вкладка открыта. Операция остановлена.": "Task tab visible. Task stopped.",
  "Нужна проверка TikTok. Открой настройки.": "TikTok verification required. Open settings.",
  "TikTok не загрузился. Проверь соединение и вход.": "TikTok did not load. Check connection and sign-in.",
  "T01 · Создаю вкладку сообщений": "T01 · Creating Messages tab",
  "F01 · Доступ к сайту отозван. Проверь разрешения Firefox.": "F01 · Site access revoked. Check Firefox permissions.",
  "T02 · Скрываю вкладку TikTok": "T02 · Hiding TikTok tab",
  "Firefox не разрешил скрыть вкладку.": "Firefox could not hide the tab.",
  "T03 · Загружаю страницу сообщений": "T03 · Loading Messages",
  "T04 · Подключаюсь к странице сообщений": "T04 · Connecting to Messages",
  "T07 · Нет доступа к загруженной странице. Проверь сеть, вход и блокировки сайта.": "T07 · Page inaccessible. Check your connection, sign-in and site blockers.",
  "Версии скриптов различаются. Обнови BurnTheTiktok в about:debugging.": "Version mismatch. Reload BurnTheTiktok in about:debugging.",
  "T05 · Связь со страницей установлена": "T05 · Connected to Messages",
  "TikTok долго не отвечает. Операция остановлена.": "TikTok timed out. Task stopped.",
  "T08 · Связь прервалась. Подключаюсь заново": "T08 · Connection lost. Reconnecting",
  "T09 · Страница сообщений постоянно перезагружается или не отвечает. Проверь её в Firefox.": "T09 · Messages keeps reloading or is not responding. Check it in Firefox.",
  "T11 · Жду готовности списка чатов": "T11 · Waiting for the chat list",
  "S06 · Ответ потерян во время отправки. Перед повтором проверь чат.": "S06 · No reply during send. Check the chat before trying again.",
  ". Обновляю список один раз": ". Reloading list once",
  "Загружаю список личных чатов…": "Loading direct chats…",
  "Не удалось получить список друзей.": "Could not load friends.",
  "Сменился аккаунт TikTok. Вернись в прежний аккаунт или сбрось настройки.": "TikTok account changed. Switch back or reset your selection.",
  "T06 · Список чатов загружен": "T06 · Chats loaded",
  "Сменился аккаунт": "Account changed",
  "Авто остановлено. Проверь дату и список получателей.": "Auto stopped. Check date and recipients.",
  "C01 · Открываю диалог": "C01 · Opening chat",
  "Операция прервалась. Возможна повторная отправка": "Task interrupted. Resending may create a duplicate",
  "S01 · Отправляю сообщение": "S01 · Sending message",
  "F36 · Задача уже остановлена": "F36 · Task already stopped",
  "R03 · Появилось исходящее": "R03 · Outgoing message appeared",
  "R06 · Поле очистилось, статус доставки неизвестен": "R06 · Field cleared, delivery unknown",
  "Неизвестный ответ вкладки": "Unexpected tab response",
  "F35 · Задача устарела.": "F35 · Expired task.",
  "F07 · Служебная страница не скрыта.": "F07 · Task page is visible.",
  "A04 · Задача запущена": "A04 · Task started",
  "Готово": "Done",
  "Нет связи с расширением.": "Cannot reach the extension.",
  "Операция прервана.": "Task interrupted.",
  "Перезапусти расширение.": "Restart the extension."
};
const keys = Object.keys(phrases).sort((a,b)=>b.length-a.length);
export function translate(line: string) {
  if (!english) return line;
  for (const key of keys) {
    if (line.includes(key)) line = line.replaceAll(key,phrases[key]!);
  }
  return line;
}
