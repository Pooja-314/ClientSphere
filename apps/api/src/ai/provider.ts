import { env } from '../config/env.js';

export interface LlmRequest {
  systemPrompt: string;
  userPrompt: string;
  promptVersion?: string;
  maxTokens?: number;
  structuredContext?: {
    verifiedFacts?: string[];
    recommendations?: string[];
    citations?: Array<{ type: string; id: string; label: string }>;
  };
}

export interface LlmResponse {
  content: string;
  provider: string;
  model: string;
  promptVersion: string;
  latencyMs: number;
  promptTokens: number;
  completionTokens: number;
  estimatedCostUsd: number;
  verifiedFacts: string[];
  recommendations: string[];
  citations: Array<{ type: string; id: string; label: string }>;
}

export async function generateCompletion(req: LlmRequest): Promise<LlmResponse> {
  const start = Date.now();
  const promptVersion = req.promptVersion || env.aiPromptVersion;

  if (env.aiProvider === 'openai_compatible' && env.aiApiKey) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), env.aiTimeoutMs);
    try {
      const resp = await fetch(`${env.aiApiBaseUrl.replace(/\/$/, '')}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${env.aiApiKey}`,
        },
        body: JSON.stringify({
          model: env.aiModel,
          max_tokens: req.maxTokens ?? env.aiMaxTokens,
          temperature: 0.2,
          messages: [
            { role: 'system', content: req.systemPrompt },
            { role: 'user', content: req.userPrompt },
          ],
        }),
        signal: controller.signal,
      });

      if (!resp.ok) {
        throw new Error(`LLM provider returned HTTP ${resp.status}`);
      }

      const data = (await resp.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
        usage?: { prompt_tokens?: number; completion_tokens?: number };
      };
      const content = data.choices?.[0]?.message?.content || 'No response generated.';
      const pTok = data.usage?.prompt_tokens ?? Math.ceil(req.userPrompt.length / 4);
      const cTok = data.usage?.completion_tokens ?? Math.ceil(content.length / 4);
      return {
        content,
        provider: 'openai_compatible',
        model: env.aiModel,
        promptVersion,
        latencyMs: Date.now() - start,
        promptTokens: pTok,
        completionTokens: cTok,
        estimatedCostUsd: Number(((pTok * 0.00000015) + (cTok * 0.0000006)).toFixed(6)),
        verifiedFacts: req.structuredContext?.verifiedFacts || [],
        recommendations: req.structuredContext?.recommendations || [],
        citations: req.structuredContext?.citations || [],
      };
    } finally {
      clearTimeout(timer);
    }
  }

  // Deterministic Mock Provider (default when no external API key is configured)
  const facts = req.structuredContext?.verifiedFacts || [];
  const recs = req.structuredContext?.recommendations || [];
  const citations = req.structuredContext?.citations || [];

  const sections: string[] = [];
  if (facts.length > 0) {
    sections.push(`**Verified CRM Facts (Grounded):**\n${facts.map((f) => `- ${f}`).join('\n')}`);
  } else {
    sections.push('**Verified CRM Facts:**\n- No matching authorized records were found for this query.');
  }
  if (recs.length > 0) {
    sections.push(`**AI Recommendations (Unverified Suggestions):**\n${recs.map((r) => `- ${r}`).join('\n')}`);
  }

  const content = sections.join('\n\n');
  const pTok = Math.ceil((req.systemPrompt.length + req.userPrompt.length) / 4);
  const cTok = Math.ceil(content.length / 4);

  return {
    content,
    provider: 'mock',
    model: 'clientsphere-deterministic-v1',
    promptVersion,
    latencyMs: Math.max(12, Date.now() - start),
    promptTokens: pTok,
    completionTokens: cTok,
    estimatedCostUsd: 0,
    verifiedFacts: facts,
    recommendations: recs,
    citations,
  };
}
