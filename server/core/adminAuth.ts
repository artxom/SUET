import crypto from 'node:crypto';
import type { NextFunction, Request, RequestHandler, Response } from 'express';

export const ADMIN_SESSION_COOKIE_NAME = 'campus_admin_session';
const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours

export interface AdminAuthManager {
  isEnabled(): boolean;
  verifyPassword(candidate: string): boolean;
  createSessionToken(nowMs?: number): string;
  verifySessionToken(token: string | undefined, nowMs?: number): boolean;
  isRequestAuthenticated(req: Request): boolean;
  setSessionCookie(req: Request, res: Response, token: string): void;
  clearSessionCookie(req: Request, res: Response): void;
  requireAdmin: RequestHandler;
}

function sha256Buffer(input: string): Buffer {
  return crypto.createHash('sha256').update(input, 'utf8').digest();
}

function timingSafeStringEqual(a: string, b: string): boolean {
  const digestA = sha256Buffer(a);
  const digestB = sha256Buffer(b);
  return crypto.timingSafeEqual(digestA, digestB);
}

export function parseCookieHeader(header: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!header) return result;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        result[key] = decodeURIComponent(val);
      } catch {
        result[key] = val;
      }
    }
  }
  return result;
}

function isSecureRequest(req: Request): boolean {
  if (req.secure) return true;
  const xfProto = req.headers['x-forwarded-proto'];
  if (typeof xfProto === 'string') {
    return xfProto.split(',')[0]?.trim().toLowerCase() === 'https';
  }
  return false;
}

/**
 * 轻量级可选管理后台口令门禁：
 * - ADMIN_PASSWORD 留空（本地开发/冒烟测试）时自动放行，保持零门槛体验；
 * - 配置 ADMIN_PASSWORD（公网/Docker 部署默认开启）时，校验签名 HttpOnly Cookie 或 X-Admin-Token。
 */
export function createAdminAuthManager(options: {
  adminPassword: string;
  signingSecret: string;
}): AdminAuthManager {
  const password = (options.adminPassword || '').trim();
  const enabled = password.length > 0;
  // Bind signing key to both encryption secret and current admin password so password rotation invalidates old sessions
  const hmacKey = sha256Buffer(`campus-admin-session:${options.signingSecret}:${password}`);

  const signPayload = (payload: string): string =>
    crypto.createHmac('sha256', hmacKey).update(payload, 'utf8').digest('hex');

  const createSessionToken = (nowMs = Date.now()): string => {
    const exp = nowMs + SESSION_TTL_MS;
    const nonce = crypto.randomBytes(12).toString('hex');
    const payload = `v1.${exp}.${nonce}`;
    const sig = signPayload(payload);
    return `${payload}.${sig}`;
  };

  const verifySessionToken = (token: string | undefined, nowMs = Date.now()): boolean => {
    if (!enabled) return true;
    if (!token || typeof token !== 'string') return false;
    const parts = token.split('.');
    if (parts.length !== 4 || parts[0] !== 'v1') return false;
    const [ver, expStr, nonce, sig] = parts;
    const exp = Number.parseInt(expStr, 10);
    if (!Number.isFinite(exp) || exp <= nowMs || !nonce || !sig) return false;
    const expectedSig = signPayload(`${ver}.${expStr}.${nonce}`);
    if (sig.length !== expectedSig.length) return false;
    try {
      return crypto.timingSafeEqual(Buffer.from(sig, 'utf8'), Buffer.from(expectedSig, 'utf8'));
    } catch {
      return false;
    }
  };

  const verifyPassword = (candidate: string): boolean => {
    if (!enabled) return true;
    const trimmed = (candidate || '').trim();
    if (!trimmed) return false;
    return timingSafeStringEqual(trimmed, password);
  };

  const isRequestAuthenticated = (req: Request): boolean => {
    if (!enabled) return true;

    const headerToken = req.headers['x-admin-token'];
    if (typeof headerToken === 'string' && headerToken.trim()) {
      if (verifySessionToken(headerToken.trim()) || verifyPassword(headerToken.trim())) {
        return true;
      }
    }

    const cookies = parseCookieHeader(req.headers.cookie);
    const cookieToken = cookies[ADMIN_SESSION_COOKIE_NAME];
    return verifySessionToken(cookieToken);
  };

  const setSessionCookie = (req: Request, res: Response, token: string): void => {
    const parts = [
      `${ADMIN_SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
      'Path=/',
      'HttpOnly',
      'SameSite=Lax',
      `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
    ];
    if (isSecureRequest(req)) {
      parts.push('Secure');
    }
    res.setHeader('Set-Cookie', parts.join('; '));
  };

  const clearSessionCookie = (req: Request, res: Response): void => {
    const parts = [
      `${ADMIN_SESSION_COOKIE_NAME}=`,
      'Path=/',
      'HttpOnly',
      'SameSite=Lax',
      'Max-Age=0',
    ];
    if (isSecureRequest(req)) {
      parts.push('Secure');
    }
    res.setHeader('Set-Cookie', parts.join('; '));
  };

  const requireAdmin: RequestHandler = (req: Request, res: Response, next: NextFunction) => {
    if (isRequestAuthenticated(req)) {
      next();
      return;
    }
    res.status(401).json({
      error: '请先输入辅导员后台访问口令后再操作',
      code: 'ADMIN_AUTH_REQUIRED',
    });
  };

  return {
    isEnabled: () => enabled,
    verifyPassword,
    createSessionToken,
    verifySessionToken,
    isRequestAuthenticated,
    setSessionCookie,
    clearSessionCookie,
    requireAdmin,
  };
}
