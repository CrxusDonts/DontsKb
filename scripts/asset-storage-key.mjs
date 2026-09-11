// Archive-side validation of the API assets/domain/asset-storage-key contract.
// Kept dependency-free so backup/restore also runs without an API build.
const uuid = '[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';
const pattern = new RegExp(
  `^workspaces/${uuid}/assets/(\\d{4})/(0[1-9]|1[0-2])/(0[1-9]|[12]\\d|3[01])/${uuid}/original\\.(png|jpg|gif|webp|pdf|txt|md|csv|json|zip)$`,
);

export function isAssetStorageKey(key) {
  if (typeof key !== 'string') return false;
  const match = pattern.exec(key);
  if (!match || match[0] !== key) return false;
  const date = `${match[1]}-${match[2]}-${match[3]}`;
  const timestamp = Date.parse(`${date}T00:00:00Z`);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === date;
}
