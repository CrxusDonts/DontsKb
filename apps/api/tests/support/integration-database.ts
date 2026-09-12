export function requireIntegrationDatabaseUrl(): string {
  const databaseUrl = process.env.TEST_DATABASE_URL;
  if (databaseUrl === undefined) {
    throw new Error('TEST_DATABASE_URL is required for PostgreSQL integration tests.');
  }
  return databaseUrl;
}
