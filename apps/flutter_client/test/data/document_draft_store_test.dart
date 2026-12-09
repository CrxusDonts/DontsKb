import 'dart:io';

import 'package:dontskb_client/data/document_draft_store.dart';
import 'package:flutter_test/flutter_test.dart';

Map<String, dynamic> _content(String text) => {
  'schemaVersion': 4,
  'editor': {
    'type': 'doc',
    'content': [
      {
        'type': 'paragraph',
        'attrs': {'blockId': 'p1'},
        'content': [
          {'type': 'text', 'text': text},
        ],
      },
    ],
  },
};

void main() {
  group('LocalDocumentDraftStore', () {
    late Directory tempDir;
    late LocalDocumentDraftStore store;

    setUp(() async {
      tempDir = await Directory.systemTemp.createTemp('dontskb-draft-test-');
      store = LocalDocumentDraftStore(supportDirectory: () async => tempDir);
    });

    tearDown(() async {
      if (await tempDir.exists()) {
        await tempDir.delete(recursive: true);
      }
    });

    test(
      'persists drafts atomically and isolates by origin, account and document',
      () async {
        const keyA = (
          origin: 'https://kb-a.test',
          accountId: 'acc-1',
          documentId: 'doc-1',
        );
        const keyOtherOrigin = (
          origin: 'https://kb-b.test',
          accountId: 'acc-1',
          documentId: 'doc-1',
        );
        const keyOtherAccount = (
          origin: 'https://kb-a.test',
          accountId: 'acc-2',
          documentId: 'doc-1',
        );
        const keyOtherDoc = (
          origin: 'https://kb-a.test',
          accountId: 'acc-1',
          documentId: 'doc-2',
        );

        final updatedAt = DateTime.utc(2026, 12, 9, 10, 30, 0);
        await store.write(
          keyA,
          DocumentDraft(
            baseRevision: 3,
            title: '本地草稿 A',
            content: _content('正文 A'),
            updatedAt: updatedAt,
            draftRevision: 1,
          ),
        );
        await store.write(
          keyOtherAccount,
          DocumentDraft(
            baseRevision: 7,
            title: '其他账号草稿',
            content: _content('正文 B'),
            updatedAt: updatedAt,
            draftRevision: 2,
          ),
        );

        final loadedA = await store.read(keyA);
        expect(loadedA, isNotNull);
        expect(loadedA!.baseRevision, 3);
        expect(loadedA.title, '本地草稿 A');
        expect(loadedA.updatedAt, updatedAt);
        expect(loadedA.draftRevision, 1);
        expect(
          (((loadedA.content['editor'] as Map)['content'] as List).first
              as Map)['content'][0]['text'],
          '正文 A',
        );

        expect(await store.read(keyOtherOrigin), isNull);
        expect(await store.read(keyOtherDoc), isNull);
        final loadedOtherAccount = await store.read(keyOtherAccount);
        expect(loadedOtherAccount?.title, '其他账号草稿');

        final draftDir = Directory('${tempDir.path}/document-drafts-v1');
        final tmpFiles = draftDir
            .listSync()
            .where((entry) => entry.path.endsWith('.tmp'))
            .toList();
        expect(tmpFiles, isEmpty);
      },
    );

    test('deleteIfMatching removes only matching draftRevision and keeps newer drafts', () async {
      const key = (
        origin: 'https://kb.test',
        accountId: 'acc-1',
        documentId: 'doc-1',
      );
      final now = DateTime.utc(2026, 12, 9, 12, 0, 0);

      await store.write(
        key,
        DocumentDraft(
          baseRevision: 1,
          title: 'v1',
          content: _content('v1'),
          updatedAt: now,
          draftRevision: 1,
        ),
      );
      await store.write(
        key,
        DocumentDraft(
          baseRevision: 1,
          title: 'v2',
          content: _content('v2'),
          updatedAt: now.add(const Duration(seconds: 1)),
          draftRevision: 2,
        ),
      );

      // Older draft revision must not overwrite a newer persisted draft.
      await store.write(
        key,
        DocumentDraft(
          baseRevision: 1,
          title: 'stale v1',
          content: _content('stale'),
          updatedAt: now,
          draftRevision: 1,
        ),
      );
      expect((await store.read(key))?.title, 'v2');

      // Confirming draftRevision 1 must leave future draftRevision 2 untouched.
      expect(await store.deleteIfMatching(key, draftRevision: 1), isFalse);
      expect((await store.read(key))?.draftRevision, 2);
      expect((await store.read(key))?.title, 'v2');

      // Matching draftRevision 2 cleans up the stored draft.
      expect(await store.deleteIfMatching(key, draftRevision: 2), isTrue);
      expect(await store.read(key), isNull);
    });

    test(
      'returns null cleanly when a stored draft file is corrupted',
      () async {
        const key = (
          origin: 'https://kb.test',
          accountId: 'acc-1',
          documentId: 'doc-corrupt',
        );
        await store.write(
          key,
          DocumentDraft(
            baseRevision: 1,
            title: 'ok',
            content: _content('ok'),
            updatedAt: DateTime.utc(2026, 12, 9),
            draftRevision: 1,
          ),
        );
        final draftDir = Directory('${tempDir.path}/document-drafts-v1');
        final jsonFile = draftDir.listSync().whereType<File>().singleWhere(
          (file) => file.path.endsWith('.json'),
        );
        await jsonFile.writeAsString('{broken-json');

        expect(await store.read(key), isNull);
      },
    );
  });

  group('InMemoryDocumentDraftStore', () {
    test(
      'enforces monotonic draftRevision and matching delete semantics',
      () async {
        final store = InMemoryDocumentDraftStore();
        const key = (
          origin: 'https://kb.test',
          accountId: 'acc-1',
          documentId: 'doc-1',
        );
        final now = DateTime.utc(2026, 12, 9);

        await store.write(
          key,
          DocumentDraft(
            baseRevision: 2,
            title: 'rev-2',
            content: _content('two'),
            updatedAt: now,
            draftRevision: 2,
          ),
        );
        await store.write(
          key,
          DocumentDraft(
            baseRevision: 2,
            title: 'rev-1',
            content: _content('one'),
            updatedAt: now,
            draftRevision: 1,
          ),
        );
        expect((await store.read(key))?.title, 'rev-2');
        expect(await store.deleteIfMatching(key, draftRevision: 1), isFalse);
        expect(await store.deleteIfMatching(key, draftRevision: 2), isTrue);
        expect(await store.read(key), isNull);
      },
    );
  });
}
