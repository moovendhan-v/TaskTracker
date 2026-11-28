import type { NestExpressApplication } from '@nestjs/platform-express';
import type { IncomingMessage } from 'node:http';
import { API_PREFIX } from './api-prefix.js';

/** Enough for the largest document body (see DOC_CONTENT_MAX) plus the GraphQL query. */
const BODY_LIMIT = '1mb';
const UPLOAD_PATH = `/${API_PREFIX}/storage/uploads/`;

/**
 * JSON bodies (GraphQL, the extension, MCP), except uploads: a file PUT to a signed upload link is
 * streamed to storage untouched, whatever its type (a .json attachment arrives as application/json
 * and must not be parsed, or the stream reaches storage empty).
 */
export function isParsedJson(request: IncomingMessage): boolean {
  if ((request.url ?? '').startsWith(UPLOAD_PATH)) return false;
  return /^application\/json\b/i.test(request.headers['content-type'] ?? '');
}

/** GraphQL only accepts JSON, so no other body parser is registered. Better Auth parses its own bodies. */
export function applyBodyParsers(app: NestExpressApplication): void {
  app.useBodyParser('json', { limit: BODY_LIMIT, type: isParsedJson });
}
