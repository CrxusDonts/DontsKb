import { realpathSync } from 'node:fs';
import { parseArgs, type ParseArgsConfig } from 'node:util';
import { resolveLayout, isValidProfileName } from './paths.js';
import { CliError, toCliError } from './errors.js';
import { emit, emitError, type OutputFormat } from './output.js';
import { loadConfig } from './config.js';
import type { CommandContext } from './commands/context.js';
import { authLogin, authLogout, authStatus } from './commands/auth.js';
import { configList, configUse } from './commands/config.js';
import {
  blocksGet,
  docsCreate,
  docsGet,
  docsMove,
  docsRead,
  docsRestore,
  docsTrash,
  docsTree,
  docsVersion,
  docsVersions,
  searchCommand,
} from './commands/docs.js';
import { changesCommit, changesPrepare, changesPreview, changesResume } from './commands/changes.js';
import { assetsDownload, assetsUpload } from './commands/assets.js';
import { imagesInsert, imagesReplace, imagesUpdate } from './commands/images.js';
import {
  diagramsDownload,
  diagramsInsert,
  diagramsRender,
  diagramsReplace,
  diagramsUpdate,
} from './commands/diagrams.js';
import { attachmentsInsert, attachmentsReplace } from './commands/attachments.js';
import { schemaCommand } from './commands/schema.js';

export const CLI_VERSION = '0.1.0';

const HELP = `DontsKb CLI — operate your knowledge base from agents and scripts.

Usage: dontskb [global options] <command>

Global options:
  --profile <name>      Profile to use (default: current profile, initially "default")
  --config-dir <dir>    Override the configuration/state directory (isolates everything)
  --format <json|text>  Output format (default: json)
  --timeout <seconds>   Per-request timeout (default: 30)
  --version             Print version
  --help                Print help

Commands:
  auth login     Authorize this CLI through the browser (device approval)
                 options: --server <url> --name <display-name> --no-browser
  auth status    Show the current profile's session state
  auth logout    Revoke the current profile's session
  config list    List profiles and their servers
  config use     Select the current profile
                 usage: dontskb config use <profile> [--server <url>]
  search <query> Full-text search
                 options: --tag <tag> --cursor <cursor> --limit <n>
  docs tree      List the page tree
                 options: --include-trashed
  docs get <id>  Show one page including full content
  docs read <id> Read bounded content (12k characters per page)
                 options: --view <markdown|outline|blocks> --block-id <id> --cursor <cursor>
  docs create    Create a page
                 usage: dontskb docs create --title "New page" [--parent-id <id>]
  docs move <id> Move a page in the tree
                 usage: dontskb docs move <id> --base-revision <n> [--parent-id <id|null>] [--before-id <id|null>]
  docs trash <id> / docs restore <id>
                 usage: dontskb docs trash <id> --base-revision <n>
  docs versions <id>  List page versions (--cursor --limit)
  docs version <id> <versionId>  Show one stored version
  blocks get <id>  Read block rows (--block-id <id> for one subtree)
  changes prepare <documentId>
                 Compile intent edits into an atomic change; nothing is written yet.
                 usage: dontskb changes prepare <id> --base-revision <n> --file <edits.json> [--title <t>] [--out <prepared.json>]
                 experts: --operations-file <ops.json> takes low-level operations instead of intent edits (mutually exclusive with --file)
  changes preview --file <prepared.json>
                 Validate the prepared change against the current content; nothing is written.
  changes commit --file <prepared.json>
                 Apply the prepared change atomically (journal-backed, safe to retry).
  changes resume --file <prepared.json>
                 Re-send a prepared change after an interrupted commit; never recompiles.

  assets upload <file>
                 Upload an asset (cached per profile; identical files are never re-uploaded).
                 options: --asset-id <id> registers a possibly-already-uploaded asset instead of uploading
  assets download <assetId> --out <file>
                 Download an asset's bytes to a local file.

Resource commands upload (or reuse cached assets), then print a PreparedChange.
Nothing is written until you run changes preview/commit. All require --base-revision.

  images insert <documentId>
                 usage: ... --file <img> --base-revision <n> --after-block-id <id> (or --before-block-id / --parent-block-id [--at start|end])
                 options: --alt <text> --width-percent <20-100> --alignment <left|center|right> --out <prepared.json>
  images replace <documentId> --block-id <id> --file <img> --base-revision <n> [--out <prepared.json>]
  images update <documentId> --block-id <id> --base-revision <n>
                 options: --alt <text> --width-percent <20-100> --alignment <left|center|right> (at least one) --out <prepared.json>
  diagrams insert/replace <documentId>
                 usage: ... [--source <file.drawio> --preview <file.png> | --source-asset-id <id> --preview-asset-id <id>] --base-revision <n>
                 insert needs a location; replace needs --block-id. Source and preview are always
                 submitted together; replacing the XML alone without a matching preview is not allowed.
                 options: insert: --title --width-percent --alignment ...; replace: --out
  diagrams update <documentId> --block-id <id> --base-revision <n>
                 options: --title --width-percent --alignment (at least one; never touches the source file)
  diagrams download <documentId> --block-id <id> [--dir <dir>]
                 Download a diagram block's source XML and PNG preview; prints local paths.
  diagrams render --source <file.drawio> [--out <preview.png>] [--page <n>]
                 Export one page (default 1) to PNG with the locally installed draw.io desktop app.
                 options: --executable <path> (trusted binary) --timeout-ms <ms>
                 Fails with renderer_unavailable when no local renderer is installed. The XML never
                 leaves the machine; visual agreement between source and preview is not verified.

  attachments insert <documentId> --file <any> --base-revision <n> <location>
  attachments replace <documentId> --block-id <id> --file <any> --base-revision <n>
                 Replace an attachment's file; block identity and display fields are kept.

  schema [group.command]
                 Machine-readable command reference; "schema changes.prepare" also prints the
                 intent-edit and operation schemas generated from the public API contract.

Edits use the intent format documented in docs/cli.md. Prepared changes are tied to the
revision they were prepared against; a conflicting revision fails instead of overwriting.

Errors print one JSON document on stderr with schemaVersion, code, and nextAction.
Exit codes: 0 ok, 1 internal/renderer unavailable, 2 usage, 3 auth_required, 4 access denied,
5 not found, 6 conflict, 7 unknown outcome, 8 network/busy, 130 canceled.`;

type Globals = {
  profile?: string;
  configDir?: string;
  format: OutputFormat;
  timeoutMs: number;
  help?: boolean;
  version?: boolean;
};

function parseGlobals(argv: string[]): { globals: Globals; rest: string[] } {
  const globals: Globals = { format: 'json', timeoutMs: 30_000 };
  const rest: string[] = [];
  const GLOBAL_FLAGS = new Set(['--profile', '--config-dir', '--format', '--timeout', '--help', '--version']);
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index]!;
    const equals = token.indexOf('=');
    const flag = equals === -1 ? token : token.slice(0, equals);
    if (!GLOBAL_FLAGS.has(flag)) {
      rest.push(token);
      continue;
    }
    const inline = equals === -1 ? undefined : token.slice(equals + 1);
    const takeValue = (): string => {
      if (inline !== undefined) return inline;
      const value = argv[++index];
      if (value === undefined) throw new CliError('usage', `${flag} requires a value.`);
      return value;
    };
    switch (flag) {
      case '--profile':
        globals.profile = takeValue();
        break;
      case '--config-dir':
        globals.configDir = takeValue();
        break;
      case '--format': {
        const value = takeValue();
        if (value !== 'json' && value !== 'text') throw new CliError('usage', `Invalid --format: ${value}`);
        globals.format = value;
        break;
      }
      case '--timeout': {
        const seconds = Number(takeValue());
        if (!Number.isFinite(seconds) || seconds <= 0 || seconds > 2_147_483)
          throw new CliError('usage', 'Invalid --timeout (seconds).');
        globals.timeoutMs = Math.round(seconds * 1000);
        break;
      }
      case '--help':
        globals.help = true;
        break;
      case '--version':
        globals.version = true;
        break;
    }
  }
  return { globals, rest };
}

export type ParsedValues = Record<string, string | boolean | Array<string | boolean> | undefined>;
type CommandSpec = {
  description: string;
  /** Positional-argument summary for help and `schema` output. */
  positionals?: string;
  options: NonNullable<ParseArgsConfig['options']>;
  run: (
    ctx: CommandContext,
    parsed: { values: ParsedValues; positionals: string[] },
  ) => Promise<{ data: unknown; text?: string }>;
};

const COMMANDS: Record<string, Record<string, CommandSpec>> = {
  auth: {
    login: {
      description: 'Authorize this CLI through browser device approval.',
      options: { server: { type: 'string' }, name: { type: 'string' }, 'no-browser': { type: 'boolean' } },
      run: (ctx, parsed) => authLogin(ctx, parsed.values),
    },
    status: { description: 'Show session state.', options: {}, run: ctx => authStatus(ctx) },
    logout: { description: 'Revoke this CLI session.', options: {}, run: ctx => authLogout(ctx) },
  },
  config: {
    list: { description: 'List profiles.', options: {}, run: ctx => configList(ctx) },
    use: {
      description: 'Select the current profile.',
      options: { server: { type: 'string' } },
      run: (ctx, parsed) => configUse(ctx, { ...parsed.values, _positional: parsed.positionals[0] }),
    },
  },
  search: {
    query: {
      description: 'Full-text search.',
      positionals: '<query>',
      options: { tag: { type: 'string' }, cursor: { type: 'string' }, limit: { type: 'string' } },
      run: (ctx, parsed) => searchCommand(ctx, parsed.values),
    },
  },
  docs: {
    tree: {
      description: 'List the page tree.',
      options: { 'include-trashed': { type: 'boolean' } },
      run: (ctx, parsed) => docsTree(ctx, parsed.values),
    },
    get: {
      description: 'Show one page.',
      positionals: '<documentId>',
      options: {},
      run: (ctx, parsed) => docsGet(ctx, parsed.values),
    },
    read: {
      description: 'Read bounded content.',
      positionals: '<documentId>',
      options: { view: { type: 'string' }, 'block-id': { type: 'string' }, cursor: { type: 'string' } },
      run: (ctx, parsed) => docsRead(ctx, parsed.values),
    },
    create: {
      description: 'Create a page.',
      options: { title: { type: 'string' }, 'parent-id': { type: 'string' } },
      run: (ctx, parsed) => docsCreate(ctx, parsed.values),
    },
    move: {
      description: 'Move a page in the tree.',
      positionals: '<documentId>',
      options: {
        'base-revision': { type: 'string' },
        'parent-id': { type: 'string' },
        'before-id': { type: 'string' },
      },
      run: (ctx, parsed) => docsMove(ctx, parsed.values),
    },
    trash: {
      description: 'Move a page to trash.',
      positionals: '<documentId>',
      options: { 'base-revision': { type: 'string' } },
      run: (ctx, parsed) => docsTrash(ctx, parsed.values),
    },
    restore: {
      description: 'Restore a page from trash.',
      positionals: '<documentId>',
      options: { 'base-revision': { type: 'string' } },
      run: (ctx, parsed) => docsRestore(ctx, parsed.values),
    },
    versions: {
      description: 'List page versions.',
      positionals: '<documentId>',
      options: { cursor: { type: 'string' }, limit: { type: 'string' } },
      run: (ctx, parsed) => docsVersions(ctx, parsed.values),
    },
    version: {
      description: 'Show one stored version.',
      positionals: '<documentId> <versionId>',
      options: {},
      run: (ctx, parsed) => docsVersion(ctx, parsed.values),
    },
  },
  blocks: {
    get: {
      description: 'Read block rows.',
      positionals: '<documentId>',
      options: { 'block-id': { type: 'string' } },
      run: (ctx, parsed) => blocksGet(ctx, parsed.values),
    },
  },
  changes: {
    prepare: {
      description: 'Compile intent edits into an atomic change; nothing is written.',
      positionals: '<documentId>',
      options: {
        'base-revision': { type: 'string' },
        file: { type: 'string' },
        'operations-file': { type: 'string' },
        title: { type: 'string' },
        out: { type: 'string' },
      },
      run: (ctx, parsed) => changesPrepare(ctx, parsed.values),
    },
    preview: {
      description: 'Validate a prepared change; nothing is written.',
      options: { file: { type: 'string' } },
      run: (ctx, parsed) => changesPreview(ctx, parsed.values),
    },
    commit: {
      description: 'Apply a prepared change atomically.',
      options: { file: { type: 'string' } },
      run: (ctx, parsed) => changesCommit(ctx, parsed.values),
    },
    resume: {
      description: 'Re-send a prepared change after an interrupted commit.',
      options: { file: { type: 'string' } },
      run: (ctx, parsed) => changesResume(ctx, parsed.values),
    },
  },
  assets: {
    upload: {
      description: 'Upload a file as an asset (cached; identical files are reused).',
      positionals: '<file>',
      options: { 'asset-id': { type: 'string' } },
      run: (ctx, parsed) => assetsUpload(ctx, parsed.values),
    },
    download: {
      description: 'Download an asset to a local file.',
      positionals: '<assetId>',
      options: { out: { type: 'string' } },
      run: (ctx, parsed) => assetsDownload(ctx, parsed.values),
    },
  },
  images: {
    insert: {
      description: 'Prepare inserting an image block.',
      positionals: '<documentId>',
      options: {
        'base-revision': { type: 'string' },
        file: { type: 'string' },
        alt: { type: 'string' },
        'width-percent': { type: 'string' },
        alignment: { type: 'string' },
        'after-block-id': { type: 'string' },
        'before-block-id': { type: 'string' },
        'parent-block-id': { type: 'string' },
        at: { type: 'string' },
        out: { type: 'string' },
      },
      run: (ctx, parsed) => imagesInsert(ctx, parsed.values),
    },
    replace: {
      description: 'Prepare replacing an image block.',
      positionals: '<documentId>',
      options: {
        'base-revision': { type: 'string' },
        'block-id': { type: 'string' },
        file: { type: 'string' },
        out: { type: 'string' },
      },
      run: (ctx, parsed) => imagesReplace(ctx, parsed.values),
    },
    update: {
      description: 'Prepare image display attribute changes.',
      positionals: '<documentId>',
      options: {
        'base-revision': { type: 'string' },
        'block-id': { type: 'string' },
        alt: { type: 'string' },
        'width-percent': { type: 'string' },
        alignment: { type: 'string' },
        out: { type: 'string' },
      },
      run: (ctx, parsed) => imagesUpdate(ctx, parsed.values),
    },
  },
  diagrams: {
    insert: {
      description: 'Prepare inserting a diagram block (source and preview together).',
      positionals: '<documentId>',
      options: {
        'base-revision': { type: 'string' },
        source: { type: 'string' },
        preview: { type: 'string' },
        'source-asset-id': { type: 'string' },
        'preview-asset-id': { type: 'string' },
        title: { type: 'string' },
        'width-percent': { type: 'string' },
        alignment: { type: 'string' },
        'after-block-id': { type: 'string' },
        'before-block-id': { type: 'string' },
        'parent-block-id': { type: 'string' },
        at: { type: 'string' },
        out: { type: 'string' },
      },
      run: (ctx, parsed) => diagramsInsert(ctx, parsed.values),
    },
    replace: {
      description: 'Prepare replacing a diagram block (source and preview together).',
      positionals: '<documentId>',
      options: {
        'base-revision': { type: 'string' },
        'block-id': { type: 'string' },
        source: { type: 'string' },
        preview: { type: 'string' },
        'source-asset-id': { type: 'string' },
        'preview-asset-id': { type: 'string' },
        out: { type: 'string' },
      },
      run: (ctx, parsed) => diagramsReplace(ctx, parsed.values),
    },
    update: {
      description: 'Prepare diagram display changes; never touches the source file.',
      positionals: '<documentId>',
      options: {
        'base-revision': { type: 'string' },
        'block-id': { type: 'string' },
        title: { type: 'string' },
        'width-percent': { type: 'string' },
        alignment: { type: 'string' },
        out: { type: 'string' },
      },
      run: (ctx, parsed) => diagramsUpdate(ctx, parsed.values),
    },
    download: {
      description: "Download a diagram block's source and preview.",
      positionals: '<documentId>',
      options: { 'block-id': { type: 'string' }, dir: { type: 'string' } },
      run: (ctx, parsed) => diagramsDownload(ctx, parsed.values),
    },
    render: {
      description: 'Export one page to PNG with the local draw.io desktop app.',
      options: {
        source: { type: 'string' },
        out: { type: 'string' },
        page: { type: 'string' },
        executable: { type: 'string' },
        'timeout-ms': { type: 'string' },
      },
      run: (ctx, parsed) => diagramsRender(ctx, parsed.values),
    },
  },
  attachments: {
    insert: {
      description: 'Prepare inserting an attachment block.',
      positionals: '<documentId>',
      options: {
        'base-revision': { type: 'string' },
        file: { type: 'string' },
        'after-block-id': { type: 'string' },
        'before-block-id': { type: 'string' },
        'parent-block-id': { type: 'string' },
        at: { type: 'string' },
        out: { type: 'string' },
      },
      run: (ctx, parsed) => attachmentsInsert(ctx, parsed.values),
    },
    replace: {
      description: "Prepare replacing an attachment block's file.",
      positionals: '<documentId>',
      options: {
        'base-revision': { type: 'string' },
        'block-id': { type: 'string' },
        file: { type: 'string' },
        out: { type: 'string' },
      },
      run: (ctx, parsed) => attachmentsReplace(ctx, parsed.values),
    },
  },
  schema: {
    get: {
      description: 'Print machine-readable command and contract reference (schema [group.command]).',
      positionals: '[group.command]',
      options: {},
      run: (ctx, parsed) => Promise.resolve(schemaCommand(ctx, parsed.values, COMMANDS)),
    },
  },
};

const POSITIONAL_ALIASES = new Set(['search', 'docs', 'blocks', 'assets', 'images', 'diagrams', 'attachments']);

async function dispatch(
  globals: Globals,
  rest: string[],
  signal: AbortSignal,
): Promise<{ data: unknown; text?: string }> {
  // `search <query>` runs as the single "query" subcommand.
  if (rest[0] === 'search' && rest[1] !== 'query') rest = ['search', 'query', ...rest.slice(1)];
  // `dontskb schema [group.command]` runs as the "get" subcommand.
  if (rest[0] === 'schema' && rest[1] !== 'get') rest = ['schema', 'get', ...rest.slice(1)];
  const [group, command] = rest;
  if (!group || !command) throw new CliError('usage', 'Missing command.', { nextAction: 'Run: dontskb --help' });
  const spec = COMMANDS[group]?.[command];
  if (!spec) throw new CliError('usage', `Unknown command: ${rest.join(' ')}`, { nextAction: 'Run: dontskb --help' });
  let parsed: { values: ParsedValues; positionals: string[] };
  try {
    parsed = parseArgs({ args: rest.slice(2), options: spec.options, strict: true, allowPositionals: true });
  } catch (error) {
    throw new CliError('usage', error instanceof Error ? error.message : String(error));
  }
  const layout = resolveLayout(globals.configDir);
  const profile = globals.profile ?? (await loadConfig(layout)).currentProfile;
  if (!isValidProfileName(profile)) throw new CliError('usage', `Invalid profile name: ${profile}`);
  const ctx: CommandContext = { layout, profile, format: globals.format, timeoutMs: globals.timeoutMs, signal };
  const values: ParsedValues = parsed.values;
  if (POSITIONAL_ALIASES.has(group)) {
    if (values._positional === undefined) values._positional = parsed.positionals[0];
    if (values._second === undefined) values._second = parsed.positionals[1];
  } else if (parsed.positionals.length > 0) {
    values._positional = parsed.positionals[0];
  }
  return spec.run(ctx, { values, positionals: parsed.positionals });
}

export async function main(argv: string[], options: { signal?: AbortSignal } = {}): Promise<number> {
  const controller = new AbortController();
  let interrupted = false;
  const external = options.signal;
  const abort = () => {
    interrupted = true;
    controller.abort(new CliError('canceled', 'Interrupted.'));
  };
  if (external) external.addEventListener('abort', abort, { once: true });
  const onSignal = () => abort();
  process.on('SIGINT', onSignal);
  try {
    const { globals, rest } = parseGlobals(argv);
    if (globals.version) {
      process.stdout.write(`${CLI_VERSION}\n`);
      return 0;
    }
    if (globals.help || rest[0] === 'help') {
      process.stdout.write(`${HELP}\n`);
      return 0;
    }
    const result = await dispatch(globals, rest, controller.signal);
    emit(globals.format, result);
    return 0;
  } catch (error) {
    const cli = toCliError(error);
    const format: OutputFormat =
      argv.includes('--format') && argv[argv.indexOf('--format') + 1] === 'text' ? 'text' : 'json';
    emitError(format, cli);
    // An aborted request can leave its undici socket open, which would otherwise keep the
    // event loop alive after the user asked to stop; an interrupt must always terminate.
    if (interrupted) process.exit(cli.exitCode);
    return cli.exitCode;
  } finally {
    process.off('SIGINT', onSignal);
    if (external) external.removeEventListener('abort', abort);
  }
}

function isDirectRun(): boolean {
  try {
    if (!process.argv[1]) return false;
    const self = new URL(import.meta.url);
    self.protocol = 'file:';
    return realpathSync(process.argv[1]) === realpathSync(self);
  } catch {
    return false;
  }
}

if (isDirectRun()) {
  process.exitCode = await main(process.argv.slice(2));
}
