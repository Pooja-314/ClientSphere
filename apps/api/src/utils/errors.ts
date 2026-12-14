import { Request, Response, NextFunction } from 'express';
import { ZodError } from 'zod';
import { logger } from '../config/logger.js';

export class AppError extends Error {
  constructor(
    public statusCode: number,
    public code: string,
    message: string,
    public details?: unknown
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction) {
  const correlationId = req.correlationId || 'unknown';

  if (err instanceof AppError) {
    return res.status(err.statusCode).json({
      error: {
        code: err.code,
        message: err.message,
        ...(err.details ? { details: err.details } : {}),
        correlationId,
      },
    });
  }

  if (err instanceof ZodError) {
    return res.status(400).json({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Invalid request payload',
        details: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
        correlationId,
      },
    });
  }

  const pgErr = err as { code?: string; constraint?: string; detail?: string };
  if (pgErr?.code === '23505') {
    return res.status(409).json({
      error: {
        code: 'CONFLICT',
        message: 'A record with these unique attributes already exists.',
        correlationId,
      },
    });
  }
  if (pgErr?.code === '23503') {
    return res.status(400).json({
      error: {
        code: 'REFERENTIAL_INTEGRITY_ERROR',
        message: 'Referenced record does not exist or cannot be removed while referenced.',
        correlationId,
      },
    });
  }

  logger.error('Unhandled API error', {
    correlationId,
    path: req.path,
    method: req.method,
    error: err instanceof Error ? err.message : String(err),
  });

  return res.status(500).json({
    error: {
      code: 'INTERNAL_SERVER_ERROR',
      message: 'An unexpected error occurred. Reference the correlationId for support.',
      correlationId,
    },
  });
}
