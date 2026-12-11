import {
  GatewayEndpointPathError,
  gatewayPathSuffixFromParam,
  isGatewayRequestPath,
  normalizeEndpointPath,
  resolveEndpointPathForRequest,
} from './gateway-endpoint-path.util';

describe('gateway-endpoint-path.util', () => {
  describe('normalizeEndpointPath', () => {
    it('strips query strings and collapses slashes', () => {
      expect(normalizeEndpointPath('/users//123?x=1')).toBe('/users/123');
      expect(normalizeEndpointPath('foo/bar#frag')).toBe('/foo/bar');
    });

    it('defaults empty input to root', () => {
      expect(normalizeEndpointPath('')).toBe('/');
      expect(normalizeEndpointPath('   ')).toBe('/');
    });
  });

  describe('isGatewayRequestPath', () => {
    it('detects gateway mount paths only', () => {
      expect(isGatewayRequestPath('/v1/gateway')).toBe(true);
      expect(isGatewayRequestPath('/v1/gateway/acme')).toBe(true);
      expect(isGatewayRequestPath('/v1/gateway/acme/users')).toBe(true);
      expect(isGatewayRequestPath('/v1/protected')).toBe(false);
      expect(isGatewayRequestPath('/v1/gateways/x')).toBe(false);
    });
  });

  describe('gatewayPathSuffixFromParam', () => {
    it('joins Nest path arrays like GatewayController', () => {
      expect(gatewayPathSuffixFromParam(['users', '123'])).toBe('users/123');
      expect(gatewayPathSuffixFromParam('users/123')).toBe('users/123');
      expect(gatewayPathSuffixFromParam(undefined)).toBe('');
    });
  });

  describe('resolveEndpointPathForRequest', () => {
    it('returns proxied suffix for nested gateway routes (exact)', () => {
      expect(
        resolveEndpointPathForRequest({
          requestPath: '/v1/gateway/acme/users/123',
          upstreamSlug: 'acme',
          pathParam: 'users/123',
        }),
      ).toBe('/users/123');
    });

    it('returns root for gateway slug-only routes', () => {
      expect(
        resolveEndpointPathForRequest({
          requestPath: '/v1/gateway/acme',
          upstreamSlug: 'acme',
        }),
      ).toBe('/');
    });

    it('excludes gateway prefix and slug from matching path', () => {
      const path = resolveEndpointPathForRequest({
        requestPath: '/v1/gateway/billing-api/v2/invoices',
        upstreamSlug: 'billing-api',
        pathParam: 'v2/invoices',
      });
      expect(path).toBe('/v2/invoices');
      expect(path).not.toContain('gateway');
      expect(path).not.toContain('billing-api');
    });

    it('matches prefix rules against nested proxied paths', () => {
      const path = resolveEndpointPathForRequest({
        requestPath: '/v1/gateway/acme/users/123',
        upstreamSlug: 'acme',
        pathParam: 'users/123',
      });
      expect(path.startsWith('/users')).toBe(true);
      expect(path.startsWith('/v1/gateway')).toBe(false);
    });

    it('is independent of upstream slug value', () => {
      const a = resolveEndpointPathForRequest({
        requestPath: '/v1/gateway/alpha/users/1',
        upstreamSlug: 'alpha',
        pathParam: 'users/1',
      });
      const b = resolveEndpointPathForRequest({
        requestPath: '/v1/gateway/beta/users/1',
        upstreamSlug: 'beta',
        pathParam: 'users/1',
      });
      expect(a).toBe('/users/1');
      expect(b).toBe('/users/1');
    });

    it('handles nested paths and root', () => {
      expect(
        resolveEndpointPathForRequest({
          requestPath: '/v1/gateway/acme/a/b/c',
          upstreamSlug: 'acme',
          pathParam: ['a', 'b', 'c'],
        }),
      ).toBe('/a/b/c');
      expect(
        resolveEndpointPathForRequest({
          requestPath: '/v1/gateway/acme',
          upstreamSlug: 'acme',
          pathParam: undefined,
        }),
      ).toBe('/');
    });

    it('excludes query strings from the endpoint path', () => {
      expect(
        resolveEndpointPathForRequest({
          requestPath: '/v1/gateway/acme/users/1?token=secret',
          upstreamSlug: 'acme',
          pathParam: 'users/1',
        }),
      ).toBe('/users/1');
    });

    it('rejects literal and encoded dot-segments (no silent rewrite)', () => {
      expect(() =>
        resolveEndpointPathForRequest({
          requestPath: '/v1/gateway/acme/users/../admin',
          upstreamSlug: 'acme',
          pathParam: 'users/../admin',
        }),
      ).toThrow(GatewayEndpointPathError);

      expect(() =>
        resolveEndpointPathForRequest({
          requestPath: '/v1/gateway/acme/users/%2E%2E/x',
          upstreamSlug: 'acme',
          pathParam: 'users/%2E%2E/x',
        }),
      ).toThrow(GatewayEndpointPathError);

      expect(() =>
        resolveEndpointPathForRequest({
          requestPath: '/v1/gateway/acme/a/%2e/b',
          upstreamSlug: 'acme',
          pathParam: 'a/%2e/b',
        }),
      ).toThrow(GatewayEndpointPathError);

      try {
        resolveEndpointPathForRequest({
          requestPath: '/v1/gateway/acme/x/../y',
          upstreamSlug: 'acme',
          pathParam: 'x/../y',
        });
      } catch (error) {
        expect(error).toBeInstanceOf(GatewayEndpointPathError);
        expect((error as GatewayEndpointPathError).code).toBe('unsafe_path');
      }
    });

    it('preserves encoded slash and double-encoded dots as literal segments', () => {
      expect(
        resolveEndpointPathForRequest({
          requestPath: '/v1/gateway/acme/users/%2Fsecret',
          upstreamSlug: 'acme',
          pathParam: 'users/%2Fsecret',
        }),
      ).toBe('/users/%2Fsecret');

      expect(
        resolveEndpointPathForRequest({
          requestPath: '/v1/gateway/acme/a/%252e%252e/b',
          upstreamSlug: 'acme',
          pathParam: 'a/%252e%252e/b',
        }),
      ).toBe('/a/%252e%252e/b');
    });

    it('falls back to path-after-slug when pathParam is omitted', () => {
      expect(
        resolveEndpointPathForRequest({
          requestPath: '/v1/gateway/acme/users/9',
          upstreamSlug: 'acme',
        }),
      ).toBe('/users/9');
    });

    it('does not require /v1/gateway/* rules for proxied /users/123', () => {
      const path = resolveEndpointPathForRequest({
        requestPath: '/v1/gateway/acme/users/123',
        upstreamSlug: 'acme',
        pathParam: 'users/123',
      });
      expect(path.startsWith('/users/')).toBe(true);
      expect('/users/123'.startsWith('/users')).toBe(true);
      expect('/users/123'.startsWith('/v1/gateway')).toBe(false);
    });

    it('throws when gateway mount is detected but slug is missing', () => {
      expect(() =>
        resolveEndpointPathForRequest({
          requestPath: '/v1/gateway/acme/users',
        }),
      ).toThrow(GatewayEndpointPathError);
      try {
        resolveEndpointPathForRequest({
          requestPath: '/v1/gateway/acme/users',
        });
      } catch (error) {
        expect(error).toBeInstanceOf(GatewayEndpointPathError);
        expect((error as GatewayEndpointPathError).code).toBe('missing_slug');
      }
    });

    it('throws when slug does not match the request path', () => {
      expect(() =>
        resolveEndpointPathForRequest({
          requestPath: '/v1/gateway/acme/users',
          upstreamSlug: 'other',
          pathParam: 'users',
        }),
      ).toThrow(GatewayEndpointPathError);
    });

    it('preserves non-gateway API paths unchanged (normalized)', () => {
      expect(
        resolveEndpointPathForRequest({
          requestPath: '/v1/protected/resource',
        }),
      ).toBe('/v1/protected/resource');
    });
  });
});
