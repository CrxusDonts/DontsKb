import { randomBytes } from 'node:crypto';
import { createLangfuseAgentObserver } from '../../../platform/observability/langfuse-agent-observer';
import type { LangfuseDiagnostic } from '../application/settings-probe-service';

/** Uses the runtime exporter with synthetic data. Completion is local, best effort. */
export const diagnoseLangfuse: LangfuseDiagnostic = async config => {
  if (!config.publicKey || !config.secretKey) throw new Error('Langfuse requires both keys');
  const observer = createLangfuseAgentObserver({
    enabled: true,
    captureContent: false,
    publicKey: config.publicKey,
    secretKey: config.secretKey,
    region:
      config.baseUrl === 'https://jp.cloud.langfuse.com'
        ? 'jp'
        : config.baseUrl === 'https://us.cloud.langfuse.com'
          ? 'us'
          : 'eu',
    environment: process.env.AGENT_ENVIRONMENT ?? process.env.NODE_ENV ?? 'development',
    release: process.env.APP_RELEASE ?? 'unknown',
  });
  const traceId = randomBytes(16).toString('hex');
  const rootSpanId = randomBytes(8).toString('hex');
  const common = {
    traceId,
    traceName: 'dontskb-settings-diagnostic',
    sessionId: `diagnostic-${traceId}`,
    runId: traceId,
  };
  try {
    const root = observer.begin({ ...common, kind: 'run', name: 'dontskb-settings-diagnostic', spanId: rootSpanId });
    try {
      observer
        .begin({ ...common, kind: 'context', name: 'diagnostic_export', parentSpanId: rootSpanId })
        .end({ status: 'success' });
    } finally {
      root.end({ status: 'success' });
    }
  } finally {
    await observer.shutdown();
  }
  return { traceId };
};
