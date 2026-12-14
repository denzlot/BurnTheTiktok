import { describe, it, expect } from 'vitest';
import { dailyTask, markSent, reserve, settings, streakFor, type Settings } from '../src/model';

const first = '0:1:101:201', second = '0:1:101:202';
const fresh = (): Settings => ({
  owner:'101',build:'test',friends:[{id:first,name:'One'},{id:second,name:'Two'}],auto:[first,second]
});
function send(current:Settings,id:string,date:string,automatic=false) {
  expect(reserve(current,id,automatic,date)).toBe(true);
  markSent(current,id,date);
}

describe('local consecutive days', () => {
  it('counts one day per friend including manual repeats, Auto and custom text', () => {
    const current=fresh();
    send(current,first,'2026-12-31');
    current.message='Hello!';
    send(current,first,'2026-12-31');
    expect(streakFor(current,first,'2026-12-31')?.days).toBe(1);
    expect(streakFor(current,second,'2026-12-31')).toBeUndefined();
    const next=settings(current,'test','2027-01-01');
    expect(streakFor(next,first,'2027-01-01')).toEqual({date:'2026-12-31',days:1});
    send(next,first,'2027-01-01',true);
    send(next,first,'2027-01-01');
    send(next,second,'2027-01-01');
    expect(next.streaks).toEqual({
      [first]:{date:'2027-01-01',days:2},[second]:{date:'2027-01-01',days:1}
    });
  });
  it('cannot advance on an attempt alone, resets only after a full missed day', () => {
    const current=fresh();
    send(current,first,'2026-03-07');
    reserve(current,first,true,'2026-03-08');
    expect(streakFor(current,first,'2026-03-08')?.days).toBe(1);
    expect(dailyTask(current,'2026-03-08')?.ids).toEqual([second]);
    expect(settings(current,'test','2026-03-09').streaks).toBeUndefined();
    send(current,first,'2026-03-09');
    expect(current.streaks?.[first]?.days).toBe(1);
    send(current,first,'2026-03-10');
    expect(current.streaks?.[first]?.days).toBe(2);
  });
  it('handles leap days, stale dates and deleted contacts without storing a history', () => {
    const current=fresh();
    for (const date of ['2028-02-28','2028-02-29','2028-03-01']) send(current,first,date);
    const saved=settings(current,'test','2028-03-01');
    expect(saved.streaks).toEqual({[first]:{date:'2028-03-01',days:3}});
    expect(settings(saved,'test','2028-02-29').streaks).toBeUndefined();
    expect(settings({...saved,friends:[saved.friends[1]!],auto:[second]},'test','2028-03-01').streaks).toBeUndefined();
    expect(settings({...saved,owner:'',friends:[]},'test','2028-03-01').streaks).toBeUndefined();
  });
  it('migrates only verified, reserved 0.8 friends from today or yesterday', () => {
    const previous={...fresh(),build:'0.8.0',today:{date:'2026-12-14',ids:[first],sent:[first,second,'unknown']}};
    const upgraded=settings(previous,'test','2026-12-14');
    expect(upgraded.today).toEqual({date:'2026-12-14',ids:[first]});
    expect(upgraded.streaks).toEqual({[first]:{days:1,date:'2026-12-14'}});
    expect(settings(previous,'test','2026-12-15').streaks).toEqual(upgraded.streaks);
    expect(settings(previous,'test','2026-12-16').streaks).toBeUndefined();
  });
  it('only carries over safe counts and dates',()=>{
    for (const days of [0,-1,1.1,NaN,Infinity]) {
      const current={...fresh(),streaks:{[first]:{date:'2026-12-14',days}}};
      expect(settings(current,'test','2026-12-14').streaks).toBeUndefined();
    }
  });
});
