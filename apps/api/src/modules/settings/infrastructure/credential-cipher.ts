import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

/** Versioned AES-256-GCM envelope; AAD prevents moving credentials between owners or fields. */
export class CredentialCipher {
  private readonly key: Buffer | null;
  constructor(encodedKey: string | undefined) {
    this.key =
      encodedKey && /^[a-fA-F0-9]{64}$/.test(encodedKey)
        ? Buffer.from(encodedKey, 'hex')
        : encodedKey && /^[A-Za-z0-9+/]{43}=$/.test(encodedKey)
          ? Buffer.from(encodedKey, 'base64')
          : null;
  }
  get available(): boolean {
    return this.key?.length === 32;
  }
  encrypt(plaintext: string, context: string): string {
    if (!this.available || !this.key)
      throw new Error('SETTINGS_ENCRYPTION_KEY must encode 32 bytes using hex or base64');
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.key, iv);
    cipher.setAAD(Buffer.from(context));
    const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    return ['v1', iv.toString('base64'), cipher.getAuthTag().toString('base64'), encrypted.toString('base64')].join(
      '.',
    );
  }
  decrypt(envelope: string, context: string): string {
    if (!this.available || !this.key) throw new Error('Settings encryption key unavailable');
    try {
      const [version, iv, tag, encrypted, extra] = envelope.split('.');
      if (version !== 'v1' || !iv || !tag || !encrypted || extra !== undefined) throw new Error();
      const decipher = createDecipheriv('aes-256-gcm', this.key, Buffer.from(iv, 'base64'));
      decipher.setAAD(Buffer.from(context));
      decipher.setAuthTag(Buffer.from(tag, 'base64'));
      return Buffer.concat([decipher.update(Buffer.from(encrypted, 'base64')), decipher.final()]).toString('utf8');
    } catch {
      throw new Error('Settings credential cannot be decrypted');
    }
  }
}
