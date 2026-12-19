/**
 * Atomically increment a counter and set TTL on first creation.
 * Subsequent increments do not refresh expiration.
 *
 * KEYS[1] = counter key
 * ARGV[1] = ttl seconds
 */
export const INCR_WITH_TTL_LUA = `
local count = redis.call('INCR', KEYS[1])
if count == 1 then
  redis.call('EXPIRE', KEYS[1], tonumber(ARGV[1]))
end
return count
`;
