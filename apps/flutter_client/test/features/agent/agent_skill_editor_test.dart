import 'dart:async';
import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:dontskb_client/data/api_client.dart';
import 'package:dontskb_client/features/agent/agent_skill_document.dart';
import 'package:dontskb_client/features/agent/agent_skill_editor.dart';
import 'package:dontskb_client/ui/core/ui_core.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

class _FakeSkillEditorApi extends ApiClient {
  _FakeSkillEditorApi({
    required this.detail,
    this.fileResponses = const <String, String>{},
  }) : super(origin: Uri.parse('https://kb.invalid'));

  final Map<String, dynamic> detail;
  final Map<String, String> fileResponses;
  final fileRequests = <({String path, CancelToken? cancelToken})>[];
  final fileCompleters = <String, Completer<Map<String, dynamic>>>{};
  final failOncePaths = <String, Object>{};
  Map<String, dynamic>? lastPutBody;
  int detailFetchCount = 0;

  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    if (path == '/api/v1/agent/skills/${detail['id']}') {
      detailFetchCount++;
      return Map<String, dynamic>.from(detail);
    }
    if (path == '/api/v1/agent/skills/${detail['id']}/files') {
      final filePath = query?['path'] as String;
      fileRequests.add((path: filePath, cancelToken: cancelToken));
      final fail = failOncePaths.remove(filePath);
      if (fail != null) throw fail;
      final pending = fileCompleters.remove(filePath);
      if (pending != null) return pending.future;
      final content = fileResponses[filePath]!;
      return <String, dynamic>{
        'path': filePath,
        'content': content,
        'size': utf8.encode(content).length,
        'sha256': 'a' * 64,
      };
    }
    throw StateError('Unexpected GET $path');
  }

  @override
  Future<Object?> put(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    expect(path, '/api/v1/agent/skills/${detail['id']}');
    lastPutBody = Map<String, dynamic>.from(data as Map);
    return <String, dynamic>{
      ...detail,
      'skillMd': lastPutBody!['skillMd'],
      'revision': (detail['revision'] as int) + 1,
    };
  }
}

Map<String, dynamic> _sampleDetail({
  String id = 'skill-1',
  int revision = 5,
  String skillMd = '---\nname: review-notes\ndescription: 初始简介\n---\n初始正文',
  List<Map<String, dynamic>>? files,
}) {
  final manifest =
      files ??
      <Map<String, dynamic>>[
        <String, dynamic>{
          'path': 'references/a.md',
          'size': 2048,
          'sha256': 'a' * 64,
        },
        <String, dynamic>{
          'path': 'references/b.md',
          'size': 4096,
          'sha256': 'b' * 64,
        },
      ];
  return <String, dynamic>{
    'id': id,
    'name': 'review-notes',
    'description': '初始简介',
    'builtin': false,
    'enabled': true,
    'sourceKind': 'upload_zip',
    'sourceRef': null,
    'fileCount': manifest.length,
    'skillMd': skillMd,
    'files': manifest,
    'revision': revision,
    'createdAt': '2026-12-06T00:00:00Z',
    'updatedAt': '2026-12-06T00:00:00Z',
  };
}

Finder _textField(String label) => find.byWidgetPredicate(
  (widget) => widget is TextField && widget.decoration?.labelText == label,
);

Future<void> _openEditor(
  WidgetTester tester,
  ApiClient api, {
  Map<String, dynamic>? skill,
}) async {
  tester.view.devicePixelRatio = 1;
  tester.view.physicalSize = const Size(1100, 900);
  addTearDown(tester.view.resetDevicePixelRatio);
  addTearDown(tester.view.resetPhysicalSize);
  await tester.pumpWidget(
    MaterialApp(
      home: Scaffold(
        body: Builder(
          builder: (context) => TextButton(
            onPressed: () => showDialog<bool>(
              context: context,
              builder: (_) => AgentSkillEditor(api: api, skill: skill),
            ),
            child: const Text('打开编辑器'),
          ),
        ),
      ),
    ),
  );
  await tester.tap(find.text('打开编辑器'));
  await tester.pumpAndSettle();
}

Future<void> _selectCompanionFile(
  WidgetTester tester,
  String targetPath,
) async {
  await tester.tap(find.byType(KbSelect<String>));
  await tester.pumpAndSettle();
  await tester.tap(find.text(targetPath).last);
  await tester.pump();
}

void main() {
  setUp(() => KbMotion.disableContinuousAnimations = true);
  tearDown(() => KbMotion.disableContinuousAnimations = false);

  testWidgets(
    'loads lightweight manifest, updates live byte budget, and hits zero-R2 fast path on SKILL.md-only save',
    (tester) async {
      final detail = _sampleDetail();
      final api = _FakeSkillEditorApi(
        detail: detail,
        fileResponses: const {
          'references/a.md': 'Alpha',
          'references/b.md': 'Beta',
        },
      );
      await _openEditor(tester, api, skill: const {'id': 'skill-1'});

      expect(api.detailFetchCount, 1);
      expect(api.fileRequests, isEmpty);

      final initialMd = composeSkillMd(
        parseSkillFields(detail['skillMd'] as String)!,
      );
      final initialBudget = utf8.encode(initialMd).length + 2048 + 4096;
      expect(
        find.text('总大小 ${formatSkillBytes(initialBudget)} / 10 MiB · 2 个附带文件'),
        findsOneWidget,
      );

      await tester.enterText(_textField('技能简介'), '更新后的技能简介');
      await tester.pumpAndSettle();
      final updatedMd = composeSkillMd((
        name: 'review-notes',
        description: '更新后的技能简介',
        body: '初始正文',
        extra: '',
      ));
      final updatedBudget = utf8.encode(updatedMd).length + 2048 + 4096;
      expect(
        find.text('总大小 ${formatSkillBytes(updatedBudget)} / 10 MiB · 2 个附带文件'),
        findsOneWidget,
      );

      await tester.tap(find.text('保存技能'));
      await tester.pumpAndSettle();

      expect(api.fileRequests, isEmpty);
      expect(api.lastPutBody, isNotNull);
      expect(api.lastPutBody!['baseRevision'], 5);
      expect(api.lastPutBody!['skillMd'], contains('更新后的技能简介'));
      expect(api.lastPutBody!.containsKey('files'), isFalse);
      expect(api.lastPutBody!.containsKey('fileUpserts'), isFalse);
      expect(api.lastPutBody!.containsKey('fileDeletes'), isFalse);
    },
  );

  testWidgets(
    'lazily fetches files with loading state, per-dialog cache, stale-switch guard, and retry on error',
    (tester) async {
      final completerA = Completer<Map<String, dynamic>>();
      final completerB = Completer<Map<String, dynamic>>();
      final api =
          _FakeSkillEditorApi(
              detail: _sampleDetail(
                files: <Map<String, dynamic>>[
                  <String, dynamic>{
                    'path': 'references/a.md',
                    'size': 5,
                    'sha256': 'a' * 64,
                  },
                  <String, dynamic>{
                    'path': 'references/b.md',
                    'size': 4,
                    'sha256': 'b' * 64,
                  },
                  <String, dynamic>{
                    'path': 'references/c.md',
                    'size': 6,
                    'sha256': 'c' * 64,
                  },
                ],
              ),
              fileResponses: const {
                'references/a.md': 'Alpha',
                'references/b.md': 'Beta',
                'references/c.md': 'Gamma!',
              },
            )
            ..fileCompleters['references/a.md'] = completerA
            ..fileCompleters['references/b.md'] = completerB
            ..failOncePaths['references/c.md'] = const ApiException(
              statusCode: 524,
              code: upstreamTimeoutCode,
              message: upstreamTimeoutMessage,
            );

      await _openEditor(tester, api, skill: const {'id': 'skill-1'});
      expect(api.fileRequests, isEmpty);

      // Opening companion files tab starts lazy load of references/a.md.
      await tester.tap(find.text('附带文件'));
      await tester.pump();
      expect(find.text('正在读取附带文件…'), findsOneWidget);
      expect(api.fileRequests.map((r) => r.path), ['references/a.md']);
      final firstToken = api.fileRequests.first.cancelToken!;
      expect(firstToken.isCancelled, isFalse);

      // Rapidly switch to references/b.md before a.md completes.
      await _selectCompanionFile(tester, 'references/b.md');
      expect(firstToken.isCancelled, isTrue);
      expect(api.fileRequests.map((r) => r.path), [
        'references/a.md',
        'references/b.md',
      ]);

      // Complete b.md first, then complete stale a.md late: b.md must win.
      completerB.complete(<String, dynamic>{
        'path': 'references/b.md',
        'content': 'Beta',
        'size': 4,
        'sha256': 'b' * 64,
      });
      await tester.pumpAndSettle();
      expect(find.text('Beta'), findsOneWidget);

      completerA.complete(<String, dynamic>{
        'path': 'references/a.md',
        'content': 'Stale Alpha',
        'size': 11,
        'sha256': 'a' * 64,
      });
      await tester.pumpAndSettle();
      expect(find.text('Beta'), findsOneWidget);
      expect(find.text('Stale Alpha'), findsNothing);

      // Rapidly switch a.md -> b.md when stale a.md fails late: must not overwrite b.md.
      final failingA = Completer<Map<String, dynamic>>();
      api.fileCompleters['references/a.md'] = failingA;
      await _selectCompanionFile(tester, 'references/a.md');
      await _selectCompanionFile(tester, 'references/b.md');
      await tester.pumpAndSettle();
      failingA.completeError(
        const ApiException(statusCode: 500, message: '旧请求迟到失败'),
      );
      await tester.pumpAndSettle();
      expect(find.text('Beta'), findsOneWidget);
      expect(find.text('旧请求迟到失败'), findsNothing);

      // Switch to c.md which fails once with 524 upstream_timeout, then retry.
      await _selectCompanionFile(tester, 'references/c.md');
      await tester.pumpAndSettle();
      expect(find.text(upstreamTimeoutMessage), findsOneWidget);
      expect(find.text('重试读取'), findsOneWidget);

      await tester.tap(find.text('重试读取'));
      await tester.pumpAndSettle();
      expect(find.text('Gamma!'), findsOneWidget);

      // Switching back to cached b.md does NOT re-fetch b.md.
      final requestCountBefore = api.fileRequests.length;
      await _selectCompanionFile(tester, 'references/b.md');
      await tester.pumpAndSettle();
      expect(find.text('Beta'), findsOneWidget);
      expect(api.fileRequests.length, requestCountBefore);
    },
  );

  testWidgets(
    'sends disjoint incremental fileUpserts and fileDeletes across edit, add, delete, and delete-then-readd',
    (tester) async {
      final api = _FakeSkillEditorApi(
        detail: _sampleDetail(
          files: <Map<String, dynamic>>[
            <String, dynamic>{
              'path': 'references/a.md',
              'size': 5,
              'sha256': 'a' * 64,
            },
            <String, dynamic>{
              'path': 'references/b.md',
              'size': 4,
              'sha256': 'b' * 64,
            },
            <String, dynamic>{
              'path': 'references/c.md',
              'size': 5,
              'sha256': 'c' * 64,
            },
          ],
        ),
        fileResponses: const {
          'references/a.md': 'Alpha',
          'references/b.md': 'Beta',
          'references/c.md': 'Gamma',
        },
      );
      await _openEditor(tester, api, skill: const {'id': 'skill-1'});
      await tester.tap(find.text('附带文件'));
      await tester.pumpAndSettle();

      // 1. Edit existing references/a.md.
      expect(find.text('Alpha'), findsOneWidget);
      await tester.enterText(_textField('文件内容'), 'Alpha-v2');
      await tester.pumpAndSettle();

      // 2. Delete existing references/b.md.
      await _selectCompanionFile(tester, 'references/b.md');
      await tester.pumpAndSettle();
      await tester.tap(find.text('移除附带文件'));
      await tester.pumpAndSettle();

      // 3. Delete existing references/c.md, then re-add references/c.md.
      await _selectCompanionFile(tester, 'references/c.md');
      await tester.pumpAndSettle();
      await tester.tap(find.text('移除附带文件'));
      await tester.pumpAndSettle();
      await tester.enterText(_textField('文件路径'), 'references/c.md');
      await tester.tap(find.text('添加文件'));
      await tester.pumpAndSettle();
      await tester.enterText(_textField('文件内容'), 'Gamma-readded');
      await tester.pumpAndSettle();

      // 4. Add brand-new notes/new.md.
      await tester.enterText(_textField('文件路径'), 'notes/new.md');
      await tester.tap(find.text('添加文件'));
      await tester.pumpAndSettle();
      await tester.enterText(_textField('文件内容'), '新附带内容');
      await tester.pumpAndSettle();

      // 5. Add-then-delete brand-new notes/temp.md (must NOT appear in fileDeletes).
      await tester.enterText(_textField('文件路径'), 'notes/temp.md');
      await tester.tap(find.text('添加文件'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('移除附带文件'));
      await tester.pumpAndSettle();

      await tester.tap(find.text('保存技能'));
      await tester.pumpAndSettle();

      final body = api.lastPutBody!;
      expect(body['baseRevision'], 5);
      expect(body.containsKey('files'), isFalse);
      final upserts = (body['fileUpserts'] as List)
          .map((item) => Map<String, dynamic>.from(item as Map))
          .toList();
      final deletes = List<String>.from(body['fileDeletes'] as List);
      expect(
        upserts,
        unorderedEquals(<Map<String, dynamic>>[
          {'path': 'references/a.md', 'content': 'Alpha-v2'},
          {'path': 'references/c.md', 'content': 'Gamma-readded'},
          {'path': 'notes/new.md', 'content': '新附带内容'},
        ]),
      );
      expect(deletes, ['references/b.md']);
      expect(
        upserts.map((u) => u['path']).toSet().intersection(deletes.toSet()),
        isEmpty,
      );
    },
  );

  testWidgets(
    'blocks save when manifest sizes plus edits exceed 10 MiB total budget',
    (tester) async {
      final api = _FakeSkillEditorApi(
        detail: _sampleDetail(
          files: <Map<String, dynamic>>[
            <String, dynamic>{
              'path': 'references/big.md',
              'size': maxSkillTotalBytes - 10,
              'sha256': 'a' * 64,
            },
          ],
        ),
        fileResponses: const {'references/big.md': 'x'},
      );
      await _openEditor(tester, api, skill: const {'id': 'skill-1'});

      await tester.tap(find.text('保存技能'));
      await tester.pumpAndSettle();

      expect(find.text('技能总大小超过 10 MiB。'), findsOneWidget);
      expect(api.lastPutBody, isNull);
    },
  );

  testWidgets(
    'surfaces friendly Chinese timeout message on 524 HTML save and 504 load via real ApiClient',
    (tester) async {
      var failLoad = true;
      final dio = Dio();
      dio.interceptors.add(
        InterceptorsWrapper(
          onRequest: (options, handler) {
            if (options.method == 'GET' && failLoad) {
              failLoad = false;
              handler.resolve(
                Response<Object?>(
                  requestOptions: options,
                  statusCode: 504,
                  data: <String, Object?>{
                    'code': upstreamTimeoutCode,
                    'desc': upstreamTimeoutMessage,
                    'data': null,
                  },
                ),
              );
              return;
            }
            if (options.method == 'GET') {
              handler.resolve(
                Response<Object?>(
                  requestOptions: options,
                  statusCode: 200,
                  data: <String, Object?>{
                    'code': 'success',
                    'data': _sampleDetail(files: const []),
                  },
                ),
              );
              return;
            }
            // PUT save hits Cloudflare 524 non-JSON HTML timeout.
            handler.resolve(
              Response<Object?>(
                requestOptions: options,
                statusCode: 524,
                headers: Headers.fromMap({
                  'content-type': ['text/html'],
                }),
                data: '<!DOCTYPE html><html><body>524 timeout</body></html>',
              ),
            );
          },
        ),
      );
      final api = ApiClient(origin: Uri.parse('https://kb.invalid'), dio: dio);
      await _openEditor(tester, api, skill: const {'id': 'skill-1'});

      expect(find.text(upstreamTimeoutMessage), findsOneWidget);
      await tester.tap(find.text('重新载入'));
      await tester.pumpAndSettle();
      expect(find.text('初始正文'), findsOneWidget);

      await tester.tap(find.text('保存技能'));
      await tester.pumpAndSettle();
      expect(find.text(upstreamTimeoutMessage), findsOneWidget);
    },
  );

  testWidgets(
    'read-only builtin skill lazily loads companion files without edit controls',
    (tester) async {
      final detail = _sampleDetail(
        id: 'builtin-1',
        files: <Map<String, dynamic>>[
          <String, dynamic>{
            'path': 'references/guide.md',
            'size': 12,
            'sha256': 'd' * 64,
          },
        ],
      )..['builtin'] = true;
      final api = _FakeSkillEditorApi(
        detail: detail,
        fileResponses: const {'references/guide.md': '内置参考说明'},
      );
      await _openEditor(
        tester,
        api,
        skill: const {'id': 'builtin-1', 'builtin': true},
      );

      expect(find.text('只读'), findsOneWidget);
      expect(find.text('保存技能'), findsNothing);
      expect(api.fileRequests, isEmpty);

      await tester.tap(find.text('附带文件'));
      await tester.pumpAndSettle();
      expect(api.fileRequests.map((r) => r.path), ['references/guide.md']);
      expect(find.text('内置参考说明'), findsOneWidget);
      expect(find.text('添加文件'), findsNothing);
      expect(find.text('移除附带文件'), findsNothing);
    },
  );
}
