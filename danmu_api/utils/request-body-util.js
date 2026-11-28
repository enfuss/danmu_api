const JSON_BODY_LIMIT = 1024 * 1024;
// The upload handler allows a 10 MiB file. Budget separately for multipart headers and fields.
const UPLOAD_BODY_LIMIT = 11 * 1024 * 1024;

export class RequestBodyTooLarge extends Error {}

export function getRequestBodyLimit(pathname, method) {
  const path = pathname.replace(/\/{2,}/g, '/').replace(/\/+$/, '');
  return method === 'POST' && /^(?:\/[^/]+)?\/api(?:\/v2)?\/local-danmu\/upload$/.test(path)
    ? UPLOAD_BODY_LIMIT
    : JSON_BODY_LIMIT;
}

export async function readRequestBody(req, limit) {
  if (Number(req.headers['content-length']) > limit) throw new RequestBodyTooLarge();

  const chunks = [];
  let size = 0;
  // Leave the socket intact when stopping early so the caller can send a 413.
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > limit) throw new RequestBodyTooLarge();
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, size);
}
