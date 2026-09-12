import { verifyPassword } from 'better-auth/crypto';
import { and, eq, sql } from 'drizzle-orm';
import type { DatabaseClient } from '../../../db/client';
import { account, user } from '../../../db/schema';
import type { CredentialVerifier } from '../application/auth-ports';

// A real Better Auth scrypt hash ensures unknown accounts perform the same password work.
const DUMMY_HASH =
  '8114d5e0a63ee9cf71bc6375659d5964:a991183ff985b593c5d10667b9093c2e294347db10b2fb739a4d55ddbcae2c4dddcc841e23d3e86e14d6bf660b229f358e7ba0070c93a2921dd22427bd95ab6a';

export class PasswordCredentials implements CredentialVerifier {
  constructor(private readonly database: DatabaseClient) {}
  async verify(email: string, password: string): Promise<string | null> {
    const [credential] = await this.database
      .select({ userId: user.id, password: account.password })
      .from(user)
      .innerJoin(account, eq(account.userId, user.id))
      .where(and(sql`lower(${user.email}) = ${email}`, eq(account.providerId, 'credential')))
      .limit(1);
    const valid = await verifyPassword({ hash: credential?.password ?? DUMMY_HASH, password });
    return credential?.password && valid ? credential.userId : null;
  }
}
