import { describe, expect, it } from 'vitest';
import { indicator, nextMidnight } from '../src/indicator';
import { markSent, reserve, type Settings } from '../src/model';

const today = '2026-12-31';
const alice = '0:1:101:201', bob = '0:1:101:202';
const initial = ():Settings => ({build:'test',owner:'101',friends:[{id:alice,name:'Alice'},{id:bob,name:'Bob'}],auto:[alice]});

describe('daily toolbar indicator', () => {
  it('distinguishes confirmed sends from attempts and counts all saved friends once', () => {
    const current = initial();
    reserve(current,alice,true,today);
    reserve(current,bob,false,today);
    expect(indicator(current,'ru',today)).toMatchObject({count:0,icon:'flame-idle.svg'});
    markSent(current,alice,today);
    expect(indicator(current,'ru',today)).toMatchObject({count:1,icon:'flame-partial.svg'});
    expect(indicator(current,'ru',today).title).toContain('1 из 2');
    current.language='en';
    expect(indicator(current,'ru',today).title).toContain('1 of 2');
    markSent(current,bob,today);
    expect(indicator(current,'ru',today)).toMatchObject({count:2,icon:'flame-chat.svg',small:'flame-small.svg'});
    reserve(current,bob,false,today);
    expect(indicator(current,'ru',today).count).toBe(2);
    expect(indicator(current,'ru','2027-01-01').count).toBe(0);
  });
  it('ignores removed and unknown contacts, with a neutral title before setup', () => {
    const current = initial();
    current.today = {date:today,ids:[alice],sent:[alice,'unknown']};
    current.friends.shift();
    expect(indicator(current,'ru',today).count).toBe(0);
    current.friends = [];
    expect(indicator(current,'en',today).title).toBe('BurnTheTiktok');
  });
  it('uses the next local midnight including across boundaries', () => {
    expect(nextMidnight(new Date(2026,11,31,23,59,59))).toBe(new Date(2027,0,1).getTime());
    expect(nextMidnight(new Date(2027,0,1))).toBe(new Date(2027,0,2).getTime());
  });
});
