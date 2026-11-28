import { INPUT_LIMITS } from '../../../shared/schemas/common.ts';
/**
 * Application errors (R2.1). Services throw these; the central error handler
 * turns them into JSON with a stable `code` the UI can translate. Anything
 * that is not an AppError is unexpected: logged with the request id and
 * answered as 500 INTERNAL without internals.
 *
 * The response keeps today's shape ({ error, code, ...details }) until the
 * API v1 envelope ({ error: { code, message, details } }) arrives in R2.5.
 */
export class AppError extends Error {
  readonly status: number;
  readonly code: string;
  /** Extra fields for the client (field, reason, available, count, ...). */
  readonly details: Record<string, unknown>;
  /** Response headers the error handler sets with the JSON (e.g. Retry-After). */
  readonly headers: Record<string, string>;

  constructor(
    status: number,
    code: string,
    message: string,
    details: Record<string, unknown> = {},
    headers: Record<string, string> = {}
  ) {
    super(message);
    this.name = new.target.name;
    this.status = status;
    this.code = code;
    this.details = details;
    this.headers = headers;
  }
}

export class UnauthorizedError extends AppError {
  constructor(code: string, message: string, details: Record<string, unknown> = {}) {
    super(401, code, message, details);
  }
}

/** 429 with `retryAfterSeconds` in the body and the Retry-After header. */
export class TooManyRequestsError extends AppError {
  constructor(code: string, message: string, retryAfterSeconds: number) {
    super(429, code, message, { retryAfterSeconds }, { 'Retry-After': String(retryAfterSeconds) });
  }
}

export class NotFoundError extends AppError {
  constructor(code: string, message: string, details: Record<string, unknown> = {}) {
    super(404, code, message, details);
  }
}

export class ConflictError extends AppError {
  constructor(code: string, message: string, details: Record<string, unknown> = {}) {
    super(409, code, message, details);
  }
}

export class ForbiddenError extends AppError {
  constructor(code: string, message: string, details: Record<string, unknown> = {}) {
    super(403, code, message, details);
  }
}

/** Invalid input for one field: 400 VALIDATION_FAILED with field and reason. */
export class ValidationError extends AppError {
  readonly field: string;
  readonly reason: string;
  constructor(field: string, reason: string, message: string) {
    super(400, 'VALIDATION_FAILED', message, { field, reason });
    this.field = field;
    this.reason = reason;
  }
}

/**
 * R3.3, owner's option (a): a line or a document whose total is above
 * INPUT_LIMITS.maxDocumentAmount (10,000,000) is refused with a clear code,
 * instead of overflowing the DECIMAL column.
 */
export function amountTooLarge(details: Record<string, unknown> = {}): AppError {
  const max = INPUT_LIMITS.maxDocumentAmount;
  return new AppError(400, 'AMOUNT_TOO_LARGE', `The total of a line or a document cannot exceed ${max}.`, { ...details, max });
}
