// Run after building the SDK; credentials come only from the process environment.
import { readFile, writeFile } from 'node:fs/promises';
import { createDontsKbClient } from '../dist/index.js';
const { KB_URL, KB_EMAIL, KB_PASSWORD, KB_DOCUMENT_ID, KB_TITLE, KB_CHANGE_FILE } = process.env;
if (![KB_URL, KB_EMAIL, KB_PASSWORD, KB_CHANGE_FILE].every(Boolean)) {
  throw new Error('Set KB_URL, KB_EMAIL, KB_PASSWORD and KB_CHANGE_FILE.');
}
const kb = createDontsKbClient({ baseUrl: KB_URL });
await kb.auth.login({ email: KB_EMAIL, password: KB_PASSWORD });
try {
  if (process.argv.includes('--resume')) {
    const result = await kb.changes.resume(JSON.parse(await readFile(KB_CHANGE_FILE, 'utf8')));
    console.log(`Confirmed revision ${result.document.revision}; replayed=${result.replayed}`);
  } else {
    if (!KB_DOCUMENT_ID || KB_TITLE === undefined) throw new Error('Set KB_DOCUMENT_ID and KB_TITLE.');
    const document = await kb.documents.get(KB_DOCUMENT_ID);
    const prepared = await kb.changes.prepare({
      documentId: document.id,
      baseRevision: document.revision,
      title: KB_TITLE,
      operations: [],
    });
    await kb.changes.preview(prepared);
    await writeFile(KB_CHANGE_FILE, JSON.stringify(prepared), { mode: 0o600, flag: 'wx' });
    const result = await kb.changes.commit(prepared);
    console.log(`Confirmed revision ${result.document.revision}`);
  }
} finally {
  await kb.auth.logout();
}
