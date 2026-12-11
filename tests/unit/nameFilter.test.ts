import { describe, it, expect } from 'vitest';
import { nameProblem, nameWords, normalizeText, publicName } from '../../src/moderation/nameFilter';

describe('name filter', () => {
  it('normalizes case, Turkish letters, accents and look-alikes', () => {
    expect(normalizeText('İŞĞÜÖÇ ı')).toBe('isguoc i');
    expect(normalizeText('Ré$ume 4ll')).toBe('resume all');
    expect(nameWords('s i k  Kral')).toEqual(['sik', 'kral']);
    expect(nameWords('Siiik')).toEqual(['siiik']);
  });
  it('flags offensive names through common disguises', () => {
    for (const n of ['orospu', 'OROSPU çocuğu', '0r0spu', 'or.os.pu', 'Siktir', 'S1KT1R', 'siiiiktir git', 'amk', 'A.M.K', 'Fuck', 'f.u.c.k', 'FuCkEr99', 'ShitHead', 'b1tch', 'motherfucker', 'dalyarak', 'p1ç', 'Yavşak', 'yavsak', 'nigga', 's i k', 'Heil Hitler', 'xXpussyXx', 'sik', 'göt', 'g0t', 'pezevenk', 'KKK', 'boooobs', 'Yarrrrak', 'asssss', 'Fuuuuck'])
      expect(nameProblem(n), n).toBe('offensive');
  });
  it('allows ordinary names that contain a short blocked word inside', () => {
    for (const n of ['Işık', 'Musiki', 'Amina', 'Ameliyat', 'Scunthorpe', 'Cockburn', 'Fukuoka', 'Torpedo', 'Sayarak', 'Kasaba', 'Gökalp', 'Assassin', 'Classic', 'Dickens', 'Sussex', 'Hancock', 'Sikke', 'Ananas', 'Kemal', 'Göktürk', 'Grandmaster', 'Hasan', 'Sultan Ahmet', 'Mehmet 1453', 'Pita', 'Bob', 'Ahmet K', 'Gök Han', 'Niger', 'Nigeria', 'Silik', 'As Roma', 'Pis Yedili', 'Hassan', 'Basilik'])
      expect(nameProblem(n), n).toBeNull();
  });
  it('keeps staff names for the staff', () => {
    expect(nameProblem('Admin')).toBe('reserved');
    expect(nameProblem('Yönetici')).toBe('reserved');
    expect(nameProblem('M0derator')).toBe('reserved');
    expect(nameProblem('Chess Civ')).toBe('reserved');
    expect(nameProblem('Admiral')).toBeNull();
  });
  it('masks a flagged name for display', () => {
    expect(publicName('fuck you', 'Player')).toBe('Player');
    expect(publicName('Elif', 'Player')).toBe('Elif');
  });
});
