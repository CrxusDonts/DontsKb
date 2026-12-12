import 'dart:async';

import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:dontskb_client/data/api_client.dart';
import 'package:dontskb_client/data/document_draft_store.dart';
import 'package:dontskb_client/features/documents/document_session.dart';
import 'package:dontskb_client/platform/editor_view.dart';

Map<String, dynamic> doc(int revision, String title) => {
  'revision': revision,
  'title': title,
  'content': {
    'schemaVersion': 4,
    'editor': {'type': 'doc', 'content': []},
  },
};

class FakeApi extends ApiClient {
  FakeApi() : super(origin: Uri.parse('https://example.test'));
  final writes = <Map<String, dynamic>>[];
  final creates = <Map<String, dynamic>>[];
  Future<Object?> Function(Map<String, dynamic>)? write;
  Future<Object?> Function()? create;
  Future<Object?> Function()? read;
  @override
  Future<Object?> put(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) {
    final body = Map<String, dynamic>.from(data as Map);
    writes.add(body);
    return write!(body);
  }

  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) => read!();

  @override
  Future<Object?> post(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) {
    expect(path, '/api/v1/documents');
    creates.add(Map<String, dynamic>.from(data as Map));
    return create!();
  }
}

void main() {
  test('title edits reuse immutable document content and undo stays clean', () {
    final initial = doc(1, 'a');
    final s = DocumentSession(FakeApi(), 'id', initial);
    addTearDown(s.dispose);
    final original = s.current.content;
    s.change(title: 'b');
    expect(s.current.content, same(original));
    s.change(title: 'a');
    expect(s.dirty, isFalse);
    final incoming = {
      'type': 'doc',
      'content': <dynamic>[
        {'type': 'paragraph'},
      ],
    };
    s.change(editor: incoming);
    (incoming['content'] as List).clear();
    final nodes = s.current.content['editor']['content'] as List;
    expect(nodes, hasLength(1));
    expect(() => nodes.clear(), throwsUnsupportedError);
    expect(() => nodes.first['type'] = 'other', throwsUnsupportedError);
    expect(
      () => s.current.content['schemaVersion'] = 5,
      throwsUnsupportedError,
    );
  });

  test('edits during save use the returned revision', () async {
    final api = FakeApi();
    final first = Completer<Object?>();
    api.write = (body) => api.writes.length == 1
        ? first.future
        : Future.value(doc(3, body['title'] as String));
    final s = DocumentSession(api, 'id', doc(1, 'a'));
    s.change(title: 'b');
    final save = s.save();
    s.change(title: 'c');
    first.complete(doc(2, 'b'));
    await save;
    expect(api.writes.map((e) => e['baseRevision']), [1, 2]);
    expect(s.status, SaveStatus.saved);
    expect(s.current.title, 'c');
    s.dispose();
  });
  test('lost response is reconciled without duplicate write', () async {
    final api = FakeApi();
    api.write = (_) async => throw const ApiException(message: 'offline');
    api.read = () async => doc(2, 'b');
    final s = DocumentSession(api, 'id', doc(1, 'a'));
    s.change(title: 'b');
    await s.save();
    expect(s.status, SaveStatus.saved);
    expect(api.writes.length, 1);
    s.dispose();
  });
  test('unknown outcome cannot be retried without a successful read', () async {
    final api = FakeApi();
    api.write = (_) async => throw const ApiException(message: 'offline');
    api.read = () async => throw const ApiException(message: 'offline');
    final s = DocumentSession(api, 'id', doc(1, 'a'));
    s.change(title: 'b');
    await s.save();
    await s.save();
    expect(s.status, SaveStatus.unknown);
    expect(api.writes.length, 1);
    s.dispose();
  });
  test('concurrent revision preserves local edits', () async {
    final api = FakeApi();
    api.write = (_) async =>
        throw const ApiException(message: 'conflict', statusCode: 409);
    api.read = () async => doc(2, 'remote');
    final s = DocumentSession(api, 'id', doc(1, 'a'));
    s.change(title: 'local');
    await s.save();
    expect(s.status, SaveStatus.conflict);
    expect(s.current.title, 'local');
    expect(s.serverVersion!.title, 'remote');
    s.dispose();
  });
  test(
    'conflict copy retries the same content and retains subsequent edits',
    () async {
      final api = FakeApi();
      api.write = (_) async =>
          throw const ApiException(message: 'conflict', statusCode: 409);
      api.read = () async => doc(2, 'remote');
      final s = DocumentSession(api, 'id', doc(1, 'a'));
      addTearDown(s.dispose);
      final editor = {
        'type': 'doc',
        'content': [
          {
            'type': 'paragraph',
            'attrs': {'blockId': 'copy-me'},
            'content': [
              {'type': 'text', 'text': '尚未保存的正文'},
            ],
          },
        ],
      };
      s.change(title: 'local', editor: editor);
      await s.save();
      api.create = () async => throw const ApiException(message: 'lost reply');
      await expectLater(s.createConflictCopy(), throwsA(isA<ApiException>()));
      expect(s.hasPendingConflictCopy, isTrue);
      s.change(title: 'later edit');
      api.create = () async => {'id': 'copy'};
      final earlier = await s.createConflictCopy();
      expect(earlier.id, 'copy');
      expect(earlier.includesCurrent, isFalse);
      expect(api.creates.last, api.creates.first);
      expect(api.creates.first, containsPair('title', 'local 副本'));
      expect(
        api.creates.first,
        containsPair('content', {'schemaVersion': 4, 'editor': editor}),
      );
      expect(s.current.title, 'later edit');
      expect(s.hasPendingConflictCopy, isFalse);
      final latest = await s.createConflictCopy();
      expect(latest.includesCurrent, isTrue);
      expect(api.creates.last, containsPair('title', 'later edit 副本'));
      expect(
        api.creates.last['operationId'],
        isNot(api.creates.first['operationId']),
      );
      expect(api.writes, hasLength(1));
    },
  );
  test('unavailable editor snapshot blocks a write', () async {
    final api = FakeApi();
    final s = DocumentSession(api, 'id', doc(1, 'a'));
    s.requestDocumentSnapshot = () async => null;
    s.change(title: 'local');
    await s.save();
    expect(s.status, SaveStatus.error);
    expect(api.writes, isEmpty);
    expect(s.current.title, 'local');
    s.dispose();
  });
  test('snapshot is included in the whole-document write', () async {
    final api = FakeApi();
    api.write = (_) async => doc(2, 'b');
    final s = DocumentSession(api, 'id', doc(1, 'a'));
    s.requestDocumentSnapshot = () async => const EditorSnapshot(
      title: 'b',
      content: {
        'type': 'doc',
        'content': [
          {
            'type': 'paragraph',
            'attrs': {'blockId': 'one'},
          },
        ],
      },
    );
    s.change(title: 'b');
    await s.save();
    final body = api.writes.single;
    expect(
      (body['content'] as Map)['editor']['content'][0]['attrs']['blockId'],
      'one',
    );
    s.dispose();
  });
  test(
    'atomic document snapshot updates both title and body before write',
    () async {
      final api = FakeApi();
      api.write = (body) async => doc(2, body['title'] as String);
      final s = DocumentSession(api, 'id', doc(1, 'a'));
      s.requestDocumentSnapshot = () async => const EditorSnapshot(
        title: '原子标题',
        content: {
          'type': 'doc',
          'content': [
            {
              'type': 'paragraph',
              'attrs': {'blockId': 'atomic'},
            },
          ],
        },
      );
      s.change(title: '旧草稿');
      await s.save();
      final body = api.writes.single;
      expect(body['title'], '原子标题');
      expect(
        (body['content'] as Map)['editor']['content'][0]['attrs']['blockId'],
        'atomic',
      );
      expect(s.confirmed.title, '原子标题');
      s.dispose();
    },
  );
  test('unchanged change notification does not schedule save or trigger saving status', () async {
    final api = FakeApi();
    final initial = doc(1, '标题');
    final s = DocumentSession(api, 'id', initial);
    var snapshotCalls = 0;
    s.requestDocumentSnapshot = () async {
      snapshotCalls += 1;
      return EditorSnapshot(
        title: initial['title'] as String,
        content: Map<String, dynamic>.from(
          (initial['content'] as Map)['editor'] as Map,
        ),
      );
    };
    final statuses = <SaveStatus>[];
    s.addListener(() {
      statuses.add(s.status);
    });

    s.change(
      editor: Map<String, dynamic>.from(
        (initial['content'] as Map)['editor'] as Map,
      ),
    );
    expect(s.dirty, isFalse);
    expect(s.status, SaveStatus.saved);

    await Future<void>.delayed(const Duration(milliseconds: 900));
    expect(snapshotCalls, 0);
    expect(api.writes, isEmpty);

    await s.save();
    expect(api.writes, isEmpty);
    expect(statuses, everyElement(SaveStatus.saved));
    s.dispose();
  });

  test(
    'real non-default attr resets and text edits mark dirty and trigger PUT',
    () async {
      final api = FakeApi();
      api.write = (body) async => doc(2, body['title'] as String);
      final initial = <String, dynamic>{
        'revision': 1,
        'title': '非默认属性',
        'content': {
          'schemaVersion': 4,
          'editor': {
            'type': 'doc',
            'content': [
              {
                'type': 'orderedList',
                'attrs': {'blockId': 'ol1', 'start': 3},
                'content': [
                  {
                    'type': 'listItem',
                    'attrs': {'blockId': 'li1'},
                    'content': [
                      {
                        'type': 'paragraph',
                        'attrs': {'blockId': 'p1'},
                        'content': [
                          {'type': 'text', 'text': '第三项'},
                        ],
                      },
                    ],
                  },
                ],
              },
              {
                'type': 'codeBlock',
                'attrs': {
                  'blockId': 'cb1',
                  'widthPercent': 60,
                  'alignment': 'center',
                  'blockHeight': 300,
                  'language': 'ts',
                },
                'content': [
                  {'type': 'text', 'text': 'const a = 1;'},
                ],
              },
              {
                'type': 'table',
                'attrs': {'blockId': 't1'},
                'content': [
                  {
                    'type': 'tableRow',
                    'attrs': {'blockId': 'tr1'},
                    'content': [
                      {
                        'type': 'tableCell',
                        'attrs': {'blockId': 'td1', 'colspan': 2},
                        'content': [
                          {
                            'type': 'paragraph',
                            'attrs': {'blockId': 'p2'},
                            'content': [
                              {'type': 'text', 'text': '宽格'},
                            ],
                          },
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        },
      };
      final s = DocumentSession(api, 'id', initial);
      final resetEditor = _copyEditor(
        (initial['content'] as Map)['editor'] as Map<String, dynamic>,
      );
      ((resetEditor['content'] as List)[0] as Map)['attrs']['start'] = 1;
      ((resetEditor['content'] as List)[1] as Map)['attrs']
        ..['alignment'] = 'left'
        ..['blockHeight'] = null
        ..['widthPercent'] = 100;
      ((((resetEditor['content'] as List)[2] as Map)['content'] as List)[0]
              as Map)['content'][0]['attrs']['colspan'] =
          1;
      ((((((resetEditor['content'] as List)[2] as Map)['content'] as List)[0]
                      as Map)['content'][0]['content']
                  as List)[0]
              as Map)['content'][0]['text'] =
          '窄格';

      s.change(editor: resetEditor);
      expect(s.dirty, isTrue);
      expect(s.status, SaveStatus.dirty);

      await s.save();
      expect(api.writes, hasLength(1));
      expect(s.status, SaveStatus.saved);
      s.dispose();
    },
  );

  test('syncEditorBaseline anchors Tiptap defaults as clean and reconciles uncertain writes', () async {
    final api = FakeApi();
    final serverEditor = {
      'type': 'doc',
      'content': [
        {
          'type': 'heading',
          'attrs': {'blockId': 'h1'},
          'content': [
            {'type': 'text', 'text': '标题'},
          ],
        },
        {
          'type': 'paragraph',
          'attrs': {'blockId': 'p1'},
          'content': [
            {
              'type': 'text',
              'text': '链接',
              'marks': [
                {
                  'type': 'link',
                  'attrs': {'href': 'https://dontskb.test'},
                },
              ],
            },
          ],
        },
        {
          'type': 'taskList',
          'attrs': {'blockId': 'tl1'},
          'content': [
            {
              'type': 'taskItem',
              'attrs': {'blockId': 'ti1'},
              'content': [
                {
                  'type': 'paragraph',
                  'attrs': {'blockId': 'tp1'},
                  'content': [
                    {'type': 'text', 'text': '待办'},
                  ],
                },
              ],
            },
          ],
        },
        {
          'type': 'callout',
          'attrs': {'blockId': 'co1'},
          'content': [
            {
              'type': 'paragraph',
              'attrs': {'blockId': 'cp1'},
              'content': [
                {'type': 'text', 'text': '说明'},
              ],
            },
          ],
        },
        {
          'type': 'columns',
          'attrs': {'blockId': 'cols1'},
          'content': [
            {
              'type': 'column',
              'attrs': {'blockId': 'c1'},
              'content': [
                {
                  'type': 'paragraph',
                  'attrs': {'blockId': 'p-l'},
                },
              ],
            },
            {
              'type': 'column',
              'attrs': {'blockId': 'c2'},
              'content': [
                {
                  'type': 'paragraph',
                  'attrs': {'blockId': 'p-r'},
                },
              ],
            },
          ],
        },
        {
          'type': 'diagram',
          'attrs': {'blockId': 'dg1'},
        },
        {
          'type': 'htmlEmbed',
          'attrs': {'blockId': 'hm1', 'assetId': 'a1'},
        },
      ],
    };
    final serverDoc = {
      'revision': 1,
      'title': '架构文档',
      'content': {'schemaVersion': 4, 'editor': serverEditor},
    };

    final tiptapExpanded = {
      'type': 'doc',
      'content': [
        {
          'type': 'heading',
          'attrs': {'blockId': 'h1', 'level': 1, 'textAlign': null},
          'content': [
            {'type': 'text', 'text': '标题'},
          ],
        },
        {
          'type': 'paragraph',
          'attrs': {'blockId': 'p1', 'textAlign': null},
          'content': [
            {
              'type': 'text',
              'text': '链接',
              'marks': [
                {
                  'type': 'link',
                  'attrs': {
                    'href': 'https://dontskb.test',
                    'target': '_blank',
                    'rel': 'noopener noreferrer nofollow',
                    'class': null,
                  },
                },
              ],
            },
          ],
        },
        {
          'type': 'taskList',
          'attrs': {'blockId': 'tl1'},
          'content': [
            {
              'type': 'taskItem',
              'attrs': {'blockId': 'ti1', 'checked': false},
              'content': [
                {
                  'type': 'paragraph',
                  'attrs': {'blockId': 'tp1', 'textAlign': null},
                  'content': [
                    {'type': 'text', 'text': '待办'},
                  ],
                },
              ],
            },
          ],
        },
        {
          'type': 'callout',
          'attrs': {'blockId': 'co1', 'kind': 'note'},
          'content': [
            {
              'type': 'paragraph',
              'attrs': {'blockId': 'cp1', 'textAlign': null},
              'content': [
                {'type': 'text', 'text': '说明'},
              ],
            },
          ],
        },
        {
          'type': 'columns',
          'attrs': {
            'blockId': 'cols1',
            'ratios': [50, 50],
          },
          'content': [
            {
              'type': 'column',
              'attrs': {'blockId': 'c1'},
              'content': [
                {
                  'type': 'paragraph',
                  'attrs': {'blockId': 'p-l', 'textAlign': null},
                },
              ],
            },
            {
              'type': 'column',
              'attrs': {'blockId': 'c2'},
              'content': [
                {
                  'type': 'paragraph',
                  'attrs': {'blockId': 'p-r', 'textAlign': null},
                },
              ],
            },
          ],
        },
        {
          'type': 'diagram',
          'attrs': {
            'blockId': 'dg1',
            'title': '图表',
            'sourceAssetId': null,
            'previewAssetId': null,
            'widthPercent': 100,
            'alignment': 'left',
            'blockHeight': null,
          },
        },
        {
          'type': 'htmlEmbed',
          'attrs': {
            'blockId': 'hm1',
            'assetId': 'a1',
            'mimeType': 'text/html',
            'height': 420,
            'externalResources': true,
            'widthPercent': 100,
            'alignment': 'left',
          },
        },
      ],
    };

    final s = DocumentSession(api, 'id', serverDoc);
    addTearDown(s.dispose);

    // Opening baseline anchors Tiptap-expanded defaults as clean without client whitelists.
    s.syncEditorBaseline(title: '架构文档', editor: tiptapExpanded);
    s.change(title: '架构文档', editor: tiptapExpanded);
    expect(s.dirty, isFalse);
    expect(s.status, SaveStatus.saved);
    await s.save();
    expect(api.writes, isEmpty);

    // Real edit triggers dirty, undo back to baseline returns cleanly to saved.
    final edited = _copyEditor(tiptapExpanded);
    ((((edited['content'] as List)[0] as Map)['content'] as List)[0]
            as Map)['text'] =
        '修改后标题';
    s.change(editor: edited);
    expect(s.dirty, isTrue);
    expect(s.status, SaveStatus.dirty);

    s.change(editor: tiptapExpanded);
    expect(s.dirty, isFalse);
    expect(s.status, SaveStatus.saved);

    // Uncertain write reconciles against the exact JSON returned by PUT without duplicate writes.
    s.change(editor: edited);
    api.write = (_) async => throw const ApiException(message: 'timeout');
    api.read = () async => {
      'revision': 2,
      'title': '架构文档',
      'content': {'schemaVersion': 4, 'editor': edited},
    };
    await s.save();
    expect(s.status, SaveStatus.saved);
    expect(s.revision, 2);
    expect(api.writes, hasLength(1));
  });

  group('local document draft persistence', () {
    test('the draft store receives the immutable editor snapshot', () async {
      final writes = <DocumentDraft>[];
      final store = InMemoryDocumentDraftStore(
        onWrite: (_, draft) => writes.add(draft),
      );
      final session = DocumentSession(
        FakeApi(),
        'doc-1',
        doc(1, '原文'),
        draftStore: store,
        accountId: 'acc-1',
      );
      addTearDown(session.dispose);

      final body = session.current.content;
      session.change(title: '新标题');
      await session.flushPendingDraft();
      expect(writes.single.snapshot, same(session.current));
      expect(writes.single.content, same(body));
      session.change(editor: {'type': 'doc', 'content': [{'type': 'paragraph'}]});
      await session.flushPendingDraft();
      expect(writes.first.content['editor']['content'], isEmpty);
      expect(writes.last.content['editor']['content'], hasLength(1));
    });

    test('composition starting during a draft write pauses the PUT', () async {
      final gate = Completer<void>();
      final started = Completer<void>();
      final store = InMemoryDocumentDraftStore(
        onWrite: (_, _) async {
          if (!started.isCompleted) started.complete();
          await gate.future;
        },
      );
      final api = FakeApi();
      api.write = (body) async => doc(2, body['title'] as String);
      final session = DocumentSession(
        api,
        'doc-1',
        doc(1, '原文'),
        draftStore: store,
        accountId: 'acc-1',
      );
      addTearDown(session.dispose);
      session.change(title: '候选');
      final save = session.save();
      await started.future;
      session.setComposing(true);
      gate.complete();
      await save;
      expect(api.writes, isEmpty);
      expect(session.dirty, isTrue);
      session.change(title: '最终文字');
      session.setComposing(false);
      await session.save();
      expect(api.writes.single['title'], '最终文字');
    });

    test('a failed draft write blocks PUT until retry persists the edit', () async {
      var fail = true;
      final store = InMemoryDocumentDraftStore(
        onWrite: (_, _) {
          if (fail) throw StateError('disk full');
        },
      );
      final api = FakeApi();
      api.write = (body) async => doc(2, body['title'] as String);
      final session = DocumentSession(
        api,
        'doc-1',
        doc(1, '原文'),
        draftStore: store,
        accountId: 'acc-1',
      );
      addTearDown(session.dispose);

      session.change(title: '保留这次编辑');
      await session.save();
      expect(api.writes, isEmpty);
      expect(session.current.title, '保留这次编辑');
      expect(session.status, SaveStatus.draftError);
      expect(session.dirty, isTrue);

      fail = false;
      await session.save();
      expect(api.writes.single['baseRevision'], 1);
      expect(api.writes.single['title'], '保留这次编辑');
      expect(session.status, SaveStatus.saved);
      expect(await store.read(session.draftKey!), isNull);
    });

    test(
      'overlapping sessions cannot overwrite an unseen draft or submit it',
      () async {
        final store = InMemoryDocumentDraftStore();
        final api = FakeApi()
          ..write = (body) async => doc(2, body['title'] as String);
        DocumentSession open() => DocumentSession(
          api,
          'doc-1',
          doc(1, '原文'),
          draftStore: store,
          accountId: 'account',
        );
        final first = open();
        final second = open();
        addTearDown(first.dispose);
        addTearDown(second.dispose);
        first.change(title: '第一窗口');
        await first.flushPendingDraft();
        second.change(title: '第二窗口');
        await second.flushPendingDraft();
        expect((await store.read(first.draftKey!))?.title, '第一窗口');
        second.change(title: '第二窗口的第二次编辑');
        await second.save();
        expect(second.status, SaveStatus.draftError);
        expect(second.draftChangedElsewhere, isTrue);
        expect(second.current.title, '第二窗口的第二次编辑');
        expect(api.writes, isEmpty);
        await second.discardLocalDraft();
        expect((await store.read(first.draftKey!))?.title, '第一窗口');
      },
    );

    test(
      'a late PUT cannot delete another draft with the same local revision',
      () async {
        final store = InMemoryDocumentDraftStore();
        final started = Completer<void>();
        final response = Completer<Object?>();
        final api = FakeApi()
          ..write = (_) {
            started.complete();
            return response.future;
          };
        final session = DocumentSession(
          api,
          'doc-1',
          doc(1, '原文'),
          draftStore: store,
          accountId: 'account',
        );
        addTearDown(session.dispose);
        session.change(title: '提交中');
        final saving = session.save();
        await started.future;
        final key = session.draftKey!;
        final sending = (await store.read(key))!;
        store.seedRawDraft(key, {...sending.toJson(), 'title': '另一个会话的新内容'});
        response.complete(doc(2, '提交中'));
        await saving;
        expect(session.status, SaveStatus.saved);
        expect((await store.read(key))?.title, '另一个会话的新内容');
        await session.discardLocalDraft();
        expect((await store.read(key))?.title, '另一个会话的新内容');
      },
    );

    test('persists local draft before PUT and clears only matching confirmed revision', () async {
      final events = <String>[];
      final store = InMemoryDocumentDraftStore(
        onWrite: (key, draft) {
          events.add('draft:${draft.title}:r${draft.draftRevision}');
        },
      );
      final api = FakeApi();
      api.write = (body) async {
        events.add('put:${body['title']}');
        return doc(2, body['title'] as String);
      };
      final s = DocumentSession(
        api,
        'doc-1',
        doc(1, '初始'),
        draftStore: store,
        accountId: 'acc-1',
      );
      addTearDown(s.dispose);

      s.change(title: '草稿一');
      await s.save();

      final firstPutIndex = events.indexOf('put:草稿一');
      final lastDraftIndexBeforePut = events.lastIndexWhere(
        (e) => e.startsWith('draft:草稿一:'),
      );
      expect(firstPutIndex, greaterThan(0));
      expect(lastDraftIndexBeforePut, lessThan(firstPutIndex));
      expect(s.status, SaveStatus.saved);
      expect(await store.read(s.draftKey!), isNull);
    });

    test('preserves future local draft when newer edit arrives during in-flight PUT', () async {
      final store = InMemoryDocumentDraftStore();
      final api = FakeApi();
      final firstPut = Completer<Object?>();
      final secondPut = Completer<Object?>();
      api.write = (body) =>
          api.writes.length == 1 ? firstPut.future : secondPut.future;

      final s = DocumentSession(
        api,
        'doc-1',
        doc(1, 'a'),
        draftStore: store,
        accountId: 'acc-1',
      );
      addTearDown(s.dispose);

      s.change(title: 'b');
      final saveFuture = s.save();
      await Future<void>.delayed(Duration.zero);
      expect(api.writes, hasLength(1));

      // Edit arrives while PUT(b) is still in flight.
      s.change(title: 'c');
      await s.flushPendingDraft();
      final futureDraft = await store.read(s.draftKey!);
      expect(futureDraft, isNotNull);
      expect(futureDraft!.title, 'c');

      // Server confirms PUT(b); future draft 'c' must remain intact on disk.
      firstPut.complete(doc(2, 'b'));
      await Future<void>.delayed(Duration.zero);
      await s.flushPendingDraft();
      final retained = await store.read(s.draftKey!);
      expect(retained, isNotNull);
      expect(retained!.title, 'c');

      // Once PUT(c) is also confirmed, the matching draft is cleaned up.
      secondPut.complete(doc(3, 'c'));
      await saveFuture;
      expect(s.status, SaveStatus.saved);
      expect(await store.read(s.draftKey!), isNull);
    });

    test(
      'reconcile preserves future draft and cleans matching confirmed draft',
      () async {
        final store = InMemoryDocumentDraftStore();
        final api = FakeApi();
        final readCompleter = Completer<Object?>();
        final secondPut = Completer<Object?>();
        api.write = (body) async {
          if (api.writes.length == 1) {
            throw const ApiException(message: 'lost response');
          }
          return secondPut.future;
        };
        api.read = () => readCompleter.future;

        final s = DocumentSession(
          api,
          'doc-1',
          doc(1, 'a'),
          draftStore: store,
          accountId: 'acc-1',
        );
        addTearDown(s.dispose);

        s.change(title: 'b');
        final saveFuture = s.save();
        await Future<void>.delayed(Duration.zero);

        // Edit arrives before reconcile completes.
        s.change(title: 'c');
        await s.flushPendingDraft();
        readCompleter.complete(doc(2, 'b'));
        await Future<void>.delayed(Duration.zero);
        await s.flushPendingDraft();

        // Reconcile confirmed 'b', but future draft 'c' must stay persisted.
        expect((await store.read(s.draftKey!))?.title, 'c');

        secondPut.complete(doc(3, 'c'));
        await saveFuture;
        expect(await store.read(s.draftKey!), isNull);
      },
    );

    test('reopening after crash offers recovery or explicit discard, isolated by origin/account', () async {
      final store = InMemoryDocumentDraftStore();
      final apiA = FakeApi();
      apiA.write = (_) async => throw const ApiException(message: 'offline');
      apiA.read = () async => throw const ApiException(message: 'offline');

      final first = DocumentSession(
        apiA,
        'doc-1',
        doc(1, '服务器标题'),
        draftStore: store,
        accountId: 'acc-1',
      );
      first.change(title: '未确认草稿标题');
      await first.flushPendingDraft();
      first.dispose();

      // Different account on same origin cannot see acc-1's draft.
      final otherAccountDraft = await store.read((
        origin: apiA.origin,
        accountId: 'acc-2',
        documentId: 'doc-1',
      ));
      expect(otherAccountDraft, isNull);

      // Different origin with same accountId cannot see example.test's draft.
      final otherOriginDraft = await store.read((
        origin: 'https://other.test',
        accountId: 'acc-1',
        documentId: 'doc-1',
      ));
      expect(otherOriginDraft, isNull);

      // Reopen same document after crash under same (origin, accountId).
      final pending = await store.read((
        origin: apiA.origin,
        accountId: 'acc-1',
        documentId: 'doc-1',
      ));
      expect(pending, isNotNull);

      final reopened = DocumentSession(
        apiA,
        'doc-1',
        doc(1, '服务器标题'),
        draftStore: store,
        accountId: 'acc-1',
        pendingLocalDraft: pending,
      );
      addTearDown(reopened.dispose);

      expect(reopened.hasPendingLocalDraft, isTrue);
      expect(reopened.current.title, '服务器标题');

      // A late editor callback or a save shortcut cannot decide recovery.
      final attempts = apiA.writes.length;
      reopened.requestDocumentSnapshot = () async => const EditorSnapshot(
        title: '未确认恢复时的快照',
        content: {'type': 'doc', 'content': []},
      );
      reopened.change(title: '延迟到达的输入');
      await reopened.save();
      await reopened.flushPendingDraft();
      expect(reopened.hasPendingLocalDraft, isTrue);
      expect(reopened.current.title, '服务器标题');
      expect(apiA.writes, hasLength(attempts));
      expect((await store.read(reopened.draftKey!))?.title, '未确认草稿标题');
      reopened.requestDocumentSnapshot = null;

      final initialReloadVersion = reopened.editorReloadVersion;
      reopened.restorePendingLocalDraft();
      expect(reopened.hasPendingLocalDraft, isFalse);
      expect(reopened.current.title, '未确认草稿标题');
      expect(reopened.status, SaveStatus.dirty);
      expect(reopened.dirty, isTrue);
      expect(reopened.editorReloadVersion, initialReloadVersion + 1);
      // Local draft stays stored until server confirms it.
      expect(await store.read(reopened.draftKey!), isNotNull);

      apiA.write = (body) async => doc(2, body['title'] as String);
      await reopened.save();
      expect(reopened.status, SaveStatus.saved);
      expect(await store.read(reopened.draftKey!), isNull);

      // Explicit discard removes the persisted draft cleanly.
      final second = DocumentSession(
        apiA,
        'doc-2',
        doc(1, '原文'),
        draftStore: store,
        accountId: 'acc-1',
      );
      second.change(title: '临时草稿');
      await second.flushPendingDraft();
      second.dispose();

      final pendingSecond = await store.read((
        origin: apiA.origin,
        accountId: 'acc-1',
        documentId: 'doc-2',
      ));
      final reopenedSecond = DocumentSession(
        apiA,
        'doc-2',
        doc(1, '原文'),
        draftStore: store,
        accountId: 'acc-1',
        pendingLocalDraft: pendingSecond,
      );
      addTearDown(reopenedSecond.dispose);
      await reopenedSecond.discardPendingLocalDraft();
      expect(reopenedSecond.hasPendingLocalDraft, isFalse);
      expect(reopenedSecond.current.title, '原文');
      expect(await store.read(reopenedSecond.draftKey!), isNull);
      reopenedSecond.change(title: '主动放弃后可以编辑');
      await reopenedSecond.flushPendingDraft();
      expect((await store.read(reopenedSecond.draftKey!))?.title, '主动放弃后可以编辑');
    });

    test('restoring a stale-baseRevision draft enters conflict state instead of silently overwriting newer server revision', () async {
      final store = InMemoryDocumentDraftStore();
      final api = FakeApi();
      api.write = (body) async => doc(7, body['title'] as String);
      api.create = () async => {'id': 'copy-from-draft'};

      final staleDraft = DocumentDraft(
        baseRevision: 5,
        title: '基于 rev5 的本地草稿',
        content: {
          'schemaVersion': 4,
          'editor': {
            'type': 'doc',
            'content': [
              {
                'type': 'paragraph',
                'attrs': {'blockId': 'p1'},
                'content': [
                  {'type': 'text', 'text': '旧基线本地内容'},
                ],
              },
            ],
          },
        },
        updatedAt: DateTime.utc(2026, 12, 9, 10, 0),
        draftRevision: 4,
      );
      const key = (
        origin: 'https://example.test',
        accountId: 'acc-1',
        documentId: 'doc-stale',
      );
      await store.write(key, staleDraft);

      final session = DocumentSession(
        api,
        'doc-stale',
        doc(6, '服务器 rev6 标题'),
        draftStore: store,
        accountId: 'acc-1',
        pendingLocalDraft: staleDraft,
      );
      addTearDown(session.dispose);

      session.restorePendingLocalDraft();

      expect(session.status, SaveStatus.conflict);
      expect(session.revision, 5);
      expect(session.current.title, '基于 rev5 的本地草稿');
      expect(session.serverVersion?.title, '服务器 rev6 标题');

      // Attempting to save must NOT send PUT with baseRevision 6 or silently overwrite server rev6.
      await session.save();
      expect(api.writes, isEmpty);
      expect(session.status, SaveStatus.conflict);

      // User can resolve via conflict copy flow cleanly.
      final copy = await session.createConflictCopy();
      expect(copy.id, 'copy-from-draft');
      expect(copy.includesCurrent, isTrue);
      expect(api.writes, isEmpty);
    });

    test('preserves future-version draft on disk when old client edits, saves, or discards', () async {
      final store = InMemoryDocumentDraftStore();
      const key = (
        origin: 'https://example.test',
        accountId: 'acc-1',
        documentId: 'doc-future',
      );
      final futureRaw = <String, dynamic>{
        'version': 2,
        'baseRevision': 1,
        'title': '新版客户端草稿',
        'content': {
          'schemaVersion': 5,
          'editor': {'type': 'doc', 'content': <Object>[]},
        },
        'updatedAt': '2026-12-09T12:00:00Z',
        'draftRevision': 3,
      };
      store.seedRawDraft(key, futureRaw);

      final api = FakeApi();
      api.write = (body) async => doc(2, body['title'] as String);
      final session = DocumentSession(
        api,
        'doc-future',
        doc(1, '服务器原文'),
        draftStore: store,
        accountId: 'acc-1',
        futureLocalDraftPreserved: true,
      );
      addTearDown(session.dispose);

      expect(session.hasFutureLocalDraft, isTrue);
      session.change(title: '旧版编辑');
      await session.flushPendingDraft();
      await session.save();
      expect(api.writes, isEmpty);
      expect(session.status, SaveStatus.draftError);
      await session.discardLocalDraft();

      expect(store.rawEntries[key], futureRaw);
    });
  });
}

Map<String, dynamic> _copyEditor(Map<String, dynamic> value) =>
    Map<String, dynamic>.from(
      Map<String, dynamic>.from(value).map(
        (k, v) => MapEntry(
          k,
          v is List
              ? v
                    .map(
                      (e) => e is Map
                          ? _copyEditor(Map<String, dynamic>.from(e))
                          : e,
                    )
                    .toList()
              : v is Map
              ? _copyEditor(Map<String, dynamic>.from(v))
              : v,
        ),
      ),
    );
