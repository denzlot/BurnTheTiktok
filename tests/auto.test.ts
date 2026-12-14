import { describe, expect, it } from 'vitest';
import { dailyTask, localDate, markSent, messageFor, reserve, settings, validText, type Settings } from '../src/model';
import { resolveLanguage } from '../src/i18n';

const a = '0:1:101:201', b = '0:1:101:202';
const friends = [a,b].map((id,i)=>({id,name:'Friend '+i}));
const starting = ():Settings => ({build:'test',owner:'101',friends,auto:[a,b]});

describe('daily Auto', () => {
  it('starts disabled even after migration and never adds new contacts implicitly', () => {
    const saved = settings({build:'0.4.2',owner:'101',friends},'test');
    expect(dailyTask(saved)).toBeUndefined();
    saved.auto = [a];
    expect(dailyTask(saved)?.ids).toEqual([a]);
    expect(dailyTask(saved)).not.toHaveProperty('text');
    expect(reserve(saved,b,true)).toBe(false);
  });
  it('uses the last local message in both modes and never copies it into the session task', () => {
    const original = starting();
    expect(messageFor(original)).toBe('🔥');
    const message = 'Привет!  Good morning 🌊';
    const restored = settings(JSON.parse(JSON.stringify({...original,message})),'next');
    expect(messageFor(restored)).toBe(message);
    expect(dailyTask(restored)).toEqual({kind:'daily',owner:'101',ids:[a,b],date:localDate()});
    expect(settings({...restored,message:'🔥'},'next').message).toBeUndefined();
    expect(settings({...restored,owner:'',friends:[]},'next').message).toBeUndefined();
    for (const message of ['', ' ', '   ']) {
      const blank = settings({...original,message},'next');
      expect(messageFor(blank)).toBe('🔥');
      expect(dailyTask(blank)?.ids).toEqual([a,b]);
    }
    for (const message of ['bad\nline', 'x'.repeat(1001)]) {
      expect(dailyTask(settings({...original,message},'next'))).toBeUndefined();
    }
  });
  it('lights only verified recipients and clears their status on removal or day change', () => {
    const state = starting();
    const day = localDate();
    reserve(state,a,true,day);
    markSent(state,b,day);
    markSent(state,a,'1999-12-31');
    expect(state.streaks).toBeUndefined();
    markSent(state,a,day);
    markSent(state,a,day);
    reserve(state,b,false,day);
    expect(settings(state,'next').today).toEqual({date:day,ids:[a,b]});
    expect(settings(state,'next').streaks).toEqual({[a]:{date:day,days:1}});
    const reduced = settings({...state,friends:[friends[1]!],auto:[b]},'next');
    expect(reduced.today).toEqual({date:day,ids:[b]});
    expect(reduced.streaks).toBeUndefined();
    reserve(state,b,true,'2099-12-31');
    expect(state.today).toEqual({date:'2099-12-31',ids:[b]});
  });
  it('remembers manual sends and uncertain attempts across restart, never blocks another manual send', () => {
    const state = starting();
    expect(reserve(state,a,false)).toBe(true);
    const restored = settings(JSON.parse(JSON.stringify(state)),'new');
    expect(dailyTask(restored)?.ids).toEqual([b]);
    expect(reserve(restored,a,true)).toBe(false);
    expect(reserve(restored,b,true)).toBe(true);
    expect(reserve(restored,b,true)).toBe(false);
    expect(reserve(restored,b,false)).toBe(true);
    expect(restored.today?.ids).toEqual([a,b]);
    expect(dailyTask(restored)).toBeUndefined();
    delete restored.auto;
    expect(dailyTask(restored)).toBeUndefined();
    restored.auto = [a,b];
    expect(dailyTask(restored)).toBeUndefined();
  });
  it('preserves the Auto subset, override and current day from 0.5.0', () => {
    const saved: Settings = {...starting(),build:'0.5.0',auto:[a],language:'en'};
    reserve(saved,a,false);
    const upgraded = settings(saved,'0.5.1');
    expect(upgraded).toEqual({...saved,build:'0.5.1'});
    expect(dailyTask(upgraded)).toBeUndefined();
    expect(dailyTask(upgraded,'2099-01-01')?.ids).toEqual([a]);
  });
  it('rolls over at local midnight and never grows a history', () => {
    const state = starting();
    const day = localDate(new Date(2026,11,31,23,59));
    const next = localDate(new Date(2027,0,1,0,0));
    expect(day).toBe('2026-12-31');
    expect(next).toBe('2027-01-01');
    reserve(state,a,true,day);
    expect(dailyTask(state,day)?.ids).toEqual([b]);
    expect(dailyTask(state,next)?.ids).toEqual([a,b]);
    reserve(state,b,true,next);
    expect(state.today).toEqual({date:next,ids:[b]});
  });
  it('does not trust forged recipients or user input from storage', () => {
    expect(()=>settings({...starting(),auto:['0:1:101:203']},'x')).toThrow();
    expect(()=>settings({...starting(),auto:[a,a]},'x')).toThrow();
    const source = {...starting(),language:'de',text:'private',today:{date:localDate(),ids:[a,b,'foreign'],content:'private'}};
    const safe = settings(source as Settings,'x');
    expect(safe.language).toBeUndefined();
    expect(JSON.stringify(safe)).not.toMatch(/private|foreign/);
    expect(settings({...safe,today:{date:'2000-01-01',ids:[a]}},'x').today).toBeUndefined();
  });
});

it('accepts single-line Unicode plain text without accepting control characters or blank messages', () => {
  for (const value of ['🔥','Hello  🌊','سلام','<b>текст</b>', 'a'.repeat(1000)]) expect(validText(value)).toBe(true);
  for (const value of ['',null,false,{},' ','\u200B','\u200D','a\nb','\u0000','x'.repeat(1001),'\ud800'])
    expect(validText(value)).toBe(false);
});
it('uses the Firefox locale with a manual override and English fallback', () => {
  expect(resolveLanguage(undefined,'ru-RU')).toBe('ru');
  expect(resolveLanguage(undefined,'en-US')).toBe('en');
  expect(resolveLanguage(undefined,'fr')).toBe('en');
  expect(resolveLanguage('ru','en')).toBe('ru');
  expect(resolveLanguage('en','ru')).toBe('en');
});
