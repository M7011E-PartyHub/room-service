import { Request, Response, NextFunction } from 'express';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { config } from '../config';

const keycloakKeys = createRemoteJWKSet(new URL(config.jwksUri));
const ALLOWED_ROLES = new Set(['guest', 'player', 'host']);

export interface AuthUser {
  sub: string;
  roles: string[];
  username?: string;
}

class ForbiddenError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ForbiddenError';
  }
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export async function verifyKeycloakToken(token: string): Promise<AuthUser> {
  const {payload} = await jwtVerify(token, keycloakKeys, 
  { issuer: config.jwtIssuer }); 

  const realmAccess = payload.realm_access as { roles?: string[] } | undefined;
  const roles = realmAccess?.roles ?? [];

  if (!payload.sub) {
    throw new Error('Token missing subject (sub)');
  }

  if (!roles.some((r) => ALLOWED_ROLES.has(r))) {
    throw new ForbiddenError('Forbidden: missing allowed role');
  }

  return {
    sub: payload.sub,
    roles,
    username: payload.preferred_username as string | undefined,
  };
}

export async function requireAuth(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization;

 if (!authHeader?.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Missing Bearer token' });
    return;
  }

  try {
    req.user = await verifyKeycloakToken(authHeader.slice(7));
    next();
  } catch (err) {
    console.error('Auth error:', err);
    if (err instanceof ForbiddenError) {
      res.status(403).json({ error: err.message });
      return;
    }
    res.status(401).json({ error: 'Invalid or unauthorized token' });
  }
}