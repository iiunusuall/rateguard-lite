/**
 * Copy a historical rl:w: short/long counter onto the stable rl:s:/rl:l: key
 * when the legacy value is higher. Does not delete the legacy key.
 *
 * KEYS[1] = canonical short/long key
 * KEYS[2] = legacy multi-window key
 */
export const ADOPT_LEGACY_COUNTER_LUA = `
local canonical = tonumber(redis.call('GET', KEYS[1]) or '0')
local legacyRaw = redis.call('GET', KEYS[2])
if not legacyRaw then
  return canonical
end
local legacy = tonumber(legacyRaw) or 0
if legacy > canonical then
  redis.call('SET', KEYS[1], legacy)
  local ttl = redis.call('TTL', KEYS[2])
  if ttl > 0 then
    redis.call('EXPIRE', KEYS[1], ttl)
  elseif ttl == -1 then
    local canonicalTtl = redis.call('TTL', KEYS[1])
    if canonicalTtl < 0 then
      redis.call('EXPIRE', KEYS[1], 60)
    end
  end
  return legacy
end
return canonical
`;
