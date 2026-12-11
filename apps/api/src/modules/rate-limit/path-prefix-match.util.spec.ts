import { matchEndpointPathPrefix } from './path-prefix-match.util';

describe('matchEndpointPathPrefix', () => {
  it('matches exact path and nested segments', () => {
    expect(matchEndpointPathPrefix('/users', '/users')).toBe(true);
    expect(matchEndpointPathPrefix('/users/123', '/users')).toBe(true);
    expect(matchEndpointPathPrefix('/users/123/profile', '/users')).toBe(true);
  });

  it('does not match adjacent path names without a segment boundary', () => {
    expect(matchEndpointPathPrefix('/users-admin', '/users')).toBe(false);
    expect(matchEndpointPathPrefix('/apiv2', '/api')).toBe(false);
    expect(matchEndpointPathPrefix('/api_v2', '/api')).toBe(false);
  });

  it('treats root prefix as match-all', () => {
    expect(matchEndpointPathPrefix('/anything', '/')).toBe(true);
    expect(matchEndpointPathPrefix('/', '/')).toBe(true);
  });

  it('ignores trailing slashes on prefix and path', () => {
    expect(matchEndpointPathPrefix('/users/', '/users')).toBe(true);
    expect(matchEndpointPathPrefix('/users/1', '/users/')).toBe(true);
  });
});
