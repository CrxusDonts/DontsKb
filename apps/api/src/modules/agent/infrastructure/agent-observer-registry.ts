import { createHash } from 'node:crypto';
import type { OnApplicationShutdown } from '@nestjs/common';
import type { SettingsService } from '../../settings/application/settings-service';
import { noopAgentObserver, type AgentObserver } from '../application/agent-observer';
import { createLangfuseAgentObserver } from '../../../platform/observability/langfuse-agent-observer';

/** Configuration owns a single exporter; credentials never appear in cache keys or logs. */
export class AgentObserverRegistry implements OnApplicationShutdown {
  private current: { workspaceId: string; fingerprint: string; observer: AgentObserver } | undefined;
  constructor(private readonly settings: SettingsService) {}
  async forWorkspace(workspaceId: string): Promise<AgentObserver> {
    const { langfuse } = await this.settings.getRuntime(workspaceId);
    const fingerprint = createHash('sha256').update(JSON.stringify(langfuse)).digest('hex');
    if (this.current?.workspaceId === workspaceId && this.current.fingerprint === fingerprint)
      return this.current.observer;
    const previous = this.current;
    const observer =
      langfuse.enabled && langfuse.publicKey && langfuse.secretKey
        ? createLangfuseAgentObserver({
            enabled: true,
            captureContent: langfuse.captureContent,
            publicKey: langfuse.publicKey,
            secretKey: langfuse.secretKey,
            environment: process.env.AGENT_ENVIRONMENT ?? process.env.NODE_ENV ?? 'development',
            release: process.env.APP_RELEASE ?? 'unknown',
            region:
              langfuse.baseUrl === 'https://jp.cloud.langfuse.com'
                ? 'jp'
                : langfuse.baseUrl === 'https://us.cloud.langfuse.com'
                  ? 'us'
                  : 'eu',
          })
        : noopAgentObserver;
    this.current = { workspaceId, fingerprint, observer };
    // A configuration switch may lose old diagnostic tails, never business records.
    if (previous) void previous.observer.shutdown().catch(() => {});
    return observer;
  }
  async onApplicationShutdown() {
    await this.current?.observer.shutdown();
    this.current = undefined;
  }
}
