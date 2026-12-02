import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import type { DatabaseSync } from 'node:sqlite';
import type { Request, Response, NextFunction } from 'express';
import { getAdminPasscodeEnv, getTokenSecret, type UserRole } from './config.ts';

export interface AuthUser {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthUser;
}

interface TokenPayload {
  sub: string;
  username: string;
  displayName: string;
  role: UserRole;
  exp: number;
}

export function signToken(user: AuthUser): string {
  const payload: TokenPayload = {
    sub: user.id,
    username: user.username,
    displayName: user.displayName,
    role: user.role,
    exp: Date.now() + 1000 * 60 * 60 * 12, // 12 hours
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getTokenSecret())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyToken(token: string): AuthUser | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', getTokenSecret())
    .update(encoded)
    .digest('base64url');

  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as TokenPayload;
    if (!parsed.exp || parsed.exp < Date.now()) return null;
    if (!['analyst', 'supervisor', 'admin'].includes(parsed.role)) return null;
    return {
      id: parsed.sub,
      username: parsed.username,
      displayName: parsed.displayName,
      role: parsed.role,
    };
  } catch {
    return null;
  }
}

export function hashPassword(password: string): string {
  return bcrypt.hashSync(password, 10);
}

export function verifyPassword(password: string, hash: string): boolean {
  return bcrypt.compareSync(password, hash);
}

export function isWorkspaceClaimed(db: DatabaseSync): boolean {
  const row = db.prepare('SELECT COUNT(*) as cnt FROM users').get() as { cnt: number };
  return row.cnt > 0;
}

export function bootstrapRoleAccounts(
  db: DatabaseSync,
  chosenPassword: string
): Array<{ username: string; role: UserRole; displayName: string }> {
  const hash = hashPassword(chosenPassword);
  const now = new Date().toISOString();
  const roles: Array<{ id: string; username: string; displayName: string; role: UserRole }> = [
    { id: 'USR-ANALYST', username: 'analyst', displayName: 'Elena Vance (Fraud Analyst)', role: 'analyst' },
    { id: 'USR-SUPERVISOR', username: 'supervisor', displayName: 'Marcus Chen (Risk Supervisor)', role: 'supervisor' },
    { id: 'USR-ADMIN', username: 'admin', displayName: 'Priya Nair (Platform Admin)', role: 'admin' },
  ];

  const insert = db.prepare(`
    INSERT INTO users (id, username, display_name, role, password_hash, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  for (const r of roles) {
    insert.run(r.id, r.username, r.displayName, r.role, hash, now);
  }
  return roles.map(({ username, role, displayName }) => ({ username, role, displayName }));
}

export function authenticateCredentials(
  db: DatabaseSync,
  username: string,
  password: string
): AuthUser | null {
  const envPasscode = getAdminPasscodeEnv();
  const cleanUser = username.trim().toLowerCase();

  // If FINOMAL_ADMIN_PASSCODE is configured in env, allow signing into the three roles with that passcode
  if (envPasscode && password === envPasscode) {
    const roleMap: Record<string, AuthUser> = {
      analyst: { id: 'USR-ANALYST', username: 'analyst', displayName: 'Elena Vance (Fraud Analyst)', role: 'analyst' },
      supervisor: { id: 'USR-SUPERVISOR', username: 'supervisor', displayName: 'Marcus Chen (Risk Supervisor)', role: 'supervisor' },
      admin: { id: 'USR-ADMIN', username: 'admin', displayName: 'Priya Nair (Platform Admin)', role: 'admin' },
    };
    if (roleMap[cleanUser]) return roleMap[cleanUser];
  }

  const row = db
    .prepare('SELECT id, username, display_name, role, password_hash FROM users WHERE LOWER(username) = ?')
    .get(cleanUser) as
    | { id: string; username: string; display_name: string; role: UserRole; password_hash: string }
    | undefined;

  if (!row) return null;
  if (!verifyPassword(password, row.password_hash)) return null;

  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    role: row.role,
  };
}

export function attachOptionalAuth(req: AuthenticatedRequest, _res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    const user = verifyToken(token);
    if (user) req.user = user;
  }
  next();
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required. Sign in with Analyst, Supervisor, or Admin credentials.' });
    return;
  }
  next();
}

export function requireRole(...allowedRoles: UserRole[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!allowedRoles.includes(req.user.role)) {
      res.status(403).json({
        error: `Access denied for role '${req.user.role}'. Required role: ${allowedRoles.join(' or ')}.`,
      });
      return;
    }
    next();
  };
}

/**
 * Data minimization: mask account IDs for non-analyst roles (e.g. unauthenticated viewers and admin role).
 * Analysts and Supervisors reviewing cases see full synthetic account IDs.
 */
export function shouldMaskAccountIds(user?: AuthUser): boolean {
  if (!user) return true;
  return user.role === 'admin';
}

export function maskAccountId(accountId: string, mask: boolean): string {
  if (!mask) return accountId;
  if (accountId.length <= 4) return '••••';
  return `ACC-••••-${accountId.slice(-4)}`;
}
