import { parseStringParam } from './params';

describe('parseStringParam', () => {
  it('retourne un paramètre simple', () => {
    expect(parseStringParam('VER', 'team name')).toBe('VER');
  });

  it('refuse un tableau de paramètres', () => {
    expect(() => parseStringParam(['VER'], 'team name')).toThrow('Invalid team name');
  });
});
