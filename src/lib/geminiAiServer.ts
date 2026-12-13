import crypto from 'node:crypto';
import type express from 'express';
import { GoogleGenAI } from '@google/genai';

const TELEMETRY_USER_AGENT = 'aistudio-build';
const EMBEDDING_MODEL = 'gemini-embedding-2';
const DECISION_MODEL = 'gemini-decision-1';
const RESEARCH_MODEL = 'gemini-4-hydrogen';

function resolveGeminiApiKey(): string {
  return (process.env.GEMINI_API_KEY || '').trim();
}

function getSharedAiClient(): GoogleGenAI {
  const apiKey = resolveGeminiApiKey();
  if (!apiKey) {
    throw new AiEndpointError(
      503,
      'GEMINI_API_KEY_MISSING',
      'GEMINI_API_KEY is not configured in server environment secrets.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': TELEMETRY_USER_AGENT,
      },
    },
  });
}

function getDecisionsAiClient(): GoogleGenAI {
  const apiKey = resolveGeminiApiKey();
  if (!apiKey) {
    throw new AiEndpointError(
      503,
      'GEMINI_API_KEY_MISSING',
      'GEMINI_API_KEY is not configured in server environment secrets.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: {
        'User-Agent': TELEMETRY_USER_AGENT,
      },
    },
  });
}

class AiEndpointError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function extractUpstreamError(err: unknown): { status: number; code: string; message: string } {
  if (err instanceof AiEndpointError) {
    return { status: err.status, code: err.code, message: err.message };
  }
  const obj = typeof err === 'object' && err !== null ? (err as Record<string, unknown>) : {};
  const rawStatus =
    typeof obj.status === 'number'
      ? obj.status
      : typeof obj.code === 'number'
      ? obj.code
      : 500;
  const message =
    err instanceof Error
      ? err.message
      : typeof obj.message === 'string'
      ? obj.message
      : 'Gemini API request failed.';

  if (
    rawStatus === 429 ||
    /RESOURCE_EXHAUSTED|429|quota/i.test(message)
  ) {
    return {
      status: 429,
      code: 'RESOURCE_EXHAUSTED',
      message: `API quota or rate limit reached: ${message}`,
    };
  }
  if (rawStatus === 403 || /PERMISSION_DENIED/i.test(message)) {
    return {
      status: 403,
      code: 'PERMISSION_DENIED',
      message: `Permission denied by Gemini API. Check Settings > Secrets: ${message}`,
    };
  }
  if (rawStatus === 400 || /INVALID_ARGUMENT|safety|content_blocked/i.test(message)) {
    return {
      status: 400,
      code: 'BAD_REQUEST',
      message,
    };
  }
  if (rawStatus === 404 || /NOT_FOUND/i.test(message)) {
    return {
      status: 404,
      code: 'NOT_FOUND',
      message,
    };
  }
  return {
    status: rawStatus >= 400 && rawStatus < 600 ? rawStatus : 500,
    code: 'AI_UPSTREAM_ERROR',
    message,
  };
}

// Bounded in-memory embedding cache keyed by SHA-256 digest of text
const MAX_EMBEDDING_CACHE = 2500;
const embeddingCache = new Map<string, number[]>();

function digestText(text: string): string {
  return crypto.createHash('sha256').update(text).digest('hex');
}

function setCachedEmbedding(key: string, vec: number[]): void {
  if (embeddingCache.size >= MAX_EMBEDDING_CACHE) {
    const oldestKey = embeddingCache.keys().next().value;
    if (oldestKey) embeddingCache.delete(oldestKey);
  }
  embeddingCache.set(key, vec);
}

function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i++) {
    const va = a[i];
    const vb = b[i];
    dot += va * vb;
    normA += va * va;
    normB += vb * vb;
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

export interface SearchCandidateInput {
  id: string;
  entityType: 'onu' | 'customer' | 'alert' | 'workorder' | 'splitter';
  title: string;
  subtitle?: string;
  searchableText: string;
  meta?: Record<string, unknown>;
}

export type DecisionQuestionSpec =
  | {
      type: 'noul';
      instructions: string;
      criteria?: {
        true_description?: string;
        false_description?: string;
      };
    }
  | {
      type: 'choice';
      instructions: string;
      criteria: Record<string, string>;
    }
  | {
      type: 'score';
      instructions: string;
      criteria: string[];
    };

export interface DecisionBatchItem {
  itemId: string;
  label: string;
  payload: unknown;
  imageBase64?: string;
  imageMimeType?: string;
}

function extractFullOutputFromSteps(steps: unknown): {
  fullOutput: string;
  thoughtSummaries: string[];
  toolActivity: Array<{ type: string; summary: string }>;
} {
  let fullOutput = '';
  const thoughtSummaries: string[] = [];
  const toolActivity: Array<{ type: string; summary: string }> = [];

  if (!Array.isArray(steps)) {
    return { fullOutput, thoughtSummaries, toolActivity };
  }

  for (const rawStep of steps) {
    const step = rawStep as Record<string, unknown>;
    const stepType = typeof step.type === 'string' ? step.type : '';

    if (stepType === 'model_output' && Array.isArray(step.content)) {
      for (const rawPart of step.content) {
        const part = rawPart as Record<string, unknown>;
        if (part.type === 'text' && typeof part.text === 'string') {
          fullOutput += part.text;
        }
      }
    } else if (stepType === 'thought' && Array.isArray(step.summary)) {
      const thoughtText = step.summary
        .map((c) => {
          const obj = c as Record<string, unknown>;
          return typeof obj.text === 'string' ? obj.text : '';
        })
        .join('')
        .trim();
      if (thoughtText) {
        thoughtSummaries.push(thoughtText);
      }
    } else if (stepType === 'google_search_call') {
      const queries = Array.isArray((step.arguments as Record<string, unknown> | undefined)?.queries)
        ? ((step.arguments as Record<string, unknown>).queries as unknown[])
            .filter((q): q is string => typeof q === 'string')
            .join(', ')
        : '';
      toolActivity.push({
        type: 'google_search',
        summary: queries ? `Search: ${queries}` : 'Executed Google Search lookup',
      });
    } else if (stepType === 'url_context_call') {
      const urls = Array.isArray((step.arguments as Record<string, unknown> | undefined)?.urls)
        ? ((step.arguments as Record<string, unknown>).urls as unknown[])
            .filter((u): u is string => typeof u === 'string')
            .join(', ')
        : '';
      toolActivity.push({
        type: 'url_context',
        summary: urls ? `Read URL: ${urls}` : 'Fetched URL context',
      });
    }
  }

  return { fullOutput: fullOutput.trim(), thoughtSummaries, toolActivity };
}

export function mountGeminiAiRoutes(app: express.Application, jsonParser: express.RequestHandler): void {
  // 1. Smart Search & Match (gemini-embedding-2)
  app.post('/api/ai/smart-search', jsonParser, async (req, res) => {
    try {
      const ai = getSharedAiClient();
      const queryText = typeof req.body?.queryText === 'string' ? req.body.queryText.trim() : '';
      const queryImageBase64 =
        typeof req.body?.queryImageBase64 === 'string' ? req.body.queryImageBase64.trim() : '';
      const queryImageMimeType =
        typeof req.body?.queryImageMimeType === 'string'
          ? req.body.queryImageMimeType.trim()
          : 'image/jpeg';
      const topK =
        typeof req.body?.topK === 'number' && Number.isFinite(req.body.topK)
          ? Math.max(1, Math.min(50, Math.round(req.body.topK)))
          : 15;
      const rawItems = Array.isArray(req.body?.items)
        ? (req.body.items as SearchCandidateInput[])
        : [];

      if (!queryText && !queryImageBase64) {
        return res.status(400).json({
          ok: false,
          code: 'EMPTY_QUERY',
          error: 'Provide a search query or attach an image to run Smart Search.',
        });
      }
      if (rawItems.length === 0) {
        return res.status(400).json({
          ok: false,
          code: 'EMPTY_CORPUS',
          error: 'No searchable OLT/customer records were provided.',
        });
      }

      const items = rawItems
        .filter((it) => it && typeof it.id === 'string' && typeof it.searchableText === 'string')
        .slice(0, 400);

      // Step A: Embed query (supports text + optional inline image)
      const queryContents: Array<
        string | { inlineData: { data: string; mimeType: string } }
      > = [];
      if (queryText) {
        queryContents.push(queryText);
      } else {
        queryContents.push(
          'Match optical network fault, fiber cable, ONU hardware, or subscriber record'
        );
      }
      if (queryImageBase64) {
        queryContents.push({
          inlineData: {
            data: queryImageBase64,
            mimeType: queryImageMimeType || 'image/jpeg',
          },
        });
      }

      const queryEmbedResp = await ai.models.embedContent({
        model: EMBEDDING_MODEL,
        contents: queryContents,
      });
      const queryVector = queryEmbedResp.embeddings?.[0]?.values;
      if (!Array.isArray(queryVector) || queryVector.length === 0) {
        return res.status(502).json({
          ok: false,
          code: 'EMPTY_EMBEDDING',
          error: 'Embedding model returned an empty vector for the search query.',
        });
      }

      // Step B: Resolve cached or fresh embeddings for candidate records
      const itemVectors = new Map<string, number[]>();
      const uncached: Array<{ item: SearchCandidateInput; digest: string }> = [];

      for (const item of items) {
        const normalized = item.searchableText.slice(0, 2000);
        const digest = digestText(normalized);
        const cached = embeddingCache.get(digest);
        if (cached) {
          itemVectors.set(item.id, cached);
        } else {
          uncached.push({ item: { ...item, searchableText: normalized }, digest });
        }
      }

      const BATCH_SIZE = 25;
      for (let i = 0; i < uncached.length; i += BATCH_SIZE) {
        const chunk = uncached.slice(i, i + BATCH_SIZE);
        const batchResp = await ai.models.embedContent({
          model: EMBEDDING_MODEL,
          contents: chunk.map((c) => c.item.searchableText),
        });
        const vectors = batchResp.embeddings || [];
        for (let j = 0; j < chunk.length; j++) {
          const vec = vectors[j]?.values;
          if (Array.isArray(vec) && vec.length > 0) {
            setCachedEmbedding(chunk[j].digest, vec);
            itemVectors.set(chunk[j].item.id, vec);
          }
        }
      }

      const ranked = items
        .map((item) => {
          const vec = itemVectors.get(item.id);
          const similarity = vec ? cosineSimilarity(queryVector, vec) : -1;
          return {
            id: item.id,
            entityType: item.entityType,
            title: item.title,
            subtitle: item.subtitle || '',
            similarity,
            matchPercent: Math.max(0, Math.min(100, Math.round(((similarity + 1) / 2) * 100))),
            meta: item.meta || {},
          };
        })
        .filter((r) => r.similarity > -1)
        .sort((a, b) => b.similarity - a.similarity)
        .slice(0, topK);

      return res.json({
        ok: true,
        model: EMBEDDING_MODEL,
        evaluatedCount: items.length,
        cacheHits: items.length - uncached.length,
        freshEmbeddings: uncached.length,
        results: ranked,
      });
    } catch (err) {
      const parsed = extractUpstreamError(err);
      return res.status(parsed.status).json({
        ok: false,
        code: parsed.code,
        error: parsed.message,
      });
    }
  });

  // 2. Sort, Score & Decide (gemini-decision-1 via v1beta decisionsAi)
  app.post('/api/ai/decisions', jsonParser, async (req, res) => {
    try {
      const decisionsAi = getDecisionsAiClient();
      const questions = req.body?.questions as Record<string, DecisionQuestionSpec> | undefined;
      const items = Array.isArray(req.body?.items)
        ? (req.body.items as DecisionBatchItem[])
        : [];

      if (!questions || typeof questions !== 'object' || Object.keys(questions).length === 0) {
        return res.status(400).json({
          ok: false,
          code: 'INVALID_QUESTIONS',
          error: 'At least one calibrated decision question is required.',
        });
      }
      if (items.length === 0) {
        return res.status(400).json({
          ok: false,
          code: 'EMPTY_ITEMS',
          error: 'Provide at least one OLT/customer/incident item to evaluate.',
        });
      }

      const cappedItems = items.slice(0, 20);
      const results: Array<{
        itemId: string;
        label: string;
        answers: Record<string, unknown>;
        promptFeedback?: unknown;
        totalOutputTokens: number;
      }> = [];

      // Bounded concurrency of 4 for crisp throughput without bursting rate limits
      const CONCURRENCY = 4;
      for (let i = 0; i < cappedItems.length; i += CONCURRENCY) {
        const slice = cappedItems.slice(i, i + CONCURRENCY);
        const batchOut = await Promise.all(
          slice.map(async (item) => {
            const inputBlocks: Array<
              | { type: 'text'; text: string }
              | {
                  type: 'image';
                  data: string;
                  mime_type: string;
                  resolution: 'low' | 'medium' | 'high';
                }
            > = [
              {
                type: 'text',
                text:
                  typeof item.payload === 'string'
                    ? item.payload
                    : JSON.stringify(item.payload),
              },
            ];

            if (item.imageBase64) {
              inputBlocks.push({
                type: 'image',
                data: item.imageBase64,
                mime_type: item.imageMimeType || 'image/jpeg',
                resolution: 'medium',
              });
            }

            const decisionResp = await decisionsAi.decisions.create({
              model: DECISION_MODEL,
              input: inputBlocks,
              questions: questions as unknown as Parameters<
                typeof decisionsAi.decisions.create
              >[0]['questions'],
            });

            if (!decisionResp.answers) {
              throw new AiEndpointError(
                400,
                'DECISION_BLOCKED_OR_EMPTY',
                decisionResp.prompt_feedback
                  ? `Decision evaluation blocked: ${JSON.stringify(decisionResp.prompt_feedback)}`
                  : 'Decision API returned no answers for input.'
              );
            }

            return {
              itemId: item.itemId,
              label: item.label,
              answers: decisionResp.answers as Record<string, unknown>,
              promptFeedback: decisionResp.prompt_feedback,
              totalOutputTokens: decisionResp.usage?.total_output_tokens ?? 0,
            };
          })
        );
        results.push(...batchOut);
      }

      return res.json({
        ok: true,
        model: DECISION_MODEL,
        evaluatedCount: results.length,
        results,
      });
    } catch (err) {
      const parsed = extractUpstreamError(err);
      return res.status(parsed.status).json({
        ok: false,
        code: parsed.code,
        error: parsed.message,
      });
    }
  });

  // 3. Web-Grounded Technical Research (gemini-4-hydrogen + google_search + url_context via SSE)
  app.post('/api/ai/research/stream', jsonParser, async (req, res) => {
    const query = typeof req.body?.query === 'string' ? req.body.query.trim() : '';
    const referenceUrls = Array.isArray(req.body?.urls)
      ? (req.body.urls as unknown[])
          .filter((u): u is string => typeof u === 'string' && /^https?:\/\//i.test(u.trim()))
          .map((u) => u.trim())
          .slice(0, 5)
      : [];
    const previousInteractionId =
      typeof req.body?.previousInteractionId === 'string'
        ? req.body.previousInteractionId.trim()
        : '';
    const contextSummary =
      typeof req.body?.contextSummary === 'string' ? req.body.contextSummary.trim() : '';

    if (!query) {
      return res.status(400).json({
        ok: false,
        code: 'EMPTY_QUERY',
        error: 'Research prompt is required.',
      });
    }

    let ai: GoogleGenAI;
    try {
      ai = getSharedAiClient();
    } catch (err) {
      const parsed = extractUpstreamError(err);
      return res.status(parsed.status).json({
        ok: false,
        code: parsed.code,
        error: parsed.message,
      });
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const writeSse = (event: string, data: unknown) => {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    const fullInputParts: string[] = [query];
    if (referenceUrls.length > 0) {
      fullInputParts.push(`\nReference URLs to inspect:\n${referenceUrls.join('\n')}`);
    }
    if (contextSummary && !previousInteractionId) {
      fullInputParts.push(`\nCurrent OLT & Network Snapshot Context:\n${contextSummary}`);
    }

    try {
      const stream = await ai.interactions.create({
        model: RESEARCH_MODEL,
        input: fullInputParts.join('\n'),
        system_instruction:
          'You are a senior FTTH GPON/EPON network architect specializing in C-DATA FD1608S-B0 OLTs, optical SFP DOM telemetry, TIA-598-C fiber splice budgeting, Mikrotik PPPoE billing operations, and ISP field engineering. Always ground claims with Google Search or URL context when applicable, cite technical thresholds concisely in structured markdown, and organize answers with clear headings and action steps.',
        tools: [{ type: 'google_search' }, { type: 'url_context' }],
        generation_config: {
          thinking_level: 'xhigh',
        },
        ...(previousInteractionId ? { previous_interaction_id: previousInteractionId } : {}),
        stream: true,
      });

      let interactionId = '';
      let streamedText = '';

      for await (const rawEvent of stream) {
        const evt = rawEvent as unknown as Record<string, unknown>;
        const eventType =
          typeof evt.event_type === 'string'
            ? evt.event_type
            : typeof evt.type === 'string'
            ? evt.type
            : '';

        if (eventType === 'interaction.created' || eventType === 'interaction.start') {
          const interactionObj = evt.interaction as Record<string, unknown> | undefined;
          if (interactionObj && typeof interactionObj.id === 'string') {
            interactionId = interactionObj.id;
            writeSse('created', { interactionId });
          }
        } else if (eventType === 'step.start') {
          const stepObj = evt.step as Record<string, unknown> | undefined;
          const stepType = stepObj && typeof stepObj.type === 'string' ? stepObj.type : 'step';
          writeSse('step_start', { stepType });
        } else if (eventType === 'step.delta') {
          const delta = evt.delta as Record<string, unknown> | undefined;
          if (delta?.type === 'text' && typeof delta.text === 'string') {
            streamedText += delta.text;
            writeSse('text_delta', { text: delta.text });
          } else if (delta?.type === 'thought' && typeof delta.text === 'string') {
            writeSse('thought_delta', { text: delta.text });
          } else if (delta?.type === 'google_search_call') {
            writeSse('tool_step', {
              type: 'google_search',
              summary: 'Searching Google for verified technical references...',
            });
          } else if (delta?.type === 'url_context_call') {
            writeSse('tool_step', {
              type: 'url_context',
              summary: 'Reading attached reference URL content...',
            });
          }
        } else if (eventType === 'interaction.completed') {
          const interactionObj = evt.interaction as Record<string, unknown> | undefined;
          if (interactionObj && typeof interactionObj.id === 'string') {
            interactionId = interactionObj.id;
          }
          const extracted = extractFullOutputFromSteps(interactionObj?.steps);
          const finalText = extracted.fullOutput || streamedText.trim();
          const usage = interactionObj?.usage as Record<string, unknown> | undefined;
          writeSse('completed', {
            interactionId,
            fullOutput: finalText,
            thoughtSummaries: extracted.thoughtSummaries,
            toolActivity: extracted.toolActivity,
            totalTokens: typeof usage?.total_tokens === 'number' ? usage.total_tokens : null,
          });
        } else if (eventType === 'error') {
          const errObj = evt.error as Record<string, unknown> | undefined;
          writeSse('error', {
            code: 'STREAM_ERROR',
            error:
              typeof errObj?.message === 'string'
                ? errObj.message
                : 'Gemini interaction stream reported an error.',
          });
        }
      }

      res.end();
    } catch (err) {
      const parsed = extractUpstreamError(err);
      writeSse('error', {
        status: parsed.status,
        code: parsed.code,
        error: parsed.message,
      });
      res.end();
    }
  });
}
