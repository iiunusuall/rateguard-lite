/**
 * Atomic fixed-window limiter for the legacy short + long counters.
 * Buckets are epoch-floor (floor(unixSeconds / windowSeconds)), not local calendar days.
 * A window of exactly 86400 seconds aligns with UTC midnights only because the Unix epoch is 1970-01-01T00:00:00Z.
 * KEYS[1] = minute key, KEYS[2] = day key
 * ARGV[1] = minuteLimit, ARGV[2] = dayLimit
 * ARGV[3] = minuteTtlSeconds, ARGV[4] = dayTtlSeconds
 *
 * Returns: { allowed, minuteUsed, dayUsed, reason, retryAfter }
 * - allowed: 1 | 0
 * - reason: '' | 'minute' | 'day'
 * - On deny, counters are NOT incremented.
 */
export const FIXED_WINDOW_LUA = `
local minuteKey = KEYS[1]
local dayKey = KEYS[2]
local minuteLimit = tonumber(ARGV[1])
local dayLimit = tonumber(ARGV[2])
local minuteTtl = tonumber(ARGV[3])
local dayTtl = tonumber(ARGV[4])

local minuteCount = tonumber(redis.call('GET', minuteKey) or '0')
local dayCount = tonumber(redis.call('GET', dayKey) or '0')

if minuteCount >= minuteLimit then
  local ttl = redis.call('TTL', minuteKey)
  if ttl < 0 then
    ttl = 60
  end
  return {0, minuteCount, dayCount, 'minute', ttl}
end

if dayCount >= dayLimit then
  local ttl = redis.call('TTL', dayKey)
  if ttl < 0 then
    ttl = 3600
  end
  return {0, minuteCount, dayCount, 'day', ttl}
end

minuteCount = redis.call('INCR', minuteKey)
if minuteCount == 1 then
  redis.call('EXPIRE', minuteKey, minuteTtl)
end

dayCount = redis.call('INCR', dayKey)
if dayCount == 1 then
  redis.call('EXPIRE', dayKey, dayTtl)
end

return {1, minuteCount, dayCount, '', 0}
`;
