export default () => ({
  nodeEnv: process.env.NODE_ENV ?? 'development',
  port: parseInt(process.env.PORT ?? '3000', 10),
  databaseUrl: process.env.DATABASE_URL,
  redisUrl: process.env.REDIS_URL ?? 'redis://localhost:6379',
  jwt: {
    secret: process.env.JWT_SECRET,
    expiresIn: process.env.JWT_EXPIRES_IN ?? '1h',
  },
  corsOrigin: process.env.CORS_ORIGIN ?? '*',
  authRateLimitPerMinute: parseInt(
    process.env.AUTH_RATE_LIMIT_PER_MINUTE ?? '20',
    10,
  ),
});
