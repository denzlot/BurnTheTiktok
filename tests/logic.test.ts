import { describe, expect, it } from 'vitest';
import { asInbox } from '../src/dom';
import { FIRE, settings, identifyOwner, participants, validateFriends, type Chat } from '../src/model';

const friends = Array.from({length:6}, (_, i): Chat => ({
  id: '0:1:101:' + (200+i), name: 'Тёзки'
}));
const inbox = asInbox(friends);
const ids = friends.map(f => f.id);
describe('Чаты', () => {
  it('оставляет только друзей, удаляет шаблоны, прошлые статусы и лишние поля', () => {
    const old = {build:'0.3.0',owner:inbox.owner,entries:{},notice:'error',
      friends:friends.slice(0,3).map(f=>({...f,text:'Приватный текст',other:123}))};
    expect(settings(old,'new')).toEqual({owner:inbox.owner,build:'new',friends:friends.slice(0,3)});
    expect(FIRE).toBe('🔥');
  });
  it('распознаёт общий аккаунт независимо от порядка чисел', () => {
    expect(identifyOwner(['0:1:10:20','0:1:20:30'])).toBe('20');
    expect(identifyOwner(['0:1:10:20'])).toBeUndefined();
    expect(identifyOwner(['0:1:10:20','0:1:12:34'])).toBeUndefined();
  });
  it('сверяет единственный чат по своему профилю или диалогу с собой', () => {
    const only = friends.slice(0,1);
    const fallback = asInbox(only, undefined, '@me');
    expect(fallback.owner).toBe('@me');
    expect(validateFriends(ids.slice(0,1), fallback)).toEqual(only);
    expect(asInbox(friends,undefined,'@me','@me').owner).toBe('@me');
    expect(asInbox(only,'101').owner).toBe('101');
    expect(() => asInbox(only,'333')).toThrow();
  });
  it('не принимает группы, повторы, чужой аккаунт и произвольный текст', () => {
    expect(participants('123456789012345')).toEqual([]);
    expect(participants('0:1:123:123')).toEqual([]);
    expect(() => asInbox([friends[0]!])).toThrow();
    expect(() => validateFriends([ids[0]!,ids[0]!],inbox)).toThrow();
    expect(() => validateFriends([ids[0]!],{...inbox, owner:'999'})).toThrow();
    expect(() => validateFriends(['Привет'],inbox)).toThrow();
    expect(() => validateFriends(ids,inbox)).toThrow();
    expect(validateFriends(ids.slice(0,5),inbox)).toEqual(friends.slice(0,5));
  });
});
