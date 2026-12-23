import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth';
import { redis, roomKey, roomPlayersKey, touchRoomTtl } from '../lib/redis';
import { reserveUniqueRoomCode } from '../lib/codeGenerator';

export const roomsRouter = Router();

interface PlayerInfo {
    playerId: string;
    nickname: string;
    isHost: boolean;
    joinedAt: string;
}

const createRoomSchema = z.object({
  gameType: z.string().min(1).max(50).default('trivia'),
  maxPlayers: z.number().int().min(2).max(16).default(8),
  nickname: z.string().trim().min(1).max(30).optional(),
});

const joinRoomSchema = z.object({
  nickname: z.string().trim().min(1).max(30).optional(),
});

const updateRoomSchema = z.object({
  gameType: z.string().min(1).max(50).optional(),
  maxPlayers: z.number().int().min(2).max(16).optional(),
  status: z.enum(['lobby', 'playing', 'finished']).optional(),
});

async function getRoomWithPlayers(code: string) {
    const [roomData, playersRaw] = await Promise.all([
        redis.hgetall(roomKey(code)),
        redis.hgetall(roomPlayersKey(code)),
    ]);

    if (!roomData || Object.keys(roomData).length === 0) {
        return null;
    }

    const players: PlayerInfo[] = Object.values(playersRaw).map((raw) =>
        JSON.parse(raw)
  );

  return {
    code,
    hostId: roomData.hostId,
    status: roomData.status,
    gameType: roomData.gameType,
    maxPlayers: Number(roomData.maxPlayers),
    createdAt: roomData.createdAt,
    players,
  };
}

// POST /api/rooms — Create room
roomsRouter.post('/', requireAuth, async (req: Request, res: Response) => {
  const parsed = createRoomSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten().fieldErrors });
    return;
  }

  const user = req.user!;
  const { gameType, maxPlayers } = parsed.data;
  const nickname = parsed.data.nickname || user.username || 'Host';
  const now = new Date().toISOString();

  try {
    const code = await reserveUniqueRoomCode(user.sub);

    const hostPlayer: PlayerInfo = {
      playerId: user.sub,
      nickname,
      isHost: true,
      joinedAt: now,
    };

    const pipeline = redis.pipeline();
    pipeline.hset(roomKey(code), {
      hostId: user.sub,
      status: 'lobby',
      gameType,
      maxPlayers: String(maxPlayers),
      createdAt: now,
    });

    pipeline.hset(roomPlayersKey(code), user.sub, JSON.stringify(hostPlayer));
    await pipeline.exec();
    await touchRoomTtl(code);

    const room = await getRoomWithPlayers(code);
    res.status(201).json(room);

  } catch (err) {
    console.error('Failed to create room:', err);
    res.status(500).json({ error: 'Failed to create room' });
  }
});

// GET /api/rooms/:code — Get room and players 
roomsRouter.get('/:code', requireAuth, async (req: Request, res: Response) => {
  const code = String(req.params.code).toUpperCase();
  const room = await getRoomWithPlayers(code);

  if (!room) {
    res.status(404).json({ error: 'Room not found' });
    return;
  }

  res.json(room);
});

// PATCH /api/rooms/:code — Update settings / status (only for host) 
roomsRouter.patch('/:code', requireAuth, async (req: Request, res: Response) => {
  const parsed = updateRoomSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten().fieldErrors });
    return;
  }

  const code = String(req.params.code).toUpperCase();
  const room = await getRoomWithPlayers(code);

  if (!room) {
    res.status(404).json({ error: 'Room not found' });
    return;
  }

  if (room.hostId !== req.user!.sub) {
    res.status(403).json({ error: 'Only the host can update room settings' });
    return;
  }

  const { gameType, maxPlayers, status } = parsed.data;

  if (maxPlayers !== undefined && maxPlayers < room.players.length) {
    res.status(409).json({
      error: 'maxPlayers cannot be lower than current player count',
    });
    return;
  }

  const updates: Record<string, string> = {};
  if (gameType !== undefined) updates.gameType = gameType;
  if (maxPlayers !== undefined) updates.maxPlayers = String(maxPlayers);
  if (status !== undefined) updates.status = status;

  if (Object.keys(updates).length > 0) {
    await redis.hset(roomKey(code), updates);
    await touchRoomTtl(code);
  }

  const updatedRoom = await getRoomWithPlayers(code);
  res.json(updatedRoom);
});

// POST /api/rooms/:code/join — Join a room
roomsRouter.post('/:code/join', requireAuth, async (req: Request, res: Response) => {
    const parsed = joinRoomSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten().fieldErrors });
      return;
    }

    const code = String(req.params.code).toUpperCase();
    const room = await getRoomWithPlayers(code);

    if (!room) {
      res.status(404).json({ error: 'Room not found' });
      return;
    }

    if (room.status !== 'lobby') {
      res.status(409).json({ error: 'Game has already started' });
      return;
    }

    const user = req.user!;
    const alreadyJoined = room.players.some((p) => p.playerId === user.sub);

    if (!alreadyJoined && room.players.length >= room.maxPlayers) {
      res.status(409).json({ error: 'Room is full' });
      return;
    }

    if (!alreadyJoined) {
      const player: PlayerInfo = {
        playerId: user.sub,
        nickname: parsed.data.nickname || user.username || 'Player',
        isHost: false,
        joinedAt: new Date().toISOString(),
      };
      await redis.hset(roomPlayersKey(code), user.sub, JSON.stringify(player));
    }

    await touchRoomTtl(code);
    const updatedRoom = await getRoomWithPlayers(code);
    res.json(updatedRoom);
  }
);

// POST /api/rooms/:code/leave — Leave room (change host or closeing empty room)
roomsRouter.post('/:code/leave', requireAuth, async (req: Request, res: Response) => {
    const code = String(req.params.code).toUpperCase();
    const room = await getRoomWithPlayers(code);

    if (!room) {
      res.status(404).json({ error: 'Room not found' });
      return;
    }

    const userId = req.user!.sub;
    await redis.hdel(roomPlayersKey(code), userId);

    const remainingPlayers = room.players
      .filter((p) => p.playerId !== userId)
      .sort((a, b) => a.joinedAt.localeCompare(b.joinedAt));

    if (remainingPlayers.length === 0) {
      await redis.del(roomKey(code), roomPlayersKey(code));
      res.json({ status: 'closed', code });
      return;
    }

    if (room.hostId === userId) {
      const nextHost: PlayerInfo = { ...remainingPlayers[0], isHost: true };
      const pipeline = redis.pipeline();
      pipeline.hset(roomKey(code), 'hostId', nextHost.playerId);
      pipeline.hset(
        roomPlayersKey(code),
        nextHost.playerId,
        JSON.stringify(nextHost)
      );
      await pipeline.exec();
    }

    await touchRoomTtl(code);
    const updatedRoom = await getRoomWithPlayers(code);
    res.json(updatedRoom);
  }
);