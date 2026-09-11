import { createObservationContent } from '../application/agent-observation-content';
import { randomBytes } from 'node:crypto';
import { configureGlobalLogger, LogLevel } from '@langfuse/core';
import { LangfuseSpanProcessor } from '@langfuse/otel';
import { createObservationAttributes } from '@langfuse/tracing';
import { ROOT_CONTEXT, SpanStatusCode, trace } from '@opentelemetry/api';
import { NodeTracerProvider } from '@opentelemetry/sdk-trace-node';
import {
  type AgentObservationEnd,
  type AgentObservationStart,
  type AgentObserver,
  noopAgentObserver,
} from '../application/agent-observer.js';

export interface LangfuseAgentObserverConfig {
  enabled: boolean;
  captureContent?: boolean;
  region?: 'eu' | 'us' | 'jp' | 'hipaa';
  publicKey?: string;
  secretKey?: string;
  environment?: string;
  release?: string;
}

const cloudOrigins = {
  eu: 'https://cloud.langfuse.com',
  us: 'https://us.cloud.langfuse.com',
  jp: 'https://jp.cloud.langfuse.com',
  hipaa: 'https://hipaa.cloud.langfuse.com',
};
const safeStatuses = new Set([
  'success',
  'failed',
  'cancelled',
  'waiting',
  'rejected',
  'expired',
  'conflict',
  'unknown',
]);
const safeErrors = new Set([
  'model_failed',
  'tool_failed',
  'context_failed',
  'write_failed',
  'revision_conflict',
  'cancelled',
  'timeout',
  'unknown',
  'invalid_arguments',
  'not_found',
  'result_too_large',
  'access_denied',
  'persistence_failed',
  'model_budget_exceeded',
  'context_budget_exceeded',
  'content_invalid',
  'ambiguous_target',
  'proposal_state_conflict',
]);
const safeOutcomes = new Set(['answered', 'answered_with_failed_steps', 'waiting_confirmation']);
const validId = (value: string, length: number) =>
  new RegExp(`^[a-f0-9]{${length}}$`).test(value) && !/^0+$/.test(value);
const tokenCount = (value: number | undefined) =>
  value !== undefined && Number.isSafeInteger(value) && value >= 0 ? value : undefined;

/** One instance owned by the Agent module, never one instance per request.
 * No global OTel provider is registered, so unrelated HTTP spans cannot leak payloads.
 */
export function createLangfuseAgentObserver(config: LangfuseAgentObserverConfig): AgentObserver {
  if (!config.enabled || !config.publicKey || !config.secretKey) return noopAgentObserver;
  try {
    // Langfuse's default error logger can include exporter responses. Never log them.
    configureGlobalLogger({ level: LogLevel.NONE });
    const processor = new LangfuseSpanProcessor({
      publicKey: config.publicKey,
      secretKey: config.secretKey,
      baseUrl: cloudOrigins[config.region ?? 'eu'],
      environment: config.environment ?? 'development',
      release: config.release ?? 'unknown',
      flushAt: 64,
      flushInterval: 2,
      timeout: 2,
      mediaUploadEnabled: false,
      exportMode: 'batched',
      // Defense in depth even though the application port has no payload fields.
      mask: ({ data }) => data,
      shouldExportSpan: ({ otelSpan }) => otelSpan.instrumentationScope.name === 'dontskb.agent',
    });
    // Langfuse's batch processor uses OTel's bounded 2048-span queue. Requests have
    // a 2-second timeout; shutdown below is bounded independently of the exporter.
    // IDs are consumed synchronously inside startSpan; no async/global context is used.
    let allocating: AgentObservationStart | undefined;
    const provider = new NodeTracerProvider({
      spanProcessors: [processor],
      idGenerator: {
        generateTraceId: () => allocating?.traceId ?? randomBytes(16).toString('hex'),
        generateSpanId: () => allocating?.spanId ?? randomBytes(8).toString('hex'),
      },
    });
    const tracer = provider.getTracer('dontskb.agent');
    let closed = false;
    const captures = new Map<
      string,
      { root: ReturnType<typeof createObservationContent>; steps: ReturnType<typeof createObservationContent> }
    >();
    return {
      begin(input) {
        if (
          closed ||
          !validId(input.traceId, 32) ||
          (input.spanId !== undefined && !validId(input.spanId, 16)) ||
          (input.parentSpanId !== undefined && !validId(input.parentSpanId, 16))
        ) {
          return noopAgentObserver.begin(input);
        }
        try {
          const context = input.parentSpanId
            ? trace.setSpanContext(ROOT_CONTEXT, { traceId: input.traceId, spanId: input.parentSpanId, traceFlags: 1 })
            : ROOT_CONTEXT;
          const type =
            input.kind === 'run'
              ? 'agent'
              : input.kind === 'model'
                ? 'generation'
                : input.kind === 'tool'
                  ? 'tool'
                  : 'span';
          let budget = captures.get(input.traceId);
          if (!budget) {
            budget = {
              root: createObservationContent(Boolean(config.captureContent), 32 * 1024),
              steps: createObservationContent(Boolean(config.captureContent), 96 * 1024),
            };
            captures.set(input.traceId, budget);
          }
          const capture = input.parentSpanId ? budget.steps : budget.root;
          const content = capture.capture(input.input);
          allocating = input;
          const span = tracer.startSpan(
            input.name.slice(0, 80),
            {
              attributes: {
                ...createObservationAttributes(type, {
                  ...(content !== undefined ? { input: content } : {}),
                  ...(input.kind === 'model' && input.model ? { model: input.model.slice(0, 120) } : {}),
                }),
                'session.id': input.sessionId,
                'langfuse.trace.name': input.traceName ?? (input.kind === 'application' ? input.name : 'agent_run'),
                'dontskb.instrumentation.version': '2',
                ...(input.contextCount !== undefined ? { 'dontskb.context.count': input.contextCount } : {}),
                ...(input.view ? { 'dontskb.read.view': input.view } : {}),
                ...(input.targetId ? { 'dontskb.read.target.id': input.targetId } : {}),
                ...(input.turnIndex !== undefined ? { 'dontskb.turn.index': input.turnIndex } : {}),
                ...(input.modelCallIndex !== undefined ? { 'dontskb.model.call.index': input.modelCallIndex } : {}),
                ...(input.toolCallId ? { 'dontskb.tool.call.id': input.toolCallId.slice(0, 200) } : {}),
                ...(input.proposalId ? { 'dontskb.proposal.id': input.proposalId } : {}),
                'dontskb.run.id': input.runId,
                ...(input.policyVersion ? { 'dontskb.policy.version': input.policyVersion.slice(0, 80) } : {}),
                ...(input.relatedTraceId && validId(input.relatedTraceId, 32)
                  ? { 'dontskb.source.trace.id': input.relatedTraceId }
                  : {}),
                ...(input.attempt !== undefined && Number.isSafeInteger(input.attempt) && input.attempt > 0
                  ? { 'dontskb.attempt': input.attempt }
                  : {}),
              },
              ...(input.linkedSpan && validId(input.linkedSpan.traceId, 32) && validId(input.linkedSpan.spanId, 16)
                ? { links: [{ context: { ...input.linkedSpan, traceFlags: 1 } }] }
                : {}),
            },
            context,
          );
          let ended = false;
          return {
            traceId: span.spanContext().traceId,
            spanId: span.spanContext().spanId,
            end(result: AgentObservationEnd) {
              if (ended) return;
              ended = true;
              try {
                const status = safeStatuses.has(result.status) ? result.status : 'unknown';
                const errorCode = result.errorCode && safeErrors.has(result.errorCode) ? result.errorCode : undefined;
                const failure = ['failed', 'unknown'].includes(status);
                // Failure evidence is what explains a run afterwards, so it draws on its own budget.
                const captureEnd = failure || status === 'conflict' ? capture.captureDiagnostics : capture.capture;
                const output = captureEnd(result.output);
                const finalInput = captureEnd(result.input);
                const usage = input.kind === 'model' ? result.usage : undefined;
                const usageDetails = Object.fromEntries(
                  [
                    [
                      'input',
                      usage?.inputTokens === undefined
                        ? undefined
                        : tokenCount(usage.inputTokens - (usage.cacheReadTokens ?? 0) - (usage.cacheWriteTokens ?? 0)),
                    ],
                    ['input_cached', tokenCount(usage?.cacheReadTokens)],
                    ['input_cache_creation', tokenCount(usage?.cacheWriteTokens)],
                    ['output', tokenCount(usage?.outputTokens)],
                    ['total', tokenCount(usage?.totalTokens)],
                  ].filter(([, value]) => value !== undefined),
                );
                span.setAttributes(
                  createObservationAttributes(type, {
                    level: failure ? 'ERROR' : ['conflict', 'expired'].includes(status) ? 'WARNING' : 'DEFAULT',
                    ...(output !== undefined ? { output } : {}),
                    ...(finalInput !== undefined ? { input: finalInput } : {}),
                    statusMessage: errorCode ?? status,
                    ...(Object.keys(usageDetails).length ? { usageDetails } : {}),
                    ...(input.kind === 'model' && tokenCount(result.firstTokenAt) !== undefined
                      ? { completionStartTime: new Date(result.firstTokenAt!) }
                      : {}),
                  }),
                );
                span.setAttribute('dontskb.status', status);
                if (result.relatedTraceId && validId(result.relatedTraceId, 32))
                  span.setAttribute('dontskb.source.trace.id', result.relatedTraceId);
                if (result.sources) span.setAttribute('dontskb.context.sources', JSON.stringify(result.sources));
                if (result.hasMore !== undefined) span.setAttribute('dontskb.result.has_more', result.hasMore);
                if (result.proposalId) span.setAttribute('dontskb.proposal.id', result.proposalId);
                if (tokenCount(result.resultCharacters) !== undefined)
                  span.setAttribute('dontskb.result.characters', result.resultCharacters!);
                // Failure facts stay on the span even with content capture disabled; codes are the evidence that survives.
                const facts = result.errorFacts;
                if (facts) {
                  if (tokenCount(facts.issueCount) !== undefined)
                    span.setAttribute('dontskb.error.issue_count', facts.issueCount!);
                  const codes = facts.issueCodes
                    ?.filter((code): code is string => typeof code === 'string')
                    .slice(0, 10)
                    .map(code => code.slice(0, 40))
                    .join(',')
                    .slice(0, 200);
                  if (codes) span.setAttribute('dontskb.error.issue_codes', codes);
                  if (tokenCount(facts.expected) !== undefined)
                    span.setAttribute('dontskb.error.expected', facts.expected!);
                  if (tokenCount(facts.provided) !== undefined)
                    span.setAttribute('dontskb.error.provided', facts.provided!);
                  if (tokenCount(facts.repeatedFailures) !== undefined)
                    span.setAttribute('dontskb.error.repeated_failures', facts.repeatedFailures!);
                }
                if (result.outcome && safeOutcomes.has(result.outcome))
                  span.setAttribute('dontskb.run.outcome', result.outcome);
                span.setStatus({ code: failure ? SpanStatusCode.ERROR : SpanStatusCode.OK });
              } catch {
                // Telemetry never changes the business result, including update failures.
              } finally {
                try {
                  span.end();
                } catch {
                  /* best effort */
                }
                if (!input.parentSpanId) captures.delete(input.traceId);
              }
            },
          };
        } catch {
          return noopAgentObserver.begin(input);
        } finally {
          allocating = undefined;
        }
      },
      async shutdown() {
        if (closed) return;
        closed = true;
        captures.clear();
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
          await Promise.race([
            provider.shutdown(),
            new Promise<void>(resolve => {
              timer = setTimeout(resolve, 2500);
              timer.unref();
            }),
          ]);
        } catch {
          // Do not expose raw cloud errors or fail application shutdown.
        } finally {
          if (timer) clearTimeout(timer);
        }
      },
    };
  } catch {
    return noopAgentObserver;
  }
}
