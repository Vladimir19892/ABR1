import { ApiHttpError } from './response';

const MAX_JSON_BODY_BYTES = 32 * 1024;

export async function parseJsonBody<T>(request: Request): Promise<T> {
  const contentType = request.headers.get('content-type') || '';
  if (!contentType.toLowerCase().includes('application/json')) {
    throw new ApiHttpError(
      415,
      'UNSUPPORTED_MEDIA_TYPE',
      'Content-Type must be application/json.'
    );
  }

  const rawText = await request.text();
  if (rawText.length > MAX_JSON_BODY_BYTES) {
    throw new ApiHttpError(413, 'PAYLOAD_TOO_LARGE', 'Request body is too large.');
  }

  if (!rawText.trim()) {
    throw new ApiHttpError(400, 'INVALID_JSON', 'Request body cannot be empty.');
  }

  try {
    const parsed = JSON.parse(rawText) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new ApiHttpError(400, 'INVALID_JSON', 'JSON body must be an object.');
    }
    return parsed as T;
  } catch (err) {
    if (err instanceof ApiHttpError) throw err;
    throw new ApiHttpError(400, 'INVALID_JSON', 'Malformed JSON request body.');
  }
}
