import crypto from 'crypto';
import { redis, roomKey } from './redis'; 

const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ';
const CODE_LENGTH = 5;
const MAX_ATTEMPTS = 20;

export function generateRoomCode(): string {
    let code = '';
    for (let i = 0; i < CODE_LENGTH; i++) {
        code += ALPHABET[crypto.randomInt(0, ALPHABET.length)];
    }
    return code;
}

export async function reserveUniqueRoomCode(hostId: string): Promise<string> {
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
        const code = generateRoomCode();

        const reserved = await redis.hsetnx(roomKey(code), 'hostId',hostId);
        if (reserved === 1) {
            return code;
        }
    }
    throw new Error('Failed to generate a unique room code');
}