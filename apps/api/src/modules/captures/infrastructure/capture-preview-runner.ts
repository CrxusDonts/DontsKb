import { randomUUID } from 'node:crypto';
import { Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';

export class CapturePreviewRunner implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly owner = randomUUID();
  private readonly controller = new AbortController();
  private running: Promise<void> | undefined;
  constructor(
    private readonly service: { runBatch(owner: string, signal: AbortSignal): Promise<void> },
    private readonly logger: { warn(value: object): void } = new Logger(CapturePreviewRunner.name),
  ) {}
  onApplicationBootstrap(): void {
    this.running ??= this.run();
  }
  async onModuleDestroy(): Promise<void> {
    this.controller.abort();
    await this.running;
  }
  private async run(): Promise<void> {
    const signal = this.controller.signal;
    while (!signal.aborted) {
      try {
        await this.service.runBatch(this.owner, signal);
      } catch {
        this.logger.warn({ code: 'capture_preview_runner_failed' });
      }
      if (signal.aborted) break;
      try {
        await new Promise<void>(resolve => {
          const finish = () => {
            clearTimeout(timer);
            signal.removeEventListener('abort', finish);
            resolve();
          };
          const timer = setTimeout(finish, 1000);
          timer.unref();
          signal.addEventListener('abort', finish, { once: true });
        });
      } catch {
        break;
      }
    }
  }
}
