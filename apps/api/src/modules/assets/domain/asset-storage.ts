export interface DirectAssetStorage {
  signUpload(
    key: string,
    mimeType: string,
    expiresAt: Date,
    now: Date,
  ): Promise<{ url: string; headers: Record<string, string> }>;
  signRead(key: string, expiresAt: Date, now: Date): Promise<string>;
  inspect(key: string): Promise<{ size: number; mimeType: string; etag: string } | null>;
  read(key: string, etag: string): Promise<Uint8Array>;
  remove(key: string): Promise<void>;
}

export interface AssetStorage {
  put(key: string, bytes: Uint8Array, mimeType?: string): Promise<void>;
  read(key: string): Promise<Uint8Array>;
  readonly direct?: DirectAssetStorage;
}
