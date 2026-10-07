export interface DirectAssetStorage {
  signUpload(
    key: string,
    mimeType: string,
    expiresAt: Date,
    now: Date,
  ): Promise<{ url: string; headers: Record<string, string> }>;
  signRead(key: string, expiresAt: Date, now: Date): Promise<string>;
  inspect(
    key: string,
  ): Promise<{ size: number; mimeType: string; disposition?: string | undefined; etag: string } | null>;
  read(key: string, etag: string): Promise<Uint8Array>;
  remove(key: string): Promise<void>;
}

export interface AssetStorage {
  /** Optional bounded streaming for publication; original bytes remain immutable. */
  stream?(key: string): Promise<AsyncIterable<Uint8Array>>;
  /** Public origins of private storage endpoints, excluded from untrusted HTML runtimes. */
  readonly htmlExcludedOrigins?: readonly string[];
  remove(key: string): Promise<void>;
  put(key: string, bytes: Uint8Array, mimeType?: string): Promise<void>;
  read(key: string): Promise<Uint8Array>;
  readonly direct?: DirectAssetStorage;
}
