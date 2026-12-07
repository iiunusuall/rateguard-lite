/**
 * Atomic multi-window fixed-window limiter.
 *
 * KEYS[i] = counter key for window i
 * ARGV layout:
 *   ARGV[1] = windowCount (n)
 *   ARGV[2..n+1] = limits for each window
 *   ARGV[n+2..2n+1] = TTLs (seconds) for each window
 *
 * Returns flat array:
 *   [allowed(0|1), deniedIndex(-1|0..n-1), retryAfter, used1, used2, ... usedN]
 *
 * On deny, counters are NOT incremented.
 */
export const MULTI_WINDOW_LUA = `
local n = tonumber(ARGV[1])
if n == nil or n < 1 then
  return {0, -1, 0}
end

local used = {}
for i = 1, n do
  local count = tonumber(redis.call('GET', KEYS[i]) or '0')
  used[i] = count
  local limit = tonumber(ARGV[i + 1])
  if count >= limit then
    local ttl = redis.call('TTL', KEYS[i])
    if ttl < 0 then
      ttl = tonumber(ARGV[n + 1 + i]) or 60
    end
    local out = {0, i - 1, ttl}
    for j = 1, n do
      out[#out + 1] = used[j]
    end
    return out
  end
end

for i = 1, n do
  local nextCount = redis.call('INCR', KEYS[i])
  used[i] = nextCount
  if nextCount == 1 then
    redis.call('EXPIRE', KEYS[i], tonumber(ARGV[n + 1 + i]))
  end
end

local out = {1, -1, 0}
for j = 1, n do
  out[#out + 1] = used[j]
end
return out
`;
