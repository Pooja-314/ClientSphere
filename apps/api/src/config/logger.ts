const SENSITIVE_KEYS = new Set([
  'password', 'password_hash', 'token', 'accessToken', 'refreshToken',
  'authorization', 'apiKey', 'api_key', 'secret', 'jwt', 'creditCard'
]);

function redact(obj: unknown): unknown {
  if (obj === null || obj === undefined) return obj;
  if (typeof obj !== 'object') return obj;
  if (Array.isArray(obj)) return obj.map(redact);
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    if (SENSITIVE_KEYS.has(k) || k.toLowerCase().includes('secret') || k.toLowerCase().includes('password')) {
      out[k] = '[REDACTED]';
    } else {
      out[k] = typeof v === 'object' ? redact(v) : v;
    }
  }
  return out;
}

export const logger = {
  info(message: string, meta?: Record<string, unknown>) {
    if (process.env.NODE_ENV === 'test' && process.env.LOG_LEVEL !== 'debug') return;
    console.log(JSON.stringify({ level: 'info', ts: new Date().toISOString(), message, ...(meta ? { meta: redact(meta) } : {}) }));
  },
  warn(message: string, meta?: Record<string, unknown>) {
    if (process.env.NODE_ENV === 'test' && process.env.LOG_LEVEL !== 'debug') return;
    console.warn(JSON.stringify({ level: 'warn', ts: new Date().toISOString(), message, ...(meta ? { meta: redact(meta) } : {}) }));
  },
  error(message: string, meta?: Record<string, unknown>) {
    console.error(JSON.stringify({ level: 'error', ts: new Date().toISOString(), message, ...(meta ? { meta: redact(meta) } : {}) }));
  },
};
