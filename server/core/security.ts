import type { ErrorRequestHandler, Express, NextFunction, Request, RequestHandler, Response } from 'express';
import cors from 'cors';

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code?: string;
  public readonly expose: boolean;

  constructor(message: string, statusCode = 400, options?: { code?: string; expose?: boolean }) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = options?.code;
    this.expose = options?.expose ?? statusCode < 500;
  }
}

export interface SecurityMiddlewareOptions {
  allowedOrigins?: string[];
}

export interface RateLimiterOptions {
  windowMs: number;
  max: number;
  enabled?: boolean;
  message?: string;
}

const LOCAL_ORIGIN_REGEX = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i;
const PATH_LEAK_REGEX = /(?:\/(?:Users|home|var|tmp|etc|opt|srv|root|private)\/|\\(?:Users|Windows|Program Files)\\|[A-Za-z]:\\)/;

export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' https: data: blob:",
  "media-src 'self' https: blob: data:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "frame-src 'self' https://player.bilibili.com",
  "object-src 'none'",
  "frame-ancestors 'self'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

export function isOriginAllowed(
  origin: string | undefined,
  allowedOrigins: string[],
  requestHost?: string
): boolean {
  if (!origin) return true;
  if (LOCAL_ORIGIN_REGEX.test(origin)) return true;
  if (allowedOrigins.includes(origin)) return true;
  if (requestHost) {
    try {
      const parsed = new URL(origin);
      if (parsed.host === requestHost) {
        return true;
      }
    } catch {
      return false;
    }
  }
  return false;
}

export function createCorsMiddleware(allowedOrigins: string[] = []): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    const requestHost = req.headers.host;
    const middleware = cors({
      origin(origin, callback) {
        if (isOriginAllowed(origin, allowedOrigins, requestHost)) {
          callback(null, true);
          return;
        }
        callback(null, false);
      },
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: [
        'Content-Type',
        'Accept',
        'X-File-Name',
        'X-Media-Title',
        'X-Guide-Id',
        'X-Mime-Type',
        'X-Admin-Token',
        'Range',
      ],
      exposedHeaders: ['Content-Range', 'Accept-Ranges', 'Content-Length'],
    });
    middleware(req, res, next);
  };
}

export function applySecurityMiddleware(
  app: Express,
  options: SecurityMiddlewareOptions = {}
): void {
  app.disable('x-powered-by');

  app.use((req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
    res.setHeader('Content-Security-Policy', CONTENT_SECURITY_POLICY);

    if (req.path.startsWith('/api/')) {
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Pragma', 'no-cache');
    }
    next();
  });

  app.use(createCorsMiddleware(options.allowedOrigins ?? []));
}

export function createRateLimiter(options: RateLimiterOptions): RequestHandler {
  const enabled = options.enabled ?? true;
  if (!enabled) {
    return (_req, _res, next) => next();
  }

  const hits = new Map<string, { count: number; resetAt: number }>();
  const windowMs = Math.max(1000, options.windowMs);
  const max = Math.max(1, options.max);
  const message = options.message || '请求过于频繁，请稍后再试';

  return (req: Request, res: Response, next: NextFunction) => {
    const now = Date.now();
    const key = req.ip || req.socket?.remoteAddress || 'unknown';

    if (hits.size > 1000) {
      for (const [entryKey, record] of hits.entries()) {
        if (record.resetAt <= now) {
          hits.delete(entryKey);
        }
      }
    }

    const existing = hits.get(key);
    if (!existing || existing.resetAt <= now) {
      hits.set(key, { count: 1, resetAt: now + windowMs });
      next();
      return;
    }

    existing.count += 1;
    if (existing.count > max) {
      const retryAfterSeconds = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSeconds));
      res.status(429).json({ error: message });
      return;
    }

    next();
  };
}

export function sanitizeErrorMessage(
  err: unknown,
  fallback = '服务内部处理失败，请稍后重试'
): string {
  if (err instanceof AppError && err.expose && err.message) {
    if (!PATH_LEAK_REGEX.test(err.message)) {
      return err.message;
    }
  }
  return fallback;
}

export function sendSafeError(
  res: Response,
  err: unknown,
  fallback = '服务内部处理失败，请稍后重试'
): void {
  if (err instanceof AppError) {
    res.status(err.statusCode).json({ error: sanitizeErrorMessage(err, fallback) });
    return;
  }

  const statusErr = err as { status?: number; statusCode?: number; type?: string };
  if (statusErr?.type === 'entity.too.large' || statusErr?.status === 413) {
    res.status(413).json({ error: '请求体大小超出限制' });
    return;
  }
  if (err instanceof SyntaxError && (statusErr?.status === 400 || statusErr?.statusCode === 400)) {
    res.status(400).json({ error: '请求体 JSON 格式无效' });
    return;
  }

  res.status(500).json({ error: fallback });
}

export function createErrorHandler(): ErrorRequestHandler {
  return (err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (res.headersSent) return;
    sendSafeError(res, err);
  };
}
