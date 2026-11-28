import { globals } from '../configs/globals.js';
import { Envs } from '../configs/envs.js';
import { diagnosticCredentialKey, diagnosticSecrets, limitDiagnosticText, redactDiagnosticText, stringifyDiagnosticValue } from './diagnostics-util.js';

const MAX_LOG_MESSAGE_BYTES = 8 * 1024;

export function getDiagnosticSecrets() {
  return diagnosticSecrets(globals.originalEnvVars,
    key => diagnosticCredentialKey(key) || globals.envVarConfig?.[key]?.sensitive === true || Envs.sensitiveKeys.has(key));
}

export function appendDiagnosticLog(level, message, timestamp = new Date().toISOString()) {
  const sanitized = limitDiagnosticText(redactDiagnosticText(message, getDiagnosticSecrets()), MAX_LOG_MESSAGE_BYTES);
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

export function formatLogMessage(message) {
  try {
    const parsed = JSON.parse(message);
    return JSON.stringify(parsed, null, 2).replace(/\n/g, "\n    ");
  } catch {
    return message;
  }
}
