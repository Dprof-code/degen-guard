import { ERROR_STATUS, type ErrorCode } from '@degenguard/shared';
import type { ErrorEnvelope } from '@degenguard/validation';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { hasZodFastifySchemaValidationErrors } from 'fastify-type-provider-zod';

export class AppError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly details: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = 'AppError';
  }
}

function sendError(
  reply: FastifyReply,
  code: ErrorCode,
  message: string,
  details: Record<string, unknown> = {},
) {
  const body: ErrorEnvelope = { error: { code, message, details, requestId: reply.request.id } };
  return reply.code(ERROR_STATUS[code]).send(body);
}

function clientStatus(error: unknown): number | undefined {
  if (typeof error !== 'object' || error === null || !('statusCode' in error)) return undefined;
  const status = error.statusCode;
  return typeof status === 'number' && status >= 400 && status < 500 ? status : undefined;
}

/** Every failure leaves the API in the TDD §6.2 envelope. */
export function registerErrorHandling(app: FastifyInstance): void {
  app.setNotFoundHandler((_request, reply) =>
    sendError(reply, 'ERR_NOT_FOUND', 'Resource not found.'),
  );

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof AppError) {
      return sendError(reply, error.code, error.message, error.details);
    }
    if (hasZodFastifySchemaValidationErrors(error)) {
      const fields = error.validation.map((issue) => ({
        field: issue.instancePath.slice(1).replaceAll('/', '.'),
        message: issue.message,
      }));
      return sendError(reply, 'ERR_VALIDATION', 'The request is not valid.', { fields });
    }

    const status = clientStatus(error);
    if (status === 429) {
      return sendError(reply, 'ERR_RATE_LIMITED', 'Too many requests. Please wait and try again.');
    }
    if (status !== undefined) {
      return sendError(reply, 'ERR_VALIDATION', 'The request could not be read.');
    }

    // Internal messages stay in the log and never reach the client.
    request.log.error({ err: error }, 'unhandled error');
    return sendError(reply, 'ERR_INTERNAL', 'Something went wrong.');
  });
}
