import { z } from "zod";
import { AppError, type ErrorCode } from "@/domain/errors";

const STATUS: Record<ErrorCode, number> = {
  VALIDATION_ERROR: 400,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  INVALID_TRANSITION: 409,
  CONFLICT: 409,
  IDEMPOTENCY_KEY_REUSED: 409,
  INTERNAL_ERROR: 500,
};

export interface ErrorBody {
  error: { code: ErrorCode; message: string; details?: unknown };
}

function body(code: ErrorCode, message: string, details?: unknown): ErrorBody {
  return { error: details === undefined ? { code, message } : { code, message, details } };
}

export function errorResponse(err: unknown): Response {
  if (err instanceof AppError) {
    return Response.json(body(err.code, err.message, err.details), { status: STATUS[err.code] });
  }
  if (err instanceof z.ZodError) {
    return Response.json(body("VALIDATION_ERROR", "Invalid input", z.flattenError(err).fieldErrors), {
      status: 400,
    });
  }
  console.error(err);
  return Response.json(body("INTERNAL_ERROR", "Something went wrong"), { status: 500 });
}

export function ok<T>(data: T, init?: ResponseInit): Response {
  return Response.json({ data }, init);
}

export function handle<Args extends unknown[]>(
  fn: (...args: Args) => Promise<Response>,
): (...args: Args) => Promise<Response> {
  return async (...args) => {
    try {
      return await fn(...args);
    } catch (err) {
      return errorResponse(err);
    }
  };
}

export async function readJson(req: Request): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    throw new AppError("VALIDATION_ERROR", "Request body must be valid JSON");
  }
}
