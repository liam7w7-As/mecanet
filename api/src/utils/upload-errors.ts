const INCOMPLETE_MULTIPART_MESSAGES = new Set([
  'Unexpected end of form',
  'Unexpected end of file',
  'Multipart: Boundary not found',
  'Malformed part header',
  'Malformed content type',
  'Missing Content-Type',
  'Request aborted',
  'Request closed',
  'Request error',
]);

const INCOMPLETE_MULTIPART_PREFIXES = ['Unsupported content type:'];
const STREAM_ABORT_CODES = new Set(['ECONNRESET', 'ECONNABORTED', 'EPIPE']);

/**
 * Identifies stream-truncation, client-disconnect, and malformed-multipart
 * errors emitted by busboy or multer as plain `Error` instances instead of `MulterError`.
 */
export const isIncompleteMultipartError = (error: unknown): error is Error => {
  if (!(error instanceof Error)) return false;
  if (INCOMPLETE_MULTIPART_MESSAGES.has(error.message)) return true;
  if (INCOMPLETE_MULTIPART_PREFIXES.some((prefix) => error.message.startsWith(prefix))) {
    return true;
  }

  const code = (error as NodeJS.ErrnoException).code;
  return typeof code === 'string' && STREAM_ABORT_CODES.has(code);
};
