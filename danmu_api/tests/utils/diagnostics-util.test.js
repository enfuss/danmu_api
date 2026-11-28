import assert from 'node:assert/strict';
import test from 'node:test';
import { diagnosticRoute, sanitizeRequestRecord, sanitizeTrace, utf8Size } from '../../utils/diagnostics-util.js';

test('legacy request records retain only bounded metadata', () => {
  const record = sanitizeRequestRecord({
    requestId: 'old-4',
    interface: 'https://example.test/private-token/api/v2/comment/123?keyword=private',
    headers: { cookie: 'private' },
    params: { fileName: 'private' },
    clientIp: '1.2.3.4',
    statusCode: 404,
  });
  assert.equal(record.interface, '/api/v2/comment/:id');
  assert.equal(record.statusCode, 404);
  assert.equal(record.clientIp, '1.2.3.4');
  assert.doesNotMatch(JSON.stringify(record), /private|params|headers/);
  assert.equal(diagnosticRoute('/api/v2/match/unknown', 'POST'), null);
});

test('oversized traces keep operational metadata and stay within the UTF-8 budget', () => {
  const trace = sanitizeTrace({
    id: 'trace-1',
    path: '/api/v2/match',
    method: 'POST',
    statusCode: 200,
    steps: Array.from({ length: 100 }, () => ({
      name: '搜索', ms: 1, status: 'ok', outputs: { count: 1 },
      inputs: { candidate: '幕'.repeat(1000) },
    })),
  });
  assert.equal(trace.truncated, true);
  assert.equal(trace.statusCode, 200);
  assert.equal(trace.steps[0].outputs.count, 1);
  assert.ok(utf8Size(JSON.stringify(trace)) <= 48 * 1024);
});

test('trace snapshots redact nested credentials and embedded URL parameters', () => {
  const trace = sanitizeTrace({
    id: 'trace-2', path: '/api/v2/match', query: '?name=unsaved-query', method: 'POST',
    steps: [{
      name: '搜索',
      inputs: { cookie: 'private-cookie', url: 'https://user:pass@example.test/?key=private-key#private-fragment' },
      error: 'upstream echoed secret-value',
    }],
  }, ['secret-value']);
  assert.equal(trace.query, '');
  assert.equal(trace.steps[0].inputs.url, 'https://example.test/');
  assert.doesNotMatch(JSON.stringify(trace), /private-|secret-value|unsaved-query/);
});
