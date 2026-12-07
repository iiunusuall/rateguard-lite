import { MULTI_WINDOW_LUA } from './multi-window.lua';

describe('MULTI_WINDOW_LUA', () => {
  it('exports a non-empty Lua script with check-then-incr semantics', () => {
    expect(MULTI_WINDOW_LUA).toContain('INCR');
    expect(MULTI_WINDOW_LUA).toContain('EXPIRE');
    expect(MULTI_WINDOW_LUA).toContain('return out');
  });
});
