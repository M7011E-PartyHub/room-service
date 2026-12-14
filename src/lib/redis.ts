import Redis from 'ioredis';
import { config } from '../config';

export const redis = new Redis(config.redisUrl);

redis.on('error', (err) => {
  console.error('Redis connection error:', err);
});

export const roomKey = (code: string) => `room:${code}`;
export const roomPlayersKey = (code: string) => `room:${code}:players`;

export async function touchRoomTtl(code: string): Promise<void> {
  const pipeline = redis.pipeline();
  pipeline.expire(roomKey(code), config.roomTtlSeconds);
  pipeline.expire(roomPlayersKey(code), config.roomTtlSeconds);
  await pipeline.exec();
}