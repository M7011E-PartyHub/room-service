import 'dotenv/config';
import { z } from 'zod';

const envSchema = z.object({
  PORT: z.coerce.number().int().positive(),
  REDIS_URL: z.string().url(),
  JWKS_URI: z.string().url(),
  JWT_ISSUER: z.string().url(),
  ROOM_TTL_SECONDS: z.coerce.number().int().positive().default(7200),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('Invalid or missing enviroment variables:', parsed.error.issues);
  process.exit(1);
}

export const config = {
  port: parsed.data.PORT,
  redisUrl: parsed.data.REDIS_URL,
  jwksUri: parsed.data.JWKS_URI,
  jwtIssuer: parsed.data.JWT_ISSUER,
  roomTtlSeconds: parsed.data.ROOM_TTL_SECONDS,
};