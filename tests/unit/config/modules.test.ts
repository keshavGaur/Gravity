import {
  MODULE_MAP,
  MODULES,
  getSubmodules,
  isKnownModule,
  normalizeModuleName,
} from '../../../src/config/modules';

describe('module map', () => {
  it('contains every configured module with its submodules', () => {
    expect(MODULE_MAP.size).toBe(Object.keys(MODULES).length);
    expect([...(MODULE_MAP.get('recruit') ?? [])]).toEqual([...MODULES.recruit]);
  });

  it('normalizes names', () => {
    expect(normalizeModuleName('  Recruit ')).toBe('recruit');
  });

  it('checks modules case-insensitively', () => {
    expect(isKnownModule('RECRUIT')).toBe(true);
    expect(isKnownModule('unknown')).toBe(false);
  });

  it('returns submodules for a module', () => {
    expect(getSubmodules('Work_Life')?.has('feed')).toBe(true);
    expect(getSubmodules('nope')).toBeUndefined();
  });
});
