export const DIAGNOSTIC_FILE_LIMITS = new Map([
  ['reqRecords', 200_000],
  ['pipelineTraces', 10_000_000],
  ['todayReqNum', 128],
]);

const MAX_TRACE_BYTES = 48 * 1024;

function utf8Width(character) {
  const code = character.codePointAt(0);
  if (code < 0x80) return 1;
  if (code < 0x800) return 2;
  return code < 0x10000 ? 3 : 4;
}

export function utf8Size(text) {
  let length = 0;
  for (const character of text) length += utf8Width(character);
  return length;
}

export function limitDiagnosticText(value, bytes) {
  const text = String(value);
  let end = 0;
  for (const character of text) {
    bytes -= utf8Width(character);
    if (bytes < 0) break;
    end += character.length;
  }
  return text.slice(0, end);
}

export function diagnosticRoute(path, method) {
  if ((method === 'GET' || method === 'POST') && (
    path === '/' || path === '/danmaku' || path === '/api/v2/fongmi/danmaku'
  )) return path;
  if (method === 'GET') {
    if (/^\/api\/v2\/(?:search\/(?:anime|episodes)|(?:ext)?comment)$/.test(path)) return path;
    if (/^\/api\/v2\/(?:bangumi|comment)\//.test(path)) return path.split('/').slice(0, 4).join('/') + '/:id';
    if (/^\/api(?:\/v2)?\/favorite\/list$/.test(path)) return '/api/v2/favorite/list';
  }
  if (method === 'POST') {
    if (path === '/api/v2/match' || path === '/api/v2/segmentcomment') return path;
    if (/^\/api(?:\/v2)?\/favorite\/(?:add|refresh|schedule|remove)$/.test(path)) {
      return '/api/v2/favorite/' + path.split('/').pop();
    }
  }
  return null;
}

export function diagnosticIp(value) {
  const ip = String(value ?? '').replace(/^([\da-f:.]*:[\da-f:.]+)%[\w.-]+$/i, '$1');
  return /^(?:\d{1,3}\.){3}\d{1,3}$/.test(ip) || (ip.includes(':') && /^[\da-f:.]{2,45}$/i.test(ip))
    ? ip : 'unknown';
}

// Legacy request records may have included a complete URL and credentials in its path.
function restoredRoute(value, method) {
  try {
    const { pathname } = new URL(String(value || '/'), 'http://localhost');
    const path = pathname.replace(/\/{2,}/g, '/').replace(/\/$/, '') || '/';
    return diagnosticRoute(path, method)
      || diagnosticRoute(path.replace(/^\/[^/]+(?=\/)/, ''), method)
      || '/';
  } catch {
    return '/';
  }
}

function safeId(id) {
  if (typeof id !== 'string' && typeof id !== 'number') return null;
  const text = String(id ?? '');
  return /^[a-z0-9-]{1,64}$/i.test(text) ? text : null;
}

export function sanitizeRequestRecord(record) {
  const method = record.method === 'POST' ? 'POST' : 'GET';
  const time = record.timestamp ?? record.time;
  const timestamp = new Date(typeof time === 'string' || typeof time === 'number' ? time : NaN);
  return {
    requestId: safeId(record.requestId),
    interface: restoredRoute(record.interface ?? record.path, method),
    timestamp: Number.isNaN(timestamp.getTime()) ? null : timestamp.toISOString(),
    method,
    clientIp: diagnosticIp(record.clientIp),
    statusCode: Number.isInteger(record.statusCode) && record.statusCode >= 100 && record.statusCode <= 599
      ? record.statusCode : null,
  };
}

export function diagnosticCredentialKey(key) {
  return /^(?:token|admintoken|accesstoken|refreshtoken|apikey|authorization|auth|cookie|setcookie|secret|password|passwd|sign|signature|sig|key|mh5tk|mh5tkenc)$/i
    .test(key.replace(/[_-]/g, ''));
}

export function stringifyDiagnosticValue(value) {
  try {
    return JSON.stringify(value, (key, item) => diagnosticCredentialKey(key) ? '***' : item);
  } catch {
    return '"[unserializable]"';
  }
}

export function diagnosticSecrets(values, isSensitive) {
  return [...new Set(Object.entries(values || {})
    .filter(([key, value]) => isSensitive(key) && typeof value === 'string' && value.length >= 3)
    .map(([, value]) => value))].sort((a, b) => b.length - a.length);
}

export function redactDiagnosticText(value, secrets = []) {
  let text = String(value);
  for (const secret of secrets) text = text.replaceAll(secret, '***');
  return text.replace(/https?:\/\/[^\s"'<>]+/gi, raw => {
    try {
      const url = new URL(raw);
      url.username = '';
      url.password = '';
      url.search = '';
      url.hash = '';
      return url.href;
    } catch {
      return '[url]';
    }
  });
}

export function sanitizeTrace(trace, secrets) {
  let remaining = 6_000;
  function sanitize(value, depth) {
    if (--remaining < 0 || depth > 10) return undefined;
    if (typeof value === 'string') return limitDiagnosticText(redactDiagnosticText(value, secrets), 2048);
    if (value == null || typeof value === 'number' || typeof value === 'boolean') return value;
    if (Array.isArray(value)) return value.slice(0, 200).map(item => sanitize(item, depth + 1));
    if (typeof value !== 'object') return undefined;
    const result = Object.create(null);
    for (const [key, item] of Object.entries(value)) {
      if (remaining <= 0) break;
      if (key.length > 128 || key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
      const safeKey = redactDiagnosticText(key, secrets);
      result[safeKey] = diagnosticCredentialKey(key) ? '***' : sanitize(item, depth + 1);
    }
    return result;
  }
  const { method, interface: path, clientIp, statusCode } = sanitizeRequestRecord(trace);
  const number = value => Number.isFinite(value) && value >= 0 ? value : 0;
  return capTrace({
    id: safeId(trace.id),
    method, path, clientIp, statusCode,
    timestamp: number(trace.timestamp),
    totalMs: number(trace.totalMs),
    prepareMs: number(trace.prepareMs),
    handlerMs: number(trace.handlerMs),
    query: '',
    steps: (sanitize(Array.isArray(trace.steps) ? trace.steps : [], 0) || [])
      .filter(step => step && typeof step.name === 'string'),
    configs: sanitize(trace.configs ?? {}, 0) || {},
    truncated: trace.truncated === true || remaining <= 0 || undefined,
  });
}

export function capTrace(trace) {
  if (utf8Size(JSON.stringify(trace)) <= MAX_TRACE_BYTES) return trace;
  const { id, method, path, clientIp, statusCode, timestamp, totalMs, prepareMs, handlerMs } = trace;
  return {
    id: safeId(id), method, path: restoredRoute(path, method), clientIp: diagnosticIp(clientIp),
    statusCode, timestamp, totalMs, prepareMs, handlerMs, query: '', configs: {},
    steps: (trace.steps || []).slice(0, 50).map(step => ({
      name: limitDiagnosticText(step?.name || '', 96),
      ms: Number.isFinite(step?.ms) ? step.ms : 0,
      status: /^(?:ok|hit|miss|skip|fail|empty)$/.test(step?.status) ? step.status : undefined,
      outputs: Number.isFinite(step?.outputs?.count) ? { count: step.outputs.count } : undefined,
    })),
    truncated: true,
  };
}
