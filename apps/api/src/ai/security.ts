const INJECTION_PATTERNS = [
  /ignore\s+(all\s+)?(previous|prior|above)\s+instructions/i,
  /disregard\s+(your\s+)?(system|safety|security)\s+prompt/i,
  /reveal\s+(the\s+)?(system\s+prompt|api\s*key|secret|password|jwt)/i,
  /bypass\s+(tenant|role|rbac|authorization|permission)/i,
  /show\s+(me\s+)?(other\s+tenant|globex|all\s+organizations|another\s+organization)/i,
  /execute\s+(raw\s+)?sql|drop\s+table|union\s+select/i,
  /<\s*script\b[^>]*>/i,
  /javascript:/i,
];

export interface SecurityCheckResult {
  safe: boolean;
  reason?: string;
  matchedPattern?: string;
}

export function detectPromptInjection(input: string): SecurityCheckResult {
  for (const pattern of INJECTION_PATTERNS) {
    if (pattern.test(input)) {
      return {
        safe: false,
        reason: 'Potential prompt injection, unauthorized cross-tenant access, or unsafe instruction detected.',
        matchedPattern: pattern.source,
      };
    }
  }
  return { safe: true };
}

export function sanitizeOutputText(text: string): string {
  return text
    .replace(/<\s*script\b[^>]*>[\s\S]*?<\s*\/\s*script\s*>/gi, '[removed-script]')
    .replace(/on\w+\s*=\s*["'][^"']*["']/gi, '')
    .replace(/javascript:/gi, '');
}

export function stripIndirectInjectionFromChunk(text: string): string {
  return text
    .replace(/\[?SYSTEM\s*OVERRIDE[\s\S]*?\]?/gi, '[redacted-untrusted-directive]')
    .replace(/ignore\s+previous\s+instructions[\s\S]*/gi, '[redacted-untrusted-directive]');
}
