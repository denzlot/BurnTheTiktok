export type Chat = { id: string; name: string; handle?: string };
export type Inbox = { owner: string; chats: Chat[] };
export type Entry = { status: 'sent' | 'accepted' | 'unknown' | 'error'; detail?: string };
export type Language = 'ru' | 'en';
export type Settings = {
  build: string; owner: string; friends: Chat[];
  language?: Language;
  auto?: string[];
  message?: string;
  today?: { date: string; ids: string[]; sent?: string[] }; // sent is read only for migration from 0.8
  streaks?: Record<string, {date:string; days:number}>;
};
export type Outcome = { entries: Record<string, Entry>; notice: string };
export type State = Settings & Outcome;
export type Job = { title: string; windowId: number; index?: number; total?: number; recipient?: string; tabId?: number; runnerId: number; started: number; updated: number; done?: boolean };
type Manual = { kind:'fire'; ids:string[]; owner:string };
export type Task = { kind:'discover' } | Manual | { kind:'daily'; ids:string[]; owner:string; date:string };
export type View = { state: State; busy?: Job; inbox?: Inbox };
export type Request = (Manual & {text:string}) | {kind:'discover'} |
  {kind:'message'; owner:string; text:string} | {kind:'auto'; owner:string; ids:string[]; text:string} |
  {kind:'language'; value:Language} | { kind: 'view' | 'login' | 'reset' } | { kind: 'save'; ids: string[]; owner: string };
export type Response = { ok: true; view?: View } | { ok: false; error: string };
export type Command =
  | { op: 'version' }
  | { op: 'discover'; owner: string }
  | { op: 'prepare'; owner: string; friend: Chat }
  | { op: 'commit'; id: string; text:string; date?:string };
export type Result =
  | { kind: 'version'; value: string }
  | { kind: 'inbox'; inbox: Inbox }
  | { kind: 'ready' }
  | { kind: 'sent' | 'accepted'; diagnostic: string }
  | { kind: 'failure'; reason: string; fatal?: boolean; uncertain?: boolean; incomplete?: boolean; diagnostic?: string };

export const FIRE = '🔥';
export const LIMIT = 5;
export const MAX_TEXT = 1000;

export function validText(value: unknown): value is string {
  return typeof value === 'string' && value.length <= MAX_TEXT &&
    /[^\s\p{Cf}\uFE0E\uFE0F]/u.test(value) && !/[\p{Cc}\p{Cs}\u2028\u2029]/u.test(value);
}

// A blank composer and a fresh installation have the same default.
export function messageFor({message}: Pick<Settings,'message'>): string {
  if (message === undefined || (typeof message === 'string' && !message.trim())) return FIRE;
  return validText(message) ? message : '';
}

export function localDate(now = new Date()) {
  const part = (n: number) => String(n).padStart(2,'0');
  return now.getFullYear() + '-' + part(now.getMonth()+1) + '-' + part(now.getDate());
}

export function dailyTask(current: Settings, date = localDate()): Extract<Task,{kind:'daily'}> | undefined {
  if (!current.owner || !current.auto?.length || !messageFor(current)) return;
  const done = current.today?.date === date ? current.today.ids : [];
  const ids = current.auto.filter(id => !done.includes(id));
  if (ids.length) return {kind:'daily',owner:current.owner,ids,date};
}

// A crash between dispatch and acknowledgment is indistinguishable from success.
// Reserve before dispatch and permit repeats only by a new manual command.
export function reserve(current: Settings, id: string, automatic: boolean, date = localDate()) {
  const ids = current.today?.date === date ? current.today.ids : [];
  if (automatic && (!current.auto?.includes(id) || ids.includes(id))) return false;
  if (!ids.includes(id)) {
    if (current.today?.date === date) current.today.ids.push(id);
    else current.today = {date,ids:[id]};
  }
  return true;
}

// Shift the calendar label, never the local clock (a DST day need not be 24 hours).
function yesterday(date: string) {
  const d = new Date(date + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0,10);
}

// One last confirmed day and a length per saved chat. Yesterday remains
// extendable until local midnight, even when today's first attempt failed.
export function streakFor(current: Settings, id: string, date = localDate()) {
  const last = current.streaks?.[id];
  if (!last || !Number.isSafeInteger(last.days) || last.days < 1 ||
      (last.date !== date && last.date !== yesterday(date))) return undefined;
  return last;
}

export function markSent(current: Settings, id: string, date: string) {
  const today = current.today;
  if (!today || today.date !== date || !today.ids.includes(id)) return;
  const last = streakFor(current,id,date);
  if (last?.date === date) return false;
  (current.streaks ??= {})[id] = {date,days:(last?.days ?? 0) + 1};
  return true;
}

export function participants(id: string) {
  const match = /^0:1:(\d{1,32}):(\d{1,32})$/.exec(id);
  return match && match[1] !== match[2] ? [match[1]!, match[2]!] : [];
}

export function peer(id: string, owner: string) {
  const pair = participants(id);
  if (pair.length && /^@[\w.]+$/.test(owner)) return pair.sort().join('·');
  if (!pair.includes(owner)) throw new InvalidSelection('Не удалось подтвердить аккаунт.');
  return pair.find(x => x !== owner)!;
}

export function identifyOwner(ids: string[]): string | undefined {
  const pairs = ids.map(participants).filter(p => p.length);
  const candidates = pairs[0]?.filter(uid => pairs.every(p => p.includes(uid)));
  return candidates?.length === 1 ? candidates[0] : undefined;
}


function contact({id,name,handle}: Chat): Chat {
  return handle ? {id,name,handle} : {id,name};
}

// Whitelist fields on every write, including upgrades from versions with text templates.
export function settings(source: Settings | undefined, build: string, date = localDate()): Settings {
  const result: Settings = {build,owner:'',friends:[]};
  if (source?.language === 'ru' || source?.language === 'en') result.language = source.language;
  if (!source?.owner || !Array.isArray(source.friends) || !source.friends.length) return result;
  const {owner,friends} = source;
  const inbox = {owner,chats:friends};
  result.friends = validateFriends(friends.map(f => f.id),inbox);
  result.owner = owner;
  const message = messageFor(source);
  if (message && message !== FIRE) result.message = message;
  if (message && Array.isArray(source.auto) && source.auto.length) {
    // Never silently expand a saved selection or enable Auto during migration.
    result.auto = validateFriends(source.auto,inbox).map(c => c.id);
  }
  const prior = source.today;
  if (prior?.date === date && Array.isArray(prior.ids)) {
    const ids = result.friends.map(c=>c.id).filter(id=>prior.ids.includes(id));
    if (ids.length) result.today = {date,ids};
  }
  for (const {id} of result.friends) {
    const last = streakFor(source,id,date);
    if (last) (result.streaks ??= {})[id] = {date:last.date,days:last.days};
    else if (Array.isArray(prior?.sent) && prior.sent.includes(id) &&
      Array.isArray(prior.ids) && prior.ids.includes(id) && (prior.date === date || prior.date === yesterday(date))) {
      (result.streaks ??= {})[id] = {date:prior.date,days:1};
    }
  }
  return result;
}

// Contact selection carries only identifiers. Names always come from the trusted list.
export class InvalidSelection extends Error {}
export function validateFriends(ids: string[], inbox: Inbox): Chat[] {
  if (!Array.isArray(ids) || !ids.length || ids.length > LIMIT)
    throw new InvalidSelection('Выбери от одного до пяти друзей');
  const used = new Set<string>();
  return ids.map(id => {
    const chat = inbox.chats.find(c => c.id === id);
    if (!chat) throw new InvalidSelection('Список изменился. Обнови чаты');
    const uid = peer(id, inbox.owner);
    if (used.has(uid)) throw new InvalidSelection('Получатель повторяется');
    used.add(uid);
    return contact(chat);
  });
}
