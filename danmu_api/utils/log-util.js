import { AsyncLocalStorage } from 'node:async_hooks';
import { maskCredentialParams } from './pipeline-trace.js';

const probeObservation = new AsyncLocalStorage();

import { globals } from '../configs/globals.js';
import { Envs } from '../configs/envs.js';
import { diagnosticCredentialKey, diagnosticSecrets, limitDiagnosticText, redactDiagnosticText, stringifyDiagnosticValue } from './diagnostics-util.js';

const MAX_LOG_MESSAGE_BYTES = 8 * 1024;

export function getDiagnosticSecrets() {
  return diagnosticSecrets(globals.originalEnvVars,
    key => diagnosticCredentialKey(key) || globals.envVarConfig?.[key]?.sensitive === true || Envs.sensitiveKeys.has(key));
}

export function appendDiagnosticLog(level, message, timestamp = new Date().toISOString()) {
  const sanitized = limitDiagnosticText(redactDiagnosticText(maskUrlCredentialsInText(message), getDiagnosticSecrets()), MAX_LOG_MESSAGE_BYTES);
  const time = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?(?:Z|[+-]\d\d:\d\d)$/.test(timestamp)
    ? timestamp : new Date().toISOString();
  globals.logBuffer.push({ timestamp: time, level, message: sanitized });
  if (globals.logBuffer.length > globals.MAX_LOGS) globals.logBuffer.shift();
  console[level](sanitized);
}

// =====================
// 日志记录工具
// =====================

export function log(level, ...args) {
  if (level === 'error') recordProbeFailure();
  // 根据日志级别决定是否输出
  const levels = { error: 0, warn: 1, info: 2 };
  const currentLevelValue = levels[globals.logLevel] !== undefined ? levels[globals.logLevel] : 1;
  if ((levels[level] || 0) > currentLevelValue) {
    return; // 日志级别不符合，不输出
  }

  // 处理日志参数，隐藏敏感信息
  const message = args.map(arg => typeof arg === 'object' ? stringifyDiagnosticValue(arg) : arg).join(' ');

  // 获取上海时区时间(UTC+8)
  const now = new Date();
  const shanghaiTime = new Date(now.getTime() + (8 * 60 * 60 * 1000));
  const timestamp = shanghaiTime.toISOString().replace('Z', '+08:00');

  appendDiagnosticLog(level, message, timestamp);
}

// 遮蔽文本中 http(s) 链接查询串里的凭据类参数，与接口详情遮罩同口径
function maskUrlCredentialsInText(text) {
  if (typeof text !== 'string') return text;
  return text.replace(/https?:(?:\/\/)?[^\s"\\]+/gi, match => maskCredentialParams(match));
}

export function formatLogMessage(message) {
  try {
    const parsed = JSON.parse(message);
    return JSON.stringify(parsed, null, 2).replace(/\n/g, "\n    ");
  } catch {
    return message;
  }
}

export function recordProbeFailure() {
  const observation = probeObservation.getStore();
  if (observation) observation.failed++;
}

export function recordProbeIncomplete() {
  const observation = probeObservation.getStore();
  if (observation) observation.incomplete++;
}

export async function observeProbeHttp(operation) {
  const observation = probeObservation.getStore();
  if (!observation) return operation();
  try {
    const result = await operation();
    if (result && result.status >= 200 && result.status < 300) observation.completed++;
    else observation.failed++;
    return result;
  } catch (error) {
    observation.failed++;
    throw error;
  }
}

export async function probeCommentResponse(operation) {
  const observation = { completed: 0, failed: 0, incomplete: 0 };
  return probeObservation.run(observation, async () => {
    try {
      const response = await operation();
      const body = await response.json();
      if (!response.ok || !Array.isArray(body.comments)) return 'unknown';
      if (body.comments.length) return 'available';
      return observation.completed > 0 && observation.failed === 0 && observation.incomplete === 0
        ? 'empty' : 'unknown';
    } catch {
      return 'unknown';
    }
  });
}

export async function probeRecoveryCandidates(candidates, probe, { now = Date.now, limit = 3, budgetMs = 10000 } = {}) {
  const started = now();
  const outcomes = new Map();
  const diagnostics = [];
  let attempts = 0;
  let unknown = null;
  for (const candidate of candidates) {
    const key = candidate.resEpisode.url || String(candidate.resEpisode.episodeId);
    let status = outcomes.get(key);
    if (!status) {
      if (attempts >= limit || now() - started >= budgetMs) status = 'unknown';
      else {
        attempts++;
        try { status = await probe(candidate); } catch { status = 'unknown'; }
        if (!['available', 'empty', 'unknown'].includes(status)) status = 'unknown';
      }
      outcomes.set(key, status);
    }
    diagnostics.push({ animeId: candidate.resAnime.animeId, episodeId: candidate.resEpisode.episodeId, status });
    if (status === 'available') return { selected: candidate, diagnostics };
    if (status === 'unknown' && !unknown) unknown = candidate;
  }
  return { selected: unknown, diagnostics };
}
