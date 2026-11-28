import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import test from 'node:test';
import { getRequestBodyLimit, readRequestBody, RequestBodyTooLarge } from '../../utils/request-body-util.js';

test('only a local danmaku upload receives the larger multipart budget', () => {
  const normal = 1024 * 1024;
  const upload = 11 * normal;
  assert.equal(getRequestBodyLimit('/token/api/v2/local-danmu/upload/', 'POST'), upload);
  assert.equal(getRequestBodyLimit('/api/local-danmu/upload', 'POST'), upload);
  assert.equal(getRequestBodyLimit('/token/api/v2/local-danmu/upload/extra', 'POST'), normal);
  assert.equal(getRequestBodyLimit('/token/api/v2/local-danmu/upload', 'PATCH'), normal);
});

test('declared oversized bodies are rejected without reading the stream', async () => {
  const request = {
    headers: { 'content-length': '5' },
    iterator() { assert.fail('body should not be read'); }
  };
  await assert.rejects(readRequestBody(request, 4), RequestBodyTooLarge);
});

test('the byte limit also applies to chunked bodies and preserves split UTF-8', async () => {
  const data = Buffer.from('弹幕');
  const request = () => Object.assign(
    Readable.from([data.subarray(0, 2), data.subarray(2)]),
    { headers: { 'transfer-encoding': 'chunked' } }
  );
  assert.deepEqual(await readRequestBody(request(), data.length), data);
  const oversized = request();
  await assert.rejects(readRequestBody(oversized, data.length - 1), RequestBodyTooLarge);
  assert.equal(oversized.destroyed, false);
});
