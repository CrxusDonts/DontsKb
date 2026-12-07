import 'dart:async';
import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:dontskb_client/app/workspace_theme.dart';
import 'package:dontskb_client/data/api_client.dart';
import 'package:dontskb_client/features/agent/agent_controller.dart';
import 'package:dontskb_client/features/agent/agent_memory_update_pill.dart';
import 'package:dontskb_client/features/agent/agent_protocol.dart';
import 'package:dontskb_client/features/agent/agent_thread_view.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

class _LiveMemoryAndTitleApi extends ApiClient {
  _LiveMemoryAndTitleApi({
    required this.initialSnapshot,
    required this.conversations,
  }) : super(origin: Uri.parse('http://localhost'));

  final Map<String, dynamic> initialSnapshot;
  final List<Map<String, dynamic>> conversations;
  final StreamController<List<int>> sse =
      StreamController<List<int>>.broadcast();
  final List<({String path, Map<String, dynamic> data})> deleteCalls = [];
  ApiException? nextDeleteError;

  void emitEvent({
    required int sequence,
    required String kind,
    String? taskId,
    required Map<String, dynamic> payload,
  }) {
    final convId = initialSnapshot['conversation']['id'] as String;
    final frame =
        'event: $kind\n'
        'data: ${jsonEncode({'schemaVersion': 2, 'eventId': 'e-$sequence', 'conversationId': convId, 'taskId': taskId, 'sequence': sequence, 'kind': kind, 'payload': payload})}\n\n';
    sse.add(utf8.encode(frame));
  }

  @override
  Future<dynamic> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    if (path == '/api/v1/agent/conversations') {
      return conversations;
    }
    if (path.endsWith('/snapshot')) {
      return initialSnapshot;
    }
    if (path.endsWith('/schedules')) {
      return const <Map<String, dynamic>>[];
    }
    if (path.endsWith('/model') || path.endsWith('/models/catalog')) {
      return <String, dynamic>{'items': const <Map<String, dynamic>>[]};
    }
    return <String, dynamic>{};
  }

  @override
  Future<dynamic> delete(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    deleteCalls.add((
      path: path,
      data: data is Map ? Map<String, dynamic>.from(data) : <String, dynamic>{},
    ));
    if (nextDeleteError case final error?) {
      nextDeleteError = null;
      throw error;
    }
    return <String, dynamic>{'ok': true};
  }

  @override
  Stream<List<int>> stream(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) => sse.stream;
}

Widget _wrapTestApp(Widget child) => buildWorkspaceShadApp(
  themeMode: ThemeMode.light,
  appBuilder: (_) => MaterialApp(
    theme: workspaceTheme(Brightness.light),
    home: Scaffold(body: child),
  ),
);

void main() {
  group('Protocol parsing & snapshot reducer', () {
    test('AgentEvent.fromJson parses title_changed and memory_updated with null and non-null taskId', () {
      final titleEvent = AgentEvent.fromJson({
        'schemaVersion': 2,
        'eventId': 'e1',
        'conversationId': 'conv-1',
        'taskId': null,
        'sequence': 2,
        'kind': 'title_changed',
        'payload': {'title': '重构周报写作流程'},
      }, 'conv-1');
      expect(titleEvent.isKnown, isTrue);
      expect(titleEvent.taskId, isNull);
      expect(titleEvent.title, '重构周报写作流程');

      final memoryNullTask = AgentEvent.fromJson({
        'schemaVersion': 2,
        'eventId': 'e2',
        'conversationId': 'conv-1',
        'taskId': null,
        'sequence': 3,
        'kind': 'memory_updated',
        'payload': {
          'memoryUpdate': {
            'taskId': null,
            'source': 'background',
            'occurredAt': '2026-12-07T10:00:00Z',
            'items': [
              {
                'id': 'mem-1',
                'topic': '周报格式',
                'content': '写周报先列风险与阻塞',
                'revision': 1,
                'action': 'saved',
              },
            ],
          },
        },
      }, 'conv-1');
      expect(memoryNullTask.isKnown, isTrue);
      expect(memoryNullTask.taskId, isNull);
      expect(memoryNullTask.memoryUpdate, isNotNull);
      expect(memoryNullTask.memoryUpdate!.source, 'background');
      expect(memoryNullTask.memoryUpdate!.items.single.revoked, isFalse);

      final memoryWithTask = AgentEvent.fromJson({
        'schemaVersion': 2,
        'eventId': 'e3',
        'conversationId': 'conv-1',
        'taskId': 'task-9',
        'sequence': 4,
        'kind': 'memory_updated',
        'payload': {
          'memoryUpdate': {
            'source': 'tool',
            'occurredAt': '2026-12-07T10:01:00Z',
            'items': [
              {
                'id': 'mem-2',
                'topic': '代码风格',
                'content': '单文件保持 600 行以内',
                'revision': 2,
                'action': 'updated',
                'revoked': false,
              },
            ],
          },
        },
      }, 'conv-1');
      expect(memoryWithTask.taskId, 'task-9');
      expect(memoryWithTask.memoryUpdate!.taskId, 'task-9');
      expect(memoryWithTask.memoryUpdate!.items.single.revision, 2);
    });

    test('AgentSnapshot.fromJson parses memoryUpdates and defaults revoked to false', () {
      final snap = AgentSnapshot.fromJson({
        'conversation': {'id': 'conv-1', 'title': '初始标题'},
        'messages': const [],
        'tasks': const [],
        'references': const [],
        'sequence': 5,
        'memoryUpdates': [
          {
            'taskId': 'task-1',
            'source': 'tool',
            'occurredAt': '2026-12-07T10:00:00Z',
            'items': [
              {
                'id': 'mem-1',
                'topic': '语言偏好',
                'content': '回复默认使用简体中文',
                'revision': 1,
                'action': 'saved',
              },
              {
                'id': 'mem-2',
                'topic': '旧偏好',
                'content': '已过期条目',
                'revision': 3,
                'action': 'updated',
                'revoked': true,
              },
            ],
          },
        ],
      });

      expect(snap.memoryUpdates, hasLength(1));
      expect(snap.memoryUpdates.single.taskId, 'task-1');
      expect(snap.memoryUpdates.single.items, hasLength(2));
      expect(snap.memoryUpdates.single.items[0].revoked, isFalse);
      expect(snap.memoryUpdates.single.items[1].revoked, isTrue);
    });

    test('applyAgentEvent updates title on title_changed and appends/deduplicates memoryUpdates', () {
      final initial = AgentSnapshot(
        {'id': 'conv-1', 'title': '新对话'},
        const [],
        1,
      );

      final titled = applyAgentEvent(
        initial,
        AgentEvent('conv-1', null, 2, 'title_changed', {'title': '长期记忆回执设计'}),
      );
      expect(titled.conversation['title'], '长期记忆回执设计');
      expect(titled.sequence, 2);

      final memPayload = {
        'memoryUpdate': {
          'taskId': 'task-1',
          'source': 'background',
          'occurredAt': '2026-12-07T10:05:00Z',
          'items': [
            {
              'id': 'mem-a',
              'topic': '图表工具',
              'content': '架构图优先使用 Mermaid',
              'revision': 1,
              'action': 'saved',
              'revoked': false,
            },
          ],
        },
      };

      final withMem = applyAgentEvent(
        titled,
        AgentEvent('conv-1', 'task-1', 3, 'memory_updated', memPayload),
      );
      expect(withMem.memoryUpdates, hasLength(1));
      expect(withMem.memoryUpdates.single.items.single.id, 'mem-a');

      // Replayed/reconnected event with identical (taskId, source, occurredAt, item ids)
      // must not create a duplicate even if sequence advances.
      final deduped = applyAgentEvent(
        withMem,
        AgentEvent('conv-1', 'task-1', 4, 'memory_updated', memPayload),
      );
      expect(deduped.memoryUpdates, hasLength(1));
      expect(deduped.sequence, 4);

      // Distinct memory update appends cleanly.
      final withSecond = applyAgentEvent(
        deduped,
        AgentEvent('conv-1', 'task-1', 5, 'memory_updated', {
          'memoryUpdate': {
            'taskId': 'task-1',
            'source': 'tool',
            'occurredAt': '2026-12-07T10:06:00Z',
            'items': [
              {
                'id': 'mem-b',
                'topic': '回复长度',
                'content': '结论先行，保持简洁',
                'revision': 1,
                'action': 'saved',
              },
            ],
          },
        }),
      );
      expect(withSecond.memoryUpdates, hasLength(2));
    });
  });

  group('AgentController live title sync & revokeMemoryUpdate', () {
    test('SSE title_changed updates snapshot and conversation list in memory; revokeMemoryUpdate handles 200/404/409', () async {
      final api = _LiveMemoryAndTitleApi(
        initialSnapshot: {
          'conversation': {'id': 'conv-1', 'title': '新对话'},
          'messages': const [],
          'tasks': const [],
          'references': const [],
          'sequence': 1,
          'memoryUpdates': [
            {
              'taskId': 'task-1',
              'source': 'tool',
              'occurredAt': '2026-12-07T10:00:00Z',
              'items': [
                {
                  'id': 'mem-1',
                  'topic': '写作习惯',
                  'content': '先给摘要再给细节',
                  'revision': 4,
                  'action': 'saved',
                  'revoked': false,
                },
                {
                  'id': 'mem-2',
                  'topic': '旧习惯',
                  'content': '已被删除的记忆',
                  'revision': 2,
                  'action': 'saved',
                  'revoked': false,
                },
                {
                  'id': 'mem-3',
                  'topic': '冲突记忆',
                  'content': '在别处被修改过',
                  'revision': 1,
                  'action': 'updated',
                  'revoked': false,
                },
              ],
            },
          ],
        },
        conversations: [
          {'id': 'conv-1', 'title': '新对话', 'updatedAt': '2026-12-07T09:59:00Z'},
          {'id': 'conv-2', 'title': '其他会话', 'updatedAt': '2026-12-07T09:00:00Z'},
        ],
      );
      final controller = AgentController(api);
      addTearDown(() async {
        controller.dispose();
        await api.sse.close();
      });

      await controller.loadList();
      await controller.select('conv-1');
      await Future<void>.delayed(Duration.zero);

      api.emitEvent(
        sequence: 2,
        kind: 'title_changed',
        payload: {'title': 'AI 自动生成的新标题'},
      );
      await Future<void>.delayed(const Duration(milliseconds: 20));

      expect(controller.snapshot!.conversation['title'], 'AI 自动生成的新标题');
      expect(
        controller.conversations
            .firstWhere((c) => c['id'] == 'conv-1')['title'],
        'AI 自动生成的新标题',
      );
      expect(
        controller.conversations
            .firstWhere((c) => c['id'] == 'conv-2')['title'],
        '其他会话',
      );

      // 200 OK revoke
      final okResult = await controller.revokeMemoryUpdate('mem-1', 4);
      expect(okResult.revoked, isTrue);
      expect(api.deleteCalls.single.path, '/api/v1/agent/memories/mem-1');
      expect(api.deleteCalls.single.data['baseRevision'], 4);
      expect(api.deleteCalls.single.data['operationId'], isA<String>());
      expect(
        controller.snapshot!.memoryUpdates.single.items
            .firstWhere((i) => i.id == 'mem-1')
            .revoked,
        isTrue,
      );

      // 404 Not Found -> treated as already revoked gracefully
      api.nextDeleteError = const ApiException(
        statusCode: 404,
        code: 'not_found',
        message: '已不存在',
      );
      final notFoundResult = await controller.revokeMemoryUpdate('mem-2', 2);
      expect(notFoundResult.revoked, isTrue);
      expect(
        controller.snapshot!.memoryUpdates.single.items
            .firstWhere((i) => i.id == 'mem-2')
            .revoked,
        isTrue,
      );

      // 409 Conflict -> gracefully returns revoked: false without flipping state
      api.nextDeleteError = const ApiException(
        statusCode: 409,
        code: 'conflict',
        message: '版本冲突',
      );
      final conflictResult = await controller.revokeMemoryUpdate('mem-3', 1);
      expect(conflictResult.revoked, isFalse);
      expect(
        controller.snapshot!.memoryUpdates.single.items
            .firstWhere((i) => i.id == 'mem-3')
            .revoked,
        isFalse,
      );
    });
  });

  group('AgentMemoryUpdatePill labels & widget interaction', () {
    test('formatAgentMemoryUpdatePillLabel matches all Web copy rules 1:1', () {
      const toolSaved = AgentMemoryUpdateEvent(
        taskId: 't1',
        source: 'tool',
        items: [
          AgentMemoryUpdateItem(
            id: 'm1',
            topic: '周报风格',
            content: '先写风险',
            revision: 1,
            action: 'saved',
          ),
        ],
      );
      expect(formatAgentMemoryUpdatePillLabel([toolSaved]), '已记住 · 周报风格');

      final toolUpdated = toolSaved.copyWith(
        items: [toolSaved.items.single.copyWith(action: 'updated')],
      );
      expect(formatAgentMemoryUpdatePillLabel([toolUpdated]), '已更新记忆 · 周报风格');

      final bgSaved = toolSaved.copyWith(source: 'background');
      expect(formatAgentMemoryUpdatePillLabel([bgSaved]), '已自动记住 · 周报风格');

      final bgUpdated = bgSaved.copyWith(
        items: [bgSaved.items.single.copyWith(action: 'updated')],
      );
      expect(formatAgentMemoryUpdatePillLabel([bgUpdated]), '已自动更新 · 周报风格');

      final forgotten = toolSaved.copyWith(
        items: [toolSaved.items.single.copyWith(action: 'forgotten')],
      );
      expect(formatAgentMemoryUpdatePillLabel([forgotten]), '已遗忘 · 周报风格');

      final allRevoked = toolSaved.copyWith(
        items: [toolSaved.items.single.copyWith(revoked: true)],
      );
      expect(formatAgentMemoryUpdatePillLabel([allRevoked]), '已撤销记忆变更');

      const multiTool = AgentMemoryUpdateEvent(
        taskId: 't1',
        source: 'tool',
        items: [
          AgentMemoryUpdateItem(
            id: 'm1',
            topic: 'A',
            content: '内容A',
            revision: 1,
            action: 'saved',
          ),
          AgentMemoryUpdateItem(
            id: 'm2',
            topic: 'B',
            content: '内容B',
            revision: 1,
            action: 'updated',
          ),
        ],
      );
      expect(formatAgentMemoryUpdatePillLabel([multiTool]), '已更新 2 条记忆');

      const multiMixed = [
        toolSaved,
        AgentMemoryUpdateEvent(
          taskId: 't1',
          source: 'background',
          items: [
            AgentMemoryUpdateItem(
              id: 'm2',
              topic: 'B',
              content: '内容B',
              revision: 1,
              action: 'saved',
            ),
          ],
        ),
      ];
      expect(formatAgentMemoryUpdatePillLabel(multiMixed), '已自动更新 2 条记忆');
    });

    testWidgets(
      'opens detail dialog on wide viewport, displays content & badges, revokes in-place, and opens manage settings',
      (tester) async {
        final revokedCalls = <(String, int)>[];
        var openedManage = false;

        const event = AgentMemoryUpdateEvent(
          taskId: 't1',
          source: 'background',
          items: [
            AgentMemoryUpdateItem(
              id: 'mem-10',
              topic: '文档排版',
              content: '技术方案文档优先附带架构图和风险列表。',
              revision: 3,
              action: 'saved',
            ),
          ],
        );

        tester.view.physicalSize = const Size(1100, 760);
        tester.view.devicePixelRatio = 1.0;
        addTearDown(() {
          tester.view.resetPhysicalSize();
          tester.view.resetDevicePixelRatio();
        });

        await tester.pumpWidget(
          _wrapTestApp(
            Center(
              child: AgentMemoryUpdatePill(
                events: const [event],
                onRevokeMemory: (id, revision) async {
                  revokedCalls.add((id, revision));
                  return const AgentMemoryRevokeResult(
                    revoked: true,
                    message: '已撤销这条记忆',
                  );
                },
                onOpenMemorySettings: () => openedManage = true,
              ),
            ),
          ),
        );

        expect(find.text('已自动记住 · 文档排版'), findsOneWidget);

        await tester.tap(find.byKey(const ValueKey('agent-memory-update-pill')));
        await tester.pumpAndSettle();

        expect(find.text('长期记忆更新'), findsOneWidget);
        expect(find.text('管理记忆'), findsOneWidget);
        expect(find.text('自动提炼'), findsOneWidget);
        expect(find.text('新增'), findsOneWidget);
        expect(find.text('技术方案文档优先附带架构图和风险列表。'), findsOneWidget);
        expect(find.byKey(const ValueKey('agent-memory-revoke-mem-10')), findsOneWidget);

        await tester.tap(
          find.byKey(const ValueKey('agent-memory-revoke-mem-10')),
        );
        await tester.pumpAndSettle();

        expect(revokedCalls, [('mem-10', 3)]);
        expect(
          find.byKey(const ValueKey('agent-memory-revoked-mem-10')),
          findsOneWidget,
        );
        expect(find.text('已撤销'), findsOneWidget);

        await tester.tap(
          find.byKey(const ValueKey('agent-memory-manage-button')),
        );
        await tester.pumpAndSettle();
        expect(openedManage, isTrue);
        expect(find.text('已撤销记忆变更'), findsOneWidget);
      },
    );

    testWidgets(
      'opens bottom sheet on compact Android viewport and renders task + orphan pills in AgentThreadView',
      (tester) async {
        final snapshot = AgentSnapshot(
          const {'id': 'conv-1', 'title': '测试会话'},
          const [
            {
              'id': 'task-1',
              'conversationId': 'conv-1',
              'goal': '帮我记住偏好',
              'goalRevision': 1,
              'status': 'completed',
              'answer': '好的，已经记下了。',
              'createdAt': '2026-12-07T10:00:00Z',
            },
          ],
          5,
          memoryUpdates: const [
            AgentMemoryUpdateEvent(
              taskId: 'task-1',
              source: 'tool',
              items: [
                AgentMemoryUpdateItem(
                  id: 'mem-task',
                  topic: '称呼方式',
                  content: '直接叫我 Donts',
                  revision: 1,
                  action: 'saved',
                ),
              ],
            ),
            AgentMemoryUpdateEvent(
              taskId: null,
              source: 'background',
              items: [
                AgentMemoryUpdateItem(
                  id: 'mem-orphan',
                  topic: '回顾习惯',
                  content: '每晚复盘记录到收集箱',
                  revision: 2,
                  action: 'updated',
                ),
              ],
            ),
          ],
        );

        tester.view.physicalSize = const Size(390, 844);
        tester.view.devicePixelRatio = 1.0;
        addTearDown(() {
          tester.view.resetPhysicalSize();
          tester.view.resetDevicePixelRatio();
        });

        await tester.pumpWidget(
          _wrapTestApp(
            AgentThreadView(
              snapshot: snapshot,
              compact: true,
              runBuilder: (_, task, answer, menu) => Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [?answer],
              ),
              onRevokeMemory: (id, rev) async =>
                  const AgentMemoryRevokeResult(revoked: true),
            ),
          ),
        );
        await tester.pumpAndSettle();

        expect(find.text('已记住 · 称呼方式'), findsOneWidget);
        expect(find.text('已自动更新 · 回顾习惯'), findsOneWidget);

        await tester.tap(find.text('已记住 · 称呼方式'));
        await tester.pumpAndSettle();

        expect(find.text('长期记忆更新'), findsOneWidget);
        expect(find.text('对话保存'), findsOneWidget);
        expect(find.text('直接叫我 Donts'), findsOneWidget);
      },
    );
  });
}
