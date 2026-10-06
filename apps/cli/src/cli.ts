import { parseArgs } from 'node:util';
import { type CommandContract, parserOptions, validateInvocation } from './command-contract.js';
import { assetsDownload, assetsUpload } from './commands/assets.js';
import { attachmentsInsert, attachmentsReplace } from './commands/attachments.js';
import { authLogin, authLogout, authStatus } from './commands/auth.js';
import {
  capturesCreate,
  capturesCreateDocument,
  capturesDocumentPreview,
  capturesGet,
  capturesList,
  capturesRestore,
  capturesTrash,
  capturesUpdate,
} from './commands/captures.js';
import {
  changesCommit,
  changesPending,
  changesPrepare,
  changesPreview,
  changesResume,
  changesShow,
} from './commands/changes.js';
import { configList, configUse } from './commands/config.js';
import type { CommandContext } from './commands/context.js';
import {
  diagramsDownload,
  diagramsInsert,
  diagramsRender,
  diagramsReplace,
  diagramsUpdate,
} from './commands/diagrams.js';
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
import {
  htmlCreate,
  htmlDownload,
  htmlInsert,
  htmlPending,
  htmlReplace,
  htmlResume,
  htmlUpdate,
} from './commands/html.js';
import { imagesInsert, imagesReplace, imagesUpdate } from './commands/images.js';
import { schemaCommand } from './commands/schema.js';
import { loadConfig } from './config.js';
import { CliError, toCliError } from './errors.js';
import { emit, emitError, type OutputFormat } from './output.js';
import { isValidProfileName, resolveLayout } from './paths.js';

export const CLI_VERSION = '0.3.0';

const HELP = `DontsKb CLI — operate your knowledge base from agents and scripts.

Usage: dontskb [global options] <command>

Global options:
  --profile <name>      Profile to use (default: current profile, initially "default")
  --config-dir <dir>    Override the configuration/state directory (isolates everything)
  --format <json|text>  Output format (default: json)
  --verbose             Include full documents and prepared requests in output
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
  captures create (--url <url> | --text-file <file|->)
                 options: --note <text> --title <text> --asset-id <id> (repeatable, max 20) --operation-id <uuid>
  captures list [--query <text>] [--kind note|link|quote|image] [--source web|cli|extension]
                 options: --trashed --unorganized --cursor <cursor> --limit <1-50>
  captures document-preview <id> --base-revision <n> --out <json> [--title <text>] [--parent-id <id>]
  captures create-document <id> --preview-file <json>
  captures get <id>
  captures update <id> --base-revision <n> [--title <text|null>] [--note <text|null>]
  captures trash <id> / captures restore <id> --base-revision <n>
                 A saved link is not an article snapshot; unavailable previews still mean saved.
  search <query> Full-text search
                 options: --scope documents|captures|all --tag <tag> --cursor <cursor> --limit <n>
  docs tree      List the page tree
                 options: --include-trashed
  docs get <id>  Show one page including full content
  docs read <id> Read bounded content (12k characters per page)
                 options: --view <markdown|outline|blocks> --block-id <id> --cursor <cursor>
  docs create    Create a page
                 usage: dontskb docs create --title "New page" [--markdown-file <file|->] [--parent-id <id>]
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
  changes pending [--limit <1-100>]
                 List journaled changes without a local success receipt.
  changes show <journalId>
                 Inspect one local journal entry; resume also accepts this journal ID.

  assets upload <file>
                 Upload an asset (cached per profile; identical files are never re-uploaded).
                 options: --asset-id <id> registers a possibly-already-uploaded asset instead of uploading
  assets download <assetId> --out <file>
                 Download an asset's bytes to a local file.

Resource commands upload (or reuse cached assets), then print a PreparedChange.
Page content is unchanged until changes commit. Insert/replace/update require --base-revision.
html create is a direct standalone save with its own durable recovery record.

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

  html create --file <file.html|-> [--title <text>] [--parent-id <id>]
                 Save a standalone HTML page; returns its webUrl. Use --filename for stdin.
                 options: --caption <text> --height <280-960> --external-resources <on|off> (default on)
  html pending [--limit <1-100>]
                 List local page creations without a confirmed receipt.
  html resume <operationId>
                 Resume the frozen creation with the same profile; never uploads or rereads input.
  html insert <documentId> --file <file.html|-> --base-revision <n> <location>
                 Prepare embedding HTML directly; no standalone page is required.
                 options: --filename (stdin) --title --caption --height --external-resources --out
  html replace <documentId> --block-id <id> --file <file.html|-> --base-revision <n>
                 Prepare replacing the source; retains block identity, title and display settings.
  html update <documentId> --block-id <id> --base-revision <n>
                 options: --title --caption <text|null> --height --external-resources (at least one) --out
  html download <documentId> --out <file.html> [--block-id <id>]
                 Download exact source bytes. Standalone HTML pages need no block selector.

  attachments insert <documentId> --file <any> --base-revision <n> <location>
  attachments replace <documentId> --block-id <id> --file <any> --base-revision <n>
                 Replace an attachment's file; block identity and display fields are kept.

  schema [group.command]
                 Machine-readable command reference; "schema changes.prepare" also prints the
                 intent-edit and operation schemas generated from the public API contract.

Edits use the intent format documented in docs/cli.md. Prepared changes are tied to the
revision they were prepared against; a conflicting revision fails instead of overwriting.

Errors print one JSON document on stderr with schemaVersion, code, and nextAction.
Exit codes: 0 ok, 1 local/internal/renderer/journal failure, 2 usage, 3 auth_required, 4 access denied,
5 not found, 6 conflict, 7 unknown outcome, 8 network/busy, 130 canceled.`;

type Globals = {
  profile?: string;
  configDir?: string;
  format: OutputFormat;
  verbose: boolean;
  timeoutMs: number;
  help?: boolean;
  version?: boolean;
};

function parseGlobals(argv: string[]): { globals: Globals; rest: string[] } {
  const globals: Globals = { format: 'json', verbose: false, timeoutMs: 30_000 };
  const rest: string[] = [];
  const GLOBAL_FLAGS = new Set([
    '--profile',
    '--config-dir',
    '--format',
    '--verbose',
    '--timeout',
    '--help',
    '--version',
  ]);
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
      case '--verbose':
        if (inline !== undefined) throw new CliError('usage', '--verbose does not accept a value.');
        globals.verbose = true;
        break;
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
type CommandSpec = CommandContract & {
  run: (
    ctx: CommandContext,
    parsed: { values: ParsedValues; positionals: string[] },
  ) => Promise<{ data: unknown; text?: string }>;
};

const HTML_DISPLAY_OPTIONS: CommandContract['options'] = {
  title: {
    type: 'string',
    description:
      'HTML title, at most 200 characters; creation/insertion defaults to the filename (HTML 内容 for unnamed stdin).',
  },
  caption: { type: 'string', description: 'Caption, at most 2000 characters. The exact literal null clears it.' },
  height: {
    type: 'string',
    integer: true,
    minimum: 280,
    maximum: 960,
    description: 'Embedded preview height; defaults to 420.',
  },
  'external-resources': {
    type: 'string',
    enum: ['on', 'off'],
    description: 'Load declared external resources; defaults to on for new HTML.',
  },
};
const HTML_SOURCE_OPTIONS: CommandContract['options'] = {
  file: {
    type: 'string',
    required: true,
    description:
      'UTF-8 .html/.htm file, at most 5 MiB. Use - for binary-safe stdin; bytes are never unwrapped or executed.',
  },
  filename: {
    type: 'string',
    description: 'Basename ending in .html/.htm, only for --file -. Defaults to content.html.',
  },
};
const HTML_REVISION_OPTIONS: CommandContract['options'] = {
  'base-revision': { type: 'string', required: true, integer: true, minimum: 1 },
};

const COMMANDS: Record<string, Record<string, CommandSpec>> = {
  auth: {
    login: {
      description: 'Authorize this CLI through browser device approval.',
      options: { server: { type: 'string' }, name: { type: 'string' }, 'no-browser': { type: 'boolean' } },
      sideEffect: 'remote',
      retry: 'verify-first',
      run: (ctx, parsed) => authLogin(ctx, parsed.values),
    },
    status: {
      description: 'Show session state.',
      options: {},
      sideEffect: 'none',
      retry: 'safe',
      run: ctx => authStatus(ctx),
    },
    logout: {
      description: 'Revoke this CLI session.',
      options: {},
      sideEffect: 'remote',
      retry: 'verify-first',
      run: ctx => authLogout(ctx),
    },
  },
  config: {
    list: {
      description: 'List profiles.',
      options: {},
      sideEffect: 'none',
      retry: 'safe',
      run: ctx => configList(ctx),
    },
    use: {
      description: 'Select the current profile.',
      positionals: '<profile>',
      options: { server: { type: 'string' } },
      sideEffect: 'local',
      retry: 'safe',
      run: (ctx, parsed) => configUse(ctx, { ...parsed.values, _positional: parsed.positionals[0] }),
    },
  },
  search: {
    query: {
      description: 'Search pages and capture cards.',
      positionals: '<query>',
      options: {
        scope: { type: 'string', enum: ['documents', 'captures', 'all'] },
        tag: { type: 'string' },
        cursor: { type: 'string' },
        limit: { type: 'string', minimum: 1, maximum: 50 },
      },
      sideEffect: 'none',
      retry: 'safe',
      run: (ctx, parsed) => searchCommand(ctx, parsed.values),
    },
  },
  docs: {
    tree: {
      description: 'List the page tree.',
      options: { 'include-trashed': { type: 'boolean' } },
      sideEffect: 'none',
      retry: 'safe',
      run: (ctx, parsed) => docsTree(ctx, parsed.values),
    },
    get: {
      description: 'Show one page.',
      positionals: '<documentId>',
      options: {},
      sideEffect: 'none',
      retry: 'safe',
      run: (ctx, parsed) => docsGet(ctx, parsed.values),
    },
    read: {
      description: 'Read bounded content.',
      positionals: '<documentId>',
      options: {
        view: { type: 'string', enum: ['markdown', 'outline', 'blocks'] },
        'block-id': { type: 'string' },
        cursor: { type: 'string' },
      },
      sideEffect: 'none',
      retry: 'safe',
      run: (ctx, parsed) => docsRead(ctx, parsed.values),
    },
    create: {
      description: 'Create a page.',
      usage: 'dontskb docs create --title <title> [--markdown-file <file|->] [--parent-id <id>]',
      options: {
        title: { type: 'string', required: true },
        'markdown-file': { type: 'string', description: 'Markdown input file. Use - for stdin.' },
        'parent-id': { type: 'string' },
      },
      sideEffect: 'remote',
      retry: 'verify-first',
      run: (ctx, parsed) => docsCreate(ctx, parsed.values),
    },
    move: {
      description: 'Move a page in the tree.',
      positionals: '<documentId>',
      options: {
        'base-revision': { type: 'string', required: true, minimum: 1 },
        'parent-id': { type: 'string' },
        'before-id': { type: 'string' },
      },
      sideEffect: 'remote',
      retry: 'verify-first',
      run: (ctx, parsed) => docsMove(ctx, parsed.values),
    },
    trash: {
      description: 'Move a page to trash.',
      positionals: '<documentId>',
      options: { 'base-revision': { type: 'string', required: true, minimum: 1 } },
      sideEffect: 'remote',
      retry: 'verify-first',
      run: (ctx, parsed) => docsTrash(ctx, parsed.values),
    },
    restore: {
      description: 'Restore a page from trash.',
      positionals: '<documentId>',
      options: { 'base-revision': { type: 'string', required: true, minimum: 1 } },
      sideEffect: 'remote',
      retry: 'verify-first',
      run: (ctx, parsed) => docsRestore(ctx, parsed.values),
    },
    versions: {
      description: 'List page versions.',
      positionals: '<documentId>',
      options: { cursor: { type: 'string' }, limit: { type: 'string', minimum: 1, maximum: 100 } },
      sideEffect: 'none',
      retry: 'safe',
      run: (ctx, parsed) => docsVersions(ctx, parsed.values),
    },
    version: {
      description: 'Show one stored version.',
      positionals: '<documentId> <versionId>',
      options: {},
      sideEffect: 'none',
      retry: 'safe',
      run: (ctx, parsed) => docsVersion(ctx, parsed.values),
    },
  },
  captures: {
    'document-preview': {
      description: 'Save an immutable capture-to-page preview for review before creating a page.',
      positionals: '<id>',
      options: {
        'base-revision': { type: 'string' },
        title: { type: 'string' },
        'parent-id': { type: 'string' },
        out: { type: 'string' },
      },
      sideEffect: 'prepare',
      retry: 'verify-first',
      run: (ctx, parsed) => capturesDocumentPreview(ctx, parsed.values),
    },
    'create-document': {
      description: 'Create exactly the reviewed preview; retries reuse its operation ID and receipt.',
      positionals: '<id>',
      options: { 'preview-file': { type: 'string' } },
      sideEffect: 'remote',
      retry: 'idempotent',
      run: (ctx, parsed) => capturesCreateDocument(ctx, parsed.values),
    },
    create: {
      description:
        'Save a capture. Same operation ID and body replay the original receipt; the same URL can be saved again. Preview unavailable is successful, not an article snapshot.',
      usage:
        'dontskb captures create (--url <url> | --text-file <file|->) [--note <text>] [--title <text>] [--asset-id <id>...] [--operation-id <uuid>]',
      options: {
        url: { type: 'string', description: 'HTTP(S) URL, at most 4096 Unicode characters.' },
        'text-file': {
          type: 'string',
          description:
            'UTF-8 plain text file, at most 20000 Unicode characters. Use - for stdin. No text argv or shell evaluation.',
        },
        note: { type: 'string', description: 'Optional note, at most 10000 Unicode characters.' },
        title: { type: 'string', description: 'Optional title, at most 300 Unicode characters.' },
        'asset-id': {
          type: 'string',
          multiple: true,
          maxItems: 20,
          description: 'Existing asset UUID; repeat the flag, at most 20 values.',
        },
        'operation-id': {
          type: 'string',
          description:
            'UUID; generated before the write when omitted and emitted only in stderr diagnostics. Unknown outcome: reuse this UUID with exactly the same input.',
        },
      },
      constraints: [{ kind: 'exactlyOne', options: ['url', 'text-file'] }],
      sideEffect: 'remote',
      retry: 'idempotent',
      diagnostic: {
        type: 'object',
        required: ['event', 'operationId'],
        properties: { event: { const: 'capture_create' }, operationId: { type: 'string', format: 'uuid' } },
      },
      errorProperties: {
        operationId: {
          type: 'string',
          format: 'uuid',
          description:
            'Present on errors after the creation diagnostic, including unknown_outcome. Retry with this ID and exactly the same input.',
        },
      },
      result: {
        type: 'object',
        required: ['captureId', 'revision', 'previewStatus', 'duplicateUrl', 'webPath', 'webUrl'],
        properties: {
          captureId: { type: 'string', format: 'uuid' },
          revision: { type: 'integer', minimum: 1 },
          previewStatus: { type: 'string', enum: ['pending', 'ready', 'unavailable'] },
          duplicateUrl: { type: 'boolean' },
          webPath: { type: 'string' },
          webUrl: { type: 'string', format: 'uri' },
        },
      },
      run: (ctx, parsed) => capturesCreate(ctx, parsed.values),
    },
    list: {
      description: 'List capture cards; default active only. Preserve nextCursor with the same filters.',
      options: {
        query: { type: 'string' },
        kind: { type: 'string', enum: ['note', 'link', 'quote', 'image'] },
        source: { type: 'string', enum: ['web', 'cli', 'extension'], description: 'Capture source.' },
        trashed: { type: 'boolean' },
        unorganized: {
          type: 'boolean',
          description: 'Only cards without active linked pages, across the whole collection.',
        },
        cursor: { type: 'string' },
        limit: { type: 'string', integer: true, minimum: 1, maximum: 50 },
      },
      sideEffect: 'none',
      retry: 'safe',
      run: (ctx, parsed) => capturesList(ctx, parsed.values),
    },
    get: {
      description: 'Read one capture including saved source text and preview fields.',
      positionals: '<id>',
      options: {},
      sideEffect: 'none',
      retry: 'safe',
      run: (ctx, parsed) => capturesGet(ctx, parsed.values),
    },
    update: {
      description: 'Update user title or note. Literal null clears a field; an omitted field is unchanged.',
      positionals: '<id>',
      options: {
        'base-revision': {
          type: 'string',
          required: true,
          integer: true,
          minimum: 1,
          description: 'Current capture revision.',
        },
        title: { type: 'string' },
        note: { type: 'string' },
      },
      constraints: [{ kind: 'atLeastOne', options: ['title', 'note'] }],
      sideEffect: 'remote',
      retry: 'verify-first',
      run: (ctx, parsed) => capturesUpdate(ctx, parsed.values),
    },
    trash: {
      description: 'Move one capture to trash with revision protection.',
      positionals: '<id>',
      options: {
        'base-revision': {
          type: 'string',
          required: true,
          integer: true,
          minimum: 1,
          description: 'Current capture revision.',
        },
      },
      sideEffect: 'remote',
      retry: 'verify-first',
      run: (ctx, parsed) => capturesTrash(ctx, parsed.values),
    },
    restore: {
      description: 'Restore one capture with revision protection.',
      positionals: '<id>',
      options: {
        'base-revision': {
          type: 'string',
          required: true,
          integer: true,
          minimum: 1,
          description: 'Current capture revision.',
        },
      },
      sideEffect: 'remote',
      retry: 'verify-first',
      run: (ctx, parsed) => capturesRestore(ctx, parsed.values),
    },
  },
  blocks: {
    get: {
      description: 'Read block rows.',
      positionals: '<documentId>',
      options: { 'block-id': { type: 'string' } },
      sideEffect: 'none',
      retry: 'safe',
      run: (ctx, parsed) => blocksGet(ctx, parsed.values),
    },
  },
  changes: {
    prepare: {
      description: 'Compile intent edits into an atomic change; nothing is written.',
      positionals: '<documentId>',
      options: {
        'base-revision': { type: 'string', required: true, minimum: 1 },
        file: { type: 'string' },
        'operations-file': { type: 'string' },
        title: { type: 'string' },
        out: { type: 'string' },
      },
      constraints: [{ kind: 'exactlyOne', options: ['file', 'operations-file'] }],
      sideEffect: 'prepare',
      retry: 'safe',
      run: (ctx, parsed) => changesPrepare(ctx, parsed.values),
    },
    preview: {
      description: 'Validate a prepared change; nothing is written.',
      options: { file: { type: 'string', required: true } },
      sideEffect: 'none',
      retry: 'safe',
      run: (ctx, parsed) => changesPreview(ctx, parsed.values),
    },
    commit: {
      description: 'Apply a prepared change atomically.',
      options: { file: { type: 'string', required: true } },
      sideEffect: 'remote',
      retry: 'idempotent',
      run: (ctx, parsed) => changesCommit(ctx, parsed.values),
    },
    resume: {
      description: 'Resume a journaled or saved prepared change.',
      usage: 'dontskb changes resume <journalId> | dontskb changes resume --file <prepared.json>',
      positionals: '[journalId]',
      options: { file: { type: 'string' } },
      constraints: [
        {
          kind: 'exactlyOneInput',
          inputs: [
            { kind: 'positional', name: 'journalId' },
            { kind: 'option', name: 'file' },
          ],
        },
      ],
      sideEffect: 'remote',
      retry: 'idempotent',
      run: (ctx, parsed) => changesResume(ctx, parsed.values),
    },
    pending: {
      description: 'List journaled changes that do not have a success receipt.',
      options: { limit: { type: 'string', minimum: 1, maximum: 100 } },
      sideEffect: 'none',
      retry: 'safe',
      run: (ctx, parsed) => changesPending(ctx, parsed.values),
    },
    show: {
      description: 'Show one local change journal entry.',
      positionals: '<journalId>',
      options: {},
      sideEffect: 'none',
      retry: 'safe',
      run: (ctx, parsed) => changesShow(ctx, parsed.values),
    },
  },
  assets: {
    upload: {
      description: 'Upload a file as an asset (cached; identical files are reused).',
      positionals: '<file>',
      options: { 'asset-id': { type: 'string' } },
      sideEffect: 'remote',
      retry: 'verify-first',
      run: (ctx, parsed) => assetsUpload(ctx, parsed.values),
    },
    download: {
      description: 'Download an asset to a local file.',
      positionals: '<assetId>',
      options: { out: { type: 'string', required: true } },
      sideEffect: 'local',
      retry: 'safe',
      run: (ctx, parsed) => assetsDownload(ctx, parsed.values),
    },
  },
  images: {
    insert: {
      description: 'Prepare inserting an image block.',
      positionals: '<documentId>',
      options: {
        'base-revision': { type: 'string', required: true, minimum: 1 },
        file: { type: 'string', required: true },
        alt: { type: 'string' },
        'width-percent': { type: 'string', minimum: 20, maximum: 100 },
        alignment: { type: 'string', enum: ['left', 'center', 'right'] },
        'after-block-id': { type: 'string' },
        'before-block-id': { type: 'string' },
        'parent-block-id': { type: 'string' },
        at: { type: 'string', enum: ['start', 'end'] },
        out: { type: 'string' },
      },
      constraints: [
        { kind: 'atLeastOne', options: ['after-block-id', 'before-block-id', 'parent-block-id', 'at'] },
        { kind: 'atMostOne', options: ['after-block-id', 'before-block-id', 'parent-block-id'] },
        { kind: 'atMostOne', options: ['after-block-id', 'before-block-id', 'at'] },
      ],
      sideEffect: 'prepare',
      retry: 'verify-first',
      run: (ctx, parsed) => imagesInsert(ctx, parsed.values),
    },
    replace: {
      description: 'Prepare replacing an image block.',
      positionals: '<documentId>',
      options: {
        'base-revision': { type: 'string', required: true, minimum: 1 },
        'block-id': { type: 'string', required: true },
        file: { type: 'string', required: true },
        out: { type: 'string' },
      },
      sideEffect: 'prepare',
      retry: 'verify-first',
      run: (ctx, parsed) => imagesReplace(ctx, parsed.values),
    },
    update: {
      description: 'Prepare image display attribute changes.',
      positionals: '<documentId>',
      options: {
        'base-revision': { type: 'string', required: true, minimum: 1 },
        'block-id': { type: 'string', required: true },
        alt: { type: 'string' },
        'width-percent': { type: 'string', minimum: 20, maximum: 100 },
        alignment: { type: 'string', enum: ['left', 'center', 'right'] },
        out: { type: 'string' },
      },
      constraints: [{ kind: 'atLeastOne', options: ['alt', 'width-percent', 'alignment'] }],
      sideEffect: 'prepare',
      retry: 'safe',
      run: (ctx, parsed) => imagesUpdate(ctx, parsed.values),
    },
  },
  diagrams: {
    insert: {
      description: 'Prepare inserting a diagram block (source and preview together).',
      positionals: '<documentId>',
      options: {
        'base-revision': { type: 'string', required: true, minimum: 1 },
        source: { type: 'string' },
        preview: { type: 'string' },
        'source-asset-id': { type: 'string' },
        'preview-asset-id': { type: 'string' },
        title: { type: 'string' },
        'width-percent': { type: 'string', minimum: 20, maximum: 100 },
        alignment: { type: 'string', enum: ['left', 'center', 'right'] },
        'after-block-id': { type: 'string' },
        'before-block-id': { type: 'string' },
        'parent-block-id': { type: 'string' },
        at: { type: 'string', enum: ['start', 'end'] },
        out: { type: 'string' },
      },
      constraints: [
        { kind: 'exactlyOne', options: ['source', 'source-asset-id'] },
        { kind: 'allOrNone', options: ['source', 'preview'] },
        { kind: 'allOrNone', options: ['source-asset-id', 'preview-asset-id'] },
        { kind: 'atLeastOne', options: ['after-block-id', 'before-block-id', 'parent-block-id', 'at'] },
        { kind: 'atMostOne', options: ['after-block-id', 'before-block-id', 'parent-block-id'] },
        { kind: 'atMostOne', options: ['after-block-id', 'before-block-id', 'at'] },
      ],
      sideEffect: 'prepare',
      retry: 'verify-first',
      run: (ctx, parsed) => diagramsInsert(ctx, parsed.values),
    },
    replace: {
      description: 'Prepare replacing a diagram block (source and preview together).',
      positionals: '<documentId>',
      options: {
        'base-revision': { type: 'string', required: true, minimum: 1 },
        'block-id': { type: 'string', required: true },
        source: { type: 'string' },
        preview: { type: 'string' },
        'source-asset-id': { type: 'string' },
        'preview-asset-id': { type: 'string' },
        out: { type: 'string' },
      },
      constraints: [
        { kind: 'exactlyOne', options: ['source', 'source-asset-id'] },
        { kind: 'allOrNone', options: ['source', 'preview'] },
        { kind: 'allOrNone', options: ['source-asset-id', 'preview-asset-id'] },
      ],
      sideEffect: 'prepare',
      retry: 'verify-first',
      run: (ctx, parsed) => diagramsReplace(ctx, parsed.values),
    },
    update: {
      description: 'Prepare diagram display changes; never touches the source file.',
      positionals: '<documentId>',
      options: {
        'base-revision': { type: 'string', required: true, minimum: 1 },
        'block-id': { type: 'string', required: true },
        title: { type: 'string' },
        'width-percent': { type: 'string', minimum: 20, maximum: 100 },
        alignment: { type: 'string', enum: ['left', 'center', 'right'] },
        out: { type: 'string' },
      },
      constraints: [{ kind: 'atLeastOne', options: ['title', 'width-percent', 'alignment'] }],
      sideEffect: 'prepare',
      retry: 'safe',
      run: (ctx, parsed) => diagramsUpdate(ctx, parsed.values),
    },
    download: {
      description: "Download a diagram block's source and preview.",
      positionals: '<documentId>',
      options: { 'block-id': { type: 'string', required: true }, dir: { type: 'string' } },
      sideEffect: 'local',
      retry: 'safe',
      run: (ctx, parsed) => diagramsDownload(ctx, parsed.values),
    },
    render: {
      description: 'Export one page to PNG with the local draw.io desktop app.',
      options: {
        source: { type: 'string', required: true },
        out: { type: 'string' },
        page: { type: 'string', minimum: 1 },
        executable: { type: 'string' },
        'timeout-ms': { type: 'string', minimum: 1 },
      },
      sideEffect: 'local',
      retry: 'safe',
      run: (ctx, parsed) => diagramsRender(ctx, parsed.values),
    },
  },
  html: {
    create: {
      description:
        'Save HTML as a standalone page. Persist the frozen creation before sending; use html resume after an uncertain result.',
      options: {
        ...HTML_SOURCE_OPTIONS,
        ...HTML_DISPLAY_OPTIONS,
        'parent-id': { type: 'string', description: 'Existing parent page UUID; omit to save at workspace root.' },
      },
      sideEffect: 'remote',
      retry: 'verify-first',
      diagnostic: {
        type: 'object',
        required: ['event', 'operationId'],
        properties: { event: { const: 'html_create' }, operationId: { type: 'string', format: 'uuid' } },
      },
      errorProperties: {
        operationId: { type: 'string', format: 'uuid' },
        outcome: { type: 'string', enum: ['not_sent', 'succeeded'] },
        receipt: { type: 'object' },
      },
      result: {
        type: 'object',
        required: ['documentId', 'operationId', 'webUrl', 'revision'],
        properties: {
          documentId: { type: 'string', format: 'uuid' },
          operationId: { type: 'string', format: 'uuid' },
          webUrl: { type: 'string' },
          revision: { type: 'integer' },
          title: { type: 'string' },
          status: { type: 'string' },
        },
      },
      run: (ctx, parsed) => htmlCreate(ctx, parsed.values),
    },
    pending: {
      description:
        'List local HTML page creations without a saved success receipt; pending does not prove the server write failed.',
      options: { limit: { type: 'string', integer: true, minimum: 1, maximum: 100 } },
      sideEffect: 'none',
      retry: 'safe',
      run: (ctx, parsed) => htmlPending(ctx, parsed.values),
    },
    resume: {
      description:
        'Replay the same frozen HTML page creation with its operation ID and asset; requires the original server, account and workspace.',
      positionals: '<operationId>',
      options: {},
      sideEffect: 'remote',
      retry: 'idempotent',
      diagnostic: {
        type: 'object',
        required: ['event', 'operationId'],
        properties: { event: { const: 'html_create' }, operationId: { type: 'string', format: 'uuid' } },
      },
      errorProperties: { operationId: { type: 'string', format: 'uuid' } },
      run: (ctx, parsed) => htmlResume(ctx, parsed.values),
    },
    insert: {
      description:
        'Upload or reuse HTML and prepare an embed at an explicit location; page content is unchanged until changes commit.',
      positionals: '<documentId>',
      options: {
        ...HTML_SOURCE_OPTIONS,
        ...HTML_DISPLAY_OPTIONS,
        ...HTML_REVISION_OPTIONS,
        'after-block-id': { type: 'string' },
        'before-block-id': { type: 'string' },
        'parent-block-id': { type: 'string' },
        at: { type: 'string', enum: ['start', 'end'] },
        out: { type: 'string' },
      },
      constraints: [
        { kind: 'atLeastOne', options: ['after-block-id', 'before-block-id', 'parent-block-id', 'at'] },
        { kind: 'atMostOne', options: ['after-block-id', 'before-block-id', 'parent-block-id'] },
        { kind: 'atMostOne', options: ['after-block-id', 'before-block-id', 'at'] },
      ],
      sideEffect: 'prepare',
      retry: 'verify-first',
      run: (ctx, parsed) => htmlInsert(ctx, parsed.values),
    },
    replace: {
      description: 'Prepare a new immutable HTML source, retaining the block identity and all display settings.',
      positionals: '<documentId>',
      options: {
        ...HTML_SOURCE_OPTIONS,
        ...HTML_REVISION_OPTIONS,
        'block-id': { type: 'string', required: true },
        out: { type: 'string' },
      },
      sideEffect: 'prepare',
      retry: 'verify-first',
      run: (ctx, parsed) => htmlReplace(ctx, parsed.values),
    },
    update: {
      description:
        'Prepare HTML display settings without changing or uploading source bytes. Changing an embed title does not rename the page.',
      positionals: '<documentId>',
      options: {
        ...HTML_DISPLAY_OPTIONS,
        ...HTML_REVISION_OPTIONS,
        'block-id': { type: 'string', required: true },
        out: { type: 'string' },
      },
      constraints: [{ kind: 'atLeastOne', options: ['title', 'caption', 'height', 'external-resources'] }],
      sideEffect: 'prepare',
      retry: 'safe',
      run: (ctx, parsed) => htmlUpdate(ctx, parsed.values),
    },
    download: {
      description:
        'Download original HTML bytes without executing them; omit block-id only for a page containing exactly one HTML block.',
      positionals: '<documentId>',
      options: { out: { type: 'string', required: true }, 'block-id': { type: 'string' } },
      sideEffect: 'local',
      retry: 'safe',
      run: (ctx, parsed) => htmlDownload(ctx, parsed.values),
    },
  },
  attachments: {
    insert: {
      description: 'Prepare inserting an attachment block.',
      positionals: '<documentId>',
      options: {
        'base-revision': { type: 'string', required: true, minimum: 1 },
        file: { type: 'string', required: true },
        'after-block-id': { type: 'string' },
        'before-block-id': { type: 'string' },
        'parent-block-id': { type: 'string' },
        at: { type: 'string', enum: ['start', 'end'] },
        out: { type: 'string' },
      },
      constraints: [
        { kind: 'atLeastOne', options: ['after-block-id', 'before-block-id', 'parent-block-id', 'at'] },
        { kind: 'atMostOne', options: ['after-block-id', 'before-block-id', 'parent-block-id'] },
        { kind: 'atMostOne', options: ['after-block-id', 'before-block-id', 'at'] },
      ],
      sideEffect: 'prepare',
      retry: 'verify-first',
      run: (ctx, parsed) => attachmentsInsert(ctx, parsed.values),
    },
    replace: {
      description: "Prepare replacing an attachment block's file.",
      positionals: '<documentId>',
      options: {
        'base-revision': { type: 'string', required: true, minimum: 1 },
        'block-id': { type: 'string', required: true },
        file: { type: 'string', required: true },
        out: { type: 'string' },
      },
      sideEffect: 'prepare',
      retry: 'verify-first',
      run: (ctx, parsed) => attachmentsReplace(ctx, parsed.values),
    },
  },
  schema: {
    get: {
      description: 'Print machine-readable command and contract reference (schema [group.command]).',
      positionals: '[group.command]',
      options: {},
      sideEffect: 'none',
      retry: 'safe',
      run: (ctx, parsed) => Promise.resolve(schemaCommand(ctx, parsed.values, COMMANDS)),
    },
  },
};

const POSITIONAL_ALIASES = new Set(['search', 'docs', 'blocks', 'assets', 'images', 'diagrams', 'html', 'attachments']);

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
    parsed = parseArgs({
      args: rest.slice(2),
      options: parserOptions(spec.options),
      strict: true,
      allowPositionals: true,
    });
  } catch (error) {
    throw new CliError('usage', error instanceof Error ? error.message : String(error));
  }
  validateInvocation(spec, parsed.values, parsed.positionals);
  const layout = resolveLayout(globals.configDir);
  const profile = globals.profile ?? (await loadConfig(layout)).currentProfile;
  if (!isValidProfileName(profile)) throw new CliError('usage', `Invalid profile name: ${profile}`);
  const ctx: CommandContext = {
    layout,
    profile,
    format: globals.format,
    verbose: globals.verbose,
    timeoutMs: globals.timeoutMs,
    signal,
  };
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
    const format: OutputFormat = argv.some(
      (value, index) => value === '--format=text' || (value === '--format' && argv[index + 1] === 'text'),
    )
      ? 'text'
      : 'json';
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
