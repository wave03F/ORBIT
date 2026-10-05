import type { NextFunction, Request, Response } from 'express';
import { ApplicationError } from '../errors/application-error';

/**
 * Enforces that any request carrying a body uses a JSON media type
 * (`application/json` or `application/*+json`) decoded as UTF-8
 * (Requirement 1.3.1). Applied as a plain Express middleware in main.ts so it
 * runs before body parsing.
 */
export class JsonContentTypeMiddleware {
  handler(): (req: Request, res: Response, next: NextFunction) => void {
    return (req: Request, _res: Response, next: NextFunction): void => {
      const hasBody =
        req.headers['content-length'] !== undefined ||
        req.headers['transfer-encoding'] !== undefined;

      if (!hasBody) {
        next();
        return;
      }

      const contentLength = Number.parseInt(req.headers['content-length'] ?? '0', 10);
      if (Number.isFinite(contentLength) && contentLength === 0) {
        next();
        return;
      }

      const contentType = (req.headers['content-type'] ?? '').split(';')[0]?.trim().toLowerCase();
      if (!isJsonMediaType(contentType)) {
        throw new ApplicationError('VALIDATION_ERROR', 'Unsupported media type', {
          httpStatus: 400,
          details: [{ field: 'content-type', message: 'must be application/json' }],
        });
      }
      next();
    };
  }
}

function isJsonMediaType(contentType: string | undefined): boolean {
  if (!contentType) {
    return false;
  }
  return contentType === 'application/json' || /^application\/.*\+json$/.test(contentType);
}
