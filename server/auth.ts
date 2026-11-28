import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Request, Response, NextFunction } from 'express';
import type { User, UserRole } from '../shared/types.ts';

let cachedFallbackSecret: string | null = null;

function getSessionSecret(): Buffer {
  const envSecret = (process.env.SESSION_SECRET || process.env.SESSION_KEY)?.trim();
  if (envSecret && envSecret.length > 0) {
    // Deterministically derive a 256-bit key so any non-empty SESSION_SECRET/SESSION_KEY works consistently across serverless instances
    return crypto.createHash('sha256').update(envSecret, 'utf8').digest();
  }

  if (!cachedFallbackSecret) {
    if (!process.env.VERCEL) {
      try {
        const dir = path.resolve(process.cwd(), '.data');
        const secretFile = path.resolve(dir, '.session-secret');
        if (fs.existsSync(secretFile)) {
          cachedFallbackSecret = fs.readFileSync(secretFile, 'utf8').trim();
        } else {
          cachedFallbackSecret = crypto.randomBytes(32).toString('hex');
          fs.mkdirSync(dir, { recursive: true });
          fs.writeFileSync(secretFile, cachedFallbackSecret, { mode: 0o600 });
        }
      } catch {
        cachedFallbackSecret = crypto.randomBytes(32).toString('hex');
      }
    } else {
      cachedFallbackSecret = crypto.randomBytes(32).toString('hex');
    }
  }

  return crypto.createHash('sha256').update(cachedFallbackSecret, 'utf8').digest();
}

const TOKEN_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours

interface TokenPayload {
  uid: string;
  email: string;
  role: UserRole;
  exp: number;
}

export interface AuthenticatedRequest extends Request {
  authUser?: User;
}

export function generateRandomPassword(length = 10): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const all = upper + lower + digits;
  const bytes = crypto.randomBytes(length);
  const chars: string[] = [
    upper[bytes[0] % upper.length],
    lower[bytes[1] % lower.length],
    digits[bytes[2] % digits.length],
  ];
  for (let i = 3; i < length; i++) {
    chars.push(all[bytes[i] % all.length]);
  }
  // Fisher-Yates shuffle with extra random bytes
  const shuffleBytes = crypto.randomBytes(chars.length);
  for (let i = chars.length - 1; i > 0; i--) {
    const j = shuffleBytes[i] % (i + 1);
    const tmp = chars[i];
    chars[i] = chars[j];
    chars[j] = tmp;
  }
  return chars.join('');
}

export function hashPassword(password: string): { hash: string; salt: string } {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { hash, salt };
}

export function verifyPassword(
  password: string,
  expectedHash: string,
  salt: string
): boolean {
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHash, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function signAuthToken(user: User): string {
  const payload: TokenPayload = {
    uid: user.uid,
    email: user.email,
    role: user.role,
    exp: Date.now() + TOKEN_TTL_MS,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encodedPayload)
    .digest('base64url');
  return `${encodedPayload}.${signature}`;
}

export function verifyAuthToken(token: string): TokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encodedPayload, providedSig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encodedPayload)
    .digest('base64url');

  const providedBuf = Buffer.from(providedSig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (providedBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(providedBuf, expectedBuf)) return null;

  try {
    const parsed = JSON.parse(
      Buffer.from(encodedPayload, 'base64url').toString('utf8')
    ) as TokenPayload;
    if (!parsed.uid || !parsed.role || typeof parsed.exp !== 'number') {
      return null;
    }
    if (Date.now() > parsed.exp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (typeof header === 'string' && header.startsWith('Bearer ')) {
    const token = header.slice(7).trim();
    if (token.length > 0) return token;
  }
  return null;
}

export function createAuthMiddleware(getUserById: (uid: string) => Promise<User | null>) {
  return async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    const token = extractBearerToken(req);
    if (!token) {
      res.status(401).json({ error: 'Authentication required. Please sign in.' });
      return;
    }

    const payload = verifyAuthToken(token);
    if (!payload) {
      res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
      return;
    }

    const user = await getUserById(payload.uid);
    if (!user) {
      res.status(401).json({ error: 'Account no longer exists.' });
      return;
    }

    req.authUser = user;
    next();
  };
}

export function requireRole(role: UserRole) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (req.authUser.role !== role) {
      res.status(403).json({
        error: `Access restricted to ${role} accounts.`,
      });
      return;
    }
    next();
  };
}

export function generateSessionId(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(8);
  let out = '';
  for (let i = 0; i < 8; i++) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

export function generateRotatingToken(): string {
  return crypto.randomBytes(12).toString('base64url');
}
