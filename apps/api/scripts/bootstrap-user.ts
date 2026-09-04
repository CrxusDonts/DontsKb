import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';

import { eq } from 'drizzle-orm';

import { createDatabaseClient } from '../src/db/client';
import { user, workspaceMembers, workspaces } from '../src/db/schema';
import { createAuth } from '../src/modules/identity/infrastructure/auth';

type BootstrapArguments = {
  email: string;
  passwordEnvironment?: 'E2E_PASSWORD';
};

type BootstrapUserInput = {
  databaseUrl: string;
  email: string;
  password: string;
};

export function parseBootstrapArguments(arguments_: string[]): BootstrapArguments {
  let email: string | undefined;
  let passwordEnvironment: 'E2E_PASSWORD' | undefined;

  for (let index = 0; index < arguments_.length; index += 1) {
    const argument = arguments_[index];
    if (argument === '--password') {
      throw new Error('--password is not supported; enter it interactively instead.');
    }
    if (argument === '--email') {
      email = arguments_[index + 1];
      index += 1;
      continue;
    }
    if (argument === '--password-env') {
      const environmentName = arguments_[index + 1];
      if (environmentName !== 'E2E_PASSWORD') {
        throw new Error('--password-env only accepts E2E_PASSWORD for automated E2E runs.');
      }
      passwordEnvironment = environmentName;
      index += 1;
      continue;
    }
    throw new Error(`Unknown argument: ${argument ?? '(missing)'}`);
  }

  const normalizedEmail = email?.trim().toLowerCase();
  if (normalizedEmail === undefined || normalizedEmail.length === 0) {
    throw new Error('--email <email> is required.');
  }

  return {
    email: normalizedEmail,
    ...(passwordEnvironment === undefined ? {} : { passwordEnvironment }),
  };
}

async function readHiddenPassword(): Promise<string> {
  const input = process.stdin;
  if (!input.isTTY || typeof input.setRawMode !== 'function') {
    throw new Error('Interactive password input requires a TTY.');
  }

  process.stdout.write('Password: ');
  return new Promise((resolve, reject) => {
    const wasRaw = input.isRaw;
    let password = '';

    const finish = (error?: Error) => {
      input.off('data', onData);
      input.setRawMode(wasRaw);
      input.pause();
      process.stdout.write('\n');
      if (error === undefined) {
        resolve(password);
      } else {
        reject(error);
      }
    };

    const onData = (chunk: Buffer | string) => {
      for (const character of chunk.toString()) {
        if (character === '\u0003') {
          finish(new Error('Password entry cancelled.'));
          return;
        }
        if (character === '\r' || character === '\n') {
          finish();
          return;
        }
        if (character === '\u007f') {
          password = password.slice(0, -1);
          continue;
        }
        if (character >= ' ') {
          password += character;
        }
      }
    };

    input.setRawMode(true);
    input.resume();
    input.on('data', onData);
  });
}

export async function bootstrapUser(input: BootstrapUserInput): Promise<{ created: boolean; workspaceId: string }> {
  const database = createDatabaseClient(input.databaseUrl);
  try {
    const existingUsers = await database.db
      .select({ id: user.id, email: user.email })
      .from(user)
      .limit(2);
    const existingUser = existingUsers.find((candidate) => candidate.email === input.email);

    if (existingUsers.length > 0 && existingUser === undefined) {
      throw new Error('Bootstrap is already complete for another user.');
    }

    let userId = existingUser?.id;
    let created = false;
    if (userId === undefined) {
      const bootstrapAuth = createAuth(database.db, { allowSignUp: true });
      const result = await bootstrapAuth.api.signUpEmail({
        body: {
          name: input.email.split('@')[0] || 'Owner',
          email: input.email,
          password: input.password,
        },
      });
      userId = result.user.id;
      created = true;
    }

    const memberships = await database.db
      .select({ workspaceId: workspaceMembers.workspaceId })
      .from(workspaceMembers)
      .where(eq(workspaceMembers.userId, userId))
      .limit(1);
    const existingWorkspaceId = memberships[0]?.workspaceId;
    if (existingWorkspaceId !== undefined) {
      return { created, workspaceId: existingWorkspaceId };
    }

    const workspaceId = randomUUID();
    const now = new Date();
    await database.db.transaction(async (transaction) => {
      await transaction.insert(workspaces).values({
        id: workspaceId,
        name: 'Personal',
        createdAt: now,
        updatedAt: now,
      });
      await transaction.insert(workspaceMembers).values({
        workspaceId,
        userId,
        createdAt: now,
      });
    });

    return { created, workspaceId };
  } finally {
    await database.close();
  }
}

async function main(): Promise<void> {
  const arguments_ = parseBootstrapArguments(process.argv.slice(2));
  const databaseUrl = process.env.DATABASE_URL;
  if (databaseUrl === undefined) {
    throw new Error('DATABASE_URL is required.');
  }
  if (arguments_.passwordEnvironment !== undefined && process.env.NODE_ENV !== 'test') {
    throw new Error('--password-env is only available with NODE_ENV=test.');
  }

  const password = arguments_.passwordEnvironment === undefined
    ? await readHiddenPassword()
    : process.env.E2E_PASSWORD;
  if (password === undefined || password.length === 0) {
    throw new Error('E2E_PASSWORD is required when --password-env E2E_PASSWORD is used.');
  }

  const result = await bootstrapUser({
    databaseUrl,
    email: arguments_.email,
    password,
  });
  process.stdout.write(result.created
    ? `Created the owner and personal workspace ${result.workspaceId}.\n`
    : `Bootstrap already complete for personal workspace ${result.workspaceId}.\n`);
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}
