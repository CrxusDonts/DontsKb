import 'dart:async';

import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:dontskb_client/data/api_client.dart';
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
    s.requestSnapshot = () async => null;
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
    s.requestSnapshot = () async => {
      'type': 'doc',
      'content': [
        {
          'type': 'paragraph',
          'attrs': {'blockId': 'one'},
        },
      ],
    };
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

  test('tiptap schema defaults and empty mark attrs compare equal without triggering save', () async {
    final api = FakeApi();
    final serverDoc = <String, dynamic>{
      'revision': 4,
      'title': '架构文档',
      'content': {
        'schemaVersion': 4,
        'editor': {
          'type': 'doc',
          'content': [
            {
              'type': 'heading',
              'attrs': {'blockId': 'h1', 'level': 1},
              'content': [
                {'type': 'text', 'text': '标题'},
              ],
            },
            {
              'type': 'paragraph',
              'attrs': {'blockId': 'p1'},
              'content': [
                {'type': 'text', 'text': '正文 '},
                {
                  'type': 'text',
                  'text': 'code',
                  'marks': [
                    {'type': 'code', 'attrs': <String, Object?>{}},
                  ],
                },
              ],
            },
            {
              'type': 'orderedList',
              'attrs': {'blockId': 'ol1'},
              'content': [
                {
                  'type': 'listItem',
                  'attrs': {'blockId': 'li1'},
                  'content': [
                    {
                      'type': 'paragraph',
                      'attrs': {'blockId': 'p2'},
                      'content': [
                        {'type': 'text', 'text': '条目'},
                      ],
                    },
                  ],
                },
              ],
            },
            {
              'type': 'codeBlock',
              'attrs': {'blockId': 'cb1', 'language': 'ts'},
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
                      'attrs': {'blockId': 'td1'},
                      'content': [
                        {
                          'type': 'paragraph',
                          'attrs': {'blockId': 'p3'},
                          'content': [
                            {'type': 'text', 'text': '值'},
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

    final tiptapSnapshotEditor = <String, dynamic>{
      'type': 'doc',
      'content': [
        {
          'type': 'heading',
          'attrs': {'blockId': 'h1', 'textAlign': null, 'level': 1},
          'content': [
            {'type': 'text', 'text': '标题'},
          ],
        },
        {
          'type': 'paragraph',
          'attrs': {'blockId': 'p1', 'textAlign': null},
          'content': [
            {'type': 'text', 'text': '正文 '},
            {
              'type': 'text',
              'text': 'code',
              'marks': [
                {'type': 'code'},
              ],
            },
          ],
        },
        {
          'type': 'orderedList',
          'attrs': {'blockId': 'ol1', 'start': 1},
          'content': [
            {
              'type': 'listItem',
              'attrs': {'blockId': 'li1'},
              'content': [
                {
                  'type': 'paragraph',
                  'attrs': {'blockId': 'p2', 'textAlign': null},
                  'content': [
                    {'type': 'text', 'text': '条目'},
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
            'widthPercent': 100,
            'alignment': 'left',
            'blockHeight': null,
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
                  'attrs': {
                    'blockId': 'td1',
                    'colspan': 1,
                    'rowspan': 1,
                    'colwidth': null,
                    'align': null,
                  },
                  'content': [
                    {
                      'type': 'paragraph',
                      'attrs': {'blockId': 'p3', 'textAlign': null},
                      'content': [
                        {'type': 'text', 'text': '值'},
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    };

    final s = DocumentSession(api, 'id', serverDoc);
    s.requestDocumentSnapshot = () async =>
        EditorSnapshot(title: '架构文档', content: tiptapSnapshotEditor);
    var notifications = 0;
    s.addListener(() => notifications++);

    s.change(editor: tiptapSnapshotEditor);
    expect(s.dirty, isFalse);
    expect(s.status, SaveStatus.saved);
    expect(notifications, 0);

    await s.save();
    expect(api.writes, isEmpty);
    expect(s.dirty, isFalse);
    expect(s.status, SaveStatus.saved);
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
