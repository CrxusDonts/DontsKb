import type { Layout } from '../paths.js';
import type { OutputFormat } from '../output.js';

export type CommandContext = {
  layout: Layout;
  profile: string;
  format: OutputFormat;
  verbose: boolean;
  timeoutMs: number;
  signal: AbortSignal;
};

export type CommandArgs = Record<string, string | boolean | undefined>;
export type CommandHandler = (ctx: CommandContext, args: CommandArgs) => Promise<void>;
