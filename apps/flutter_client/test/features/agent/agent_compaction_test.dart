import 'dart:async';
import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:dontskb_client/app/workspace_theme.dart';
import 'package:dontskb_client/data/api_client.dart';
import 'package:dontskb_client/features/agent/agent_context_meter.dart';
import 'package:dontskb_client/features/agent/agent_execution_details.dart';
import 'package:dontskb_client/features/agent/agent_location.dart';
import 'package:dontskb_client/features/agent/agent_protocol.dart';
import 'package:dontskb_client/features/agent/agent_screen.dart';
import 'package:dontskb_client/features/agent/agent_task_execution.dart';
import 'package:dontskb_client/features/agent/agent_thread_view.dart';
import 'package:dontskb_client/features/agent/agent_transcript.dart';
import 'package:dontskb_client/ui/core/ui_core.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

class _CompactionTestApi extends ApiClient {
  _CompactionTestApi({
    List<Map<String, dynamic>>? tasks,
    List<Map<String, dynamic>>? messages,
    Map<String, List<Map<String, dynamic>>>? executionItems,
    Map<String, Map<String, dynamic>>? executionDetails,
    this.contextUsage,
    this.contextUsageAfterCompaction,
  }) : tasks = tasks ?? [],
       messages = messages ?? [],
       executionItems = executionItems ?? {},
       executionDetails = executionDetails ?? {},
       super(origin: Uri.parse('http://localhost'));

  final List<Map<String, dynamic>> tasks;
  final List<Map<String, dynamic>> messages;
  final Map<String, List<Map<String, dynamic>>> executionItems;
  final Map<String, Map<String, dynamic>> executionDetails;
  Map<String, dynamic>? contextUsage;
  final Map<String, dynamic>? contextUsageAfterCompaction;
  final StreamController<List<int>> events =
      StreamController<List<int>>.broadcast();
  final List<String> requestedDetailPaths = [];
  final List<Map<String, dynamic>> compactionRequests = [];
  int snapshotRequests = 0;
  Completer<void>? compactionGate;
  ApiException? nextCompactionError;
  int sequence = 1;

  void emitEvent(AgentEvent event) {
    final frame =
        'event: ${event.kind}\n'
        'data: ${jsonEncode({'schemaVersion': 2, 'eventId': 'e-${event.sequence}', 'conversationId': event.conversationId, 'taskId': event.taskId, 'sequence': event.sequence, 'kind': event.kind, 'payload': event.payload})}\n\n';
    events.add(utf8.encode(frame));
  }

  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    if (path == '/api/v1/agent/conversations') {
      return [
        {
          'id': 'conv-1',
          'title': '压缩测试会话',
          'updatedAt': '2026-12-04T10:00:00Z',
        },
      ];
    }
    if (path == '/api/v1/agent/approval-settings') {
      return {'defaultMode': 'default'};
    }
    if (path == '/api/v1/agent/conversations/conv-1/snapshot') {
      snapshotRequests++;
      return {
        'conversation': {
          'id': 'conv-1',
          'title': '压缩测试会话',
          'approvalMode': 'default',
        },
        'sequence': sequence,
        'tasks': tasks,
        'messages': messages,
        'references': const [],
        if (contextUsage != null) 'contextUsage': contextUsage,
      };
    }
    if (path == '/api/v1/agent/conversations/conv-1/schedules') {
      return const [];
    }
    if (path.endsWith('/model-providers')) {
      return {'revision': 1, 'items': const []};
    }
    if (path == '/api/v1/agent/model-profiles') {
      return {
        'revision': 1,
        'defaultSource': 'personal',
        'defaultProfileId': null,
        'items': const [],
      };
    }
    if (path.endsWith('/model')) {
      return {
        'revision': 1,
        'selection': {'source': 'personal', 'profileId': null},
      };
    }
    final detailMatch = RegExp(
      r'^/api/v1/agent/tasks/([^/]+)/execution-items/([^/]+)$',
    ).firstMatch(path);
    if (detailMatch != null) {
      requestedDetailPaths.add(path);
      final itemId = Uri.decodeComponent(detailMatch.group(2)!);
      return executionDetails[itemId];
    }
    final listMatch = RegExp(r'^/api/v1/agent/tasks/([^/]+)/execution-items$')
        .firstMatch(path);
    if (listMatch != null) {
      final taskId = Uri.decodeComponent(listMatch.group(1)!);
      return {'items': executionItems[taskId] ?? const [], 'nextCursor': null};
    }
    return const [];
  }

  @override
  Future<Object?> post(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    if (path == '/api/v1/agent/conversations/conv-1/compactions') {
      final body = Map<String, dynamic>.from(data as Map);
      compactionRequests.add(body);
      if (compactionGate case final gate?) {
        await gate.future;
      }
      if (nextCompactionError case final error?) {
        nextCompactionError = null;
        throw error;
      }
      final instruction = body['instruction'] as String?;
      sequence++;
      if (contextUsageAfterCompaction != null) {
        contextUsage = contextUsageAfterCompaction;
      }
      final result = <String, dynamic>{
        'id': 'cmp-1',
        'conversationId': 'conv-1',
        'messageId': 'msg-cmp-1',
        'anchorTaskId': tasks.isNotEmpty ? tasks.last['id'] : null,
        'compactedTurns': 2,
        'sourceChars': 6400,
        'summaryChars': 420,
        'instruction': instruction,
        'summary': '### 阶段性交接\n- 已锁定 OpenAPI 契约与表结构\n- 待完成端到端联调',
        'createdAt': '2026-12-04T10:10:00Z',
        'sequence': sequence,
      };
      return result;
    }
    return const <String, dynamic>{};
  }

  @override
  Stream<List<int>> stream(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) => events.stream;
}

Widget _wrapApp(Widget child) => buildWorkspaceShadApp(
  themeMode: ThemeMode.light,
  appBuilder: (_) => MaterialApp(
    theme: workspaceTheme(Brightness.light),
    home: Scaffold(body: child),
  ),
);

Map<String, dynamic> _completedTask({
  String id = 'task-1',
  String createdAt = '2026-12-04T10:00:00Z',
  String status = 'completed',
  String answer = '已完成整理。',
}) => {
  'id': id,
  'conversationId': 'conv-1',
  'goal': '整理架构方案',
  'goalRevision': 1,
  'status': status,
  'answer': answer,
  'createdAt': createdAt,
};

void main() {
  group('compaction protocol & state eligibility', () {
    test('withCompaction merges idempotently without advancing sequence and deduplicates SSE', () {
      final initial = AgentSnapshot(
        {'id': 'conv-1', 'title': '会话'},
        [_completedTask()],
        3,
        messages: const [],
      );
      final compacted = initial.withCompaction({
        'id': 'cmp-1',
        'conversationId': 'conv-1',
        'messageId': 'msg-cmp-1',
        'compactedTurns': 3,
        'sourceChars': 8200,
        'summaryChars': 510,
        'instruction': '保留接口决策',
        'summary': '已保留全部接口约束。',
        'createdAt': '2026-12-04T10:10:00Z',
        'sequence': 4,
      });
      expect(compacted.sequence, 3);
      expect(compacted.messages, hasLength(1));
      expect(compacted.messages.single['kind'], 'compaction_summary');
      expect(compacted.messages.single['role'], 'system');
      expect(
        agentMap(compacted.messages.single['compactionMeta'])['instruction'],
        '保留接口决策',
      );

      // Subsequent SSE event advances sequence and merges cleanly without duplicating.
      final afterSse = compacted.apply(
        AgentEvent('conv-1', null, 4, 'message', {
          'message': {
            'id': 'msg-cmp-1',
            'conversationId': 'conv-1',
            'role': 'system',
            'kind': 'compaction_summary',
            'content': '已保留全部接口约束。',
            'compactionMeta': {
              'compactedTurns': 3,
              'sourceChars': 8200,
              'summaryChars': 510,
              'instruction': '保留接口决策',
            },
            'createdAt': '2026-12-04T10:10:00Z',
          },
        }),
      );
      expect(afterSse.sequence, 4);
      expect(afterSse.messages, hasLength(1));

      // Re-applying HTTP merge after SSE also keeps a single message.
      final afterLateHttp = afterSse.withCompaction({
        'id': 'cmp-1',
        'conversationId': 'conv-1',
        'messageId': 'msg-cmp-1',
        'compactedTurns': 3,
        'sourceChars': 8200,
        'summaryChars': 510,
        'summary': '已保留全部接口约束。',
        'createdAt': '2026-12-04T10:10:00Z',
      });
      expect(afterLateHttp.messages, hasLength(1));
    });

    test('computes disabled and enabled states across conversation states', () {
      expect(agentConversationCompactionState(null), (
        enabled: false,
        tooltip: '当前会话暂无可压缩历史',
      ));

      final empty = AgentSnapshot({'id': 'conv-1'}, const [], 1);
      expect(agentConversationCompactionState(empty), (
        enabled: false,
        tooltip: '当前会话暂无可压缩历史',
      ));

      final running = AgentSnapshot(
        {'id': 'conv-1'},
        [_completedTask(status: 'running')],
        1,
      );
      expect(agentConversationCompactionState(running), (
        enabled: false,
        tooltip: '当前有任务进行中，完成后可压缩上下文',
      ));

      final forkedOnly = AgentSnapshot(
        {'id': 'conv-1'},
        const [],
        1,
        messages: [
          {
            'id': 'fh-1',
            'role': 'assistant',
            'kind': 'fork_history',
            'content': '继承自上游会话',
            'createdAt': '2026-12-04T09:50:00Z',
          },
        ],
      );
      expect(agentConversationCompactionState(forkedOnly), (
        enabled: true,
        tooltip: '压缩上下文',
      ));

      final completed = AgentSnapshot({'id': 'conv-1'}, [_completedTask()], 1);
      expect(agentConversationCompactionState(completed), (
        enabled: true,
        tooltip: '压缩上下文',
      ));
      expect(agentConversationCompactionState(completed, compacting: true), (
        enabled: false,
        tooltip: '正在压缩上下文…',
      ));

      final alreadyCompacted = completed.withCompaction({
        'id': 'cmp-1',
        'conversationId': 'conv-1',
        'messageId': 'msg-cmp-1',
        'compactedTurns': 1,
        'sourceChars': 1000,
        'summaryChars': 200,
        'summary': '摘要',
        'createdAt': '2026-12-04T10:05:00Z',
      });
      expect(agentConversationCompactionState(alreadyCompacted), (
        enabled: false,
        tooltip: '距上次压缩后暂无新的可压缩对话',
      ));

      final withNewerTask = AgentSnapshot(
        alreadyCompacted.conversation,
        [
          ...alreadyCompacted.tasks,
          _completedTask(id: 'task-2', createdAt: '2026-12-04T10:06:00Z'),
        ],
        alreadyCompacted.sequence,
        messages: alreadyCompacted.messages,
      );
      expect(agentConversationCompactionState(withNewerTask), (
        enabled: true,
        tooltip: '压缩上下文',
      ));
    });
  });

  group('L2 execution timeline compaction item', () {
    test('maps context_compaction label cleanly', () {
      expect(agentExecutionToolLabel('context_compaction'), '自动压缩上下文');
    });

    testWidgets(
      'renders quiet collapsible compaction row and fetches summary on demand',
      (tester) async {
        KbMotion.disableContinuousAnimations = true;
        addTearDown(() => KbMotion.disableContinuousAnimations = false);
        final api = _CompactionTestApi(
          executionItems: {
            'task-1': [
              {
                'id': 'item-cmp-1',
                'taskId': 'task-1',
                'revision': 1,
                'kind': 'compaction',
                'name': 'context_compaction',
                'status': 'completed',
                'preview': '释放约 42k tokens · 归并 6 步',
                'startedAt': '2026-12-04T10:00:10Z',
              },
            ],
          },
          executionDetails: {
            'item-cmp-1': {
              'item': {
                'id': 'item-cmp-1',
                'taskId': 'task-1',
                'revision': 1,
                'kind': 'compaction',
                'name': 'context_compaction',
                'status': 'completed',
              },
              'input': '{"reason":"threshold"}',
              'output': '## 交接要点\n- 已阅读核心文档 `mat-1`\n- 下一步核对回归测试',
              'inputTruncated': false,
              'outputTruncated': false,
            },
          },
        );
        final task = {
          'id': 'task-1',
          'status': 'running',
          'goalRevision': 1,
          'toolCalls': 1,
        };

        await tester.pumpWidget(
          _wrapApp(
            SingleChildScrollView(
              child: AgentTaskExecution(
                api: api,
                task: task,
                historyVersion: 0,
                onOpenFile: (_) {},
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();

        expect(find.text('已自动压缩较早上下文'), findsOneWidget);
        expect(find.text('释放约 42k tokens · 归并 6 步'), findsOneWidget);
        // Must not eagerly request detail before user expands the row.
        expect(api.requestedDetailPaths, isEmpty);
        expect(find.textContaining('已阅读核心文档'), findsNothing);

        await tester.tap(
          find.byKey(const ValueKey('agent-compaction-trigger-item-cmp-1')),
        );
        await tester.pumpAndSettle();

        expect(api.requestedDetailPaths, [
          '/api/v1/agent/tasks/task-1/execution-items/item-cmp-1',
        ]);
        expect(find.text('交接摘要'), findsOneWidget);
        expect(
          find.textContaining('已阅读核心文档', findRichText: true),
          findsOneWidget,
        );
        // Raw JSON parameters must not be shown for compaction rows.
        expect(find.text('参数'), findsNothing);

        // Collapse again hides detail view.
        await tester.tap(
          find.byKey(const ValueKey('agent-compaction-trigger-item-cmp-1')),
        );
        await tester.pumpAndSettle();
        expect(find.text('交接摘要'), findsNothing);
      },
    );
  });

  group('compaction_summary timeline divider card', () {
    testWidgets('renders collapsed by default and expands summary in place', (
      tester,
    ) async {
      KbMotion.disableContinuousAnimations = true;
      addTearDown(() => KbMotion.disableContinuousAnimations = false);

      final snapshot = AgentSnapshot(
        {'id': 'conv-1', 'title': '长会话'},
        [
          _completedTask(
            id: 'task-1',
            createdAt: '2026-12-04T10:00:00Z',
            answer: '第一轮结论',
          ),
          _completedTask(
            id: 'task-2',
            createdAt: '2026-12-04T10:20:00Z',
            answer: '压缩后的新一轮结论',
          ),
        ],
        2,
        messages: [
          {
            'id': 'msg-cmp-1',
            'conversationId': 'conv-1',
            'role': 'system',
            'kind': 'compaction_summary',
            'content': '### 交接摘要\n- 保留了数据库与接口决策',
            'compactionMeta': {
              'compactedTurns': 3,
              'sourceChars': 9600,
              'summaryChars': 480,
              'instruction': '重点保留架构取舍',
            },
            'createdAt': '2026-12-04T10:10:00Z',
          },
        ],
      );

      final entries = agentTranscript(snapshot);
      expect(entries.whereType<AgentCompactionSummary>(), hasLength(1));
      final cmpIndex = entries.indexWhere((e) => e is AgentCompactionSummary);
      final task1Index = entries.indexWhere((e) => e.id == 'task:task-1');
      final task2Index = entries.indexWhere((e) => e.id == 'task:task-2');
      expect(cmpIndex, greaterThan(task1Index));
      expect(cmpIndex, lessThan(task2Index));

      await tester.pumpWidget(
        _wrapApp(
          AgentThreadView(
            snapshot: snapshot,
            runBuilder: (_, task, answer, _) =>
                answer ?? Text('${task['answer'] ?? ''}'),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('已压缩较早上下文（涵盖 3 轮） · 查看摘要'), findsOneWidget);
      expect(find.text('保留重点：重点保留架构取舍'), findsNothing);
      expect(find.textContaining('保留了数据库与接口决策'), findsNothing);

      final toggle = find.byKey(
        const ValueKey('agent-compaction-summary-toggle-cmsg:msg-cmp-1'),
      );
      await tester.ensureVisible(toggle);
      await tester.tap(toggle);
      await tester.pumpAndSettle();

      expect(find.text('已压缩较早上下文（涵盖 3 轮） · 收起摘要'), findsOneWidget);
      expect(find.text('保留重点：重点保留架构取舍'), findsOneWidget);
      expect(find.textContaining('保留了数据库与接口决策'), findsOneWidget);
      expect(find.text('原文 9600 字 → 摘要 480 字'), findsOneWidget);

      await tester.tap(toggle);
      await tester.pumpAndSettle();
      expect(find.text('已压缩较早上下文（涵盖 3 轮） · 查看摘要'), findsOneWidget);
      expect(find.text('保留重点：重点保留架构取舍'), findsNothing);
    });
  });

  group('manual compaction context meter and unified panel flow', () {
    testWidgets(
      'shows context meter and disabled reason inside popover while task is active',
      (tester) async {
        KbMotion.disableContinuousAnimations = true;
        addTearDown(() => KbMotion.disableContinuousAnimations = false);
        tester.view.devicePixelRatio = 1;
        tester.view.physicalSize = const Size(1280, 900);
        addTearDown(tester.view.resetDevicePixelRatio);
        addTearDown(tester.view.resetPhysicalSize);

        final api = _CompactionTestApi(
          tasks: [_completedTask(status: 'running', answer: '')],
        );
        addTearDown(api.events.close);

        await tester.pumpWidget(
          _wrapApp(
            AgentScreen(
              api: api,
              location: agentLocation(
                AgentView.conversation,
                conversation: 'conv-1',
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();

        final meterFinder = find.byKey(
          const ValueKey('agent-context-meter-button'),
        );
        expect(meterFinder, findsOneWidget);

        await tester.tap(meterFinder);
        await tester.pumpAndSettle();

        expect(find.text('上下文窗口'), findsOneWidget);
        expect(find.text('当前有任务进行中，完成后可压缩上下文'), findsOneWidget);
        expect(
          find.byKey(const ValueKey('agent-compaction-confirm-button')),
          findsNothing,
        );
      },
    );

    testWidgets(
      'validates instruction length, retries failures idempotently, refreshes contextUsage, and merges compaction card without duplicates',
      (tester) async {
        KbMotion.disableContinuousAnimations = true;
        addTearDown(() => KbMotion.disableContinuousAnimations = false);
        tester.view.devicePixelRatio = 1;
        tester.view.physicalSize = const Size(1280, 900);
        addTearDown(tester.view.resetDevicePixelRatio);
        addTearDown(tester.view.resetPhysicalSize);

        final api = _CompactionTestApi(
          tasks: [
            {
              ..._completedTask(),
              'modelRequests': 3,
              'toolCalls': 5,
              'activeMillis': 12000,
            },
          ],
          contextUsage: {
            'usedTokens': 156000,
            'meterMaxTokens': 200000,
            'hardWindowTokens': 1000000,
            'triggerTokens': 160000,
            'reservedOutputTokens': 16384,
            'windowSource': 'inferred',
            'estimationMode': 'estimated',
            'modelName': 'gemini-2.5-pro',
            'historyTurns': 4,
            'historyOmitted': 0,
            'compactableTurns': 4,
            'canCompact': true,
            'compactDisabledReason': null,
            'breakdown': {
              'systemAndTools': 4000,
              'compactionSummary': 0,
              'history': 142000,
              'workingSet': 10000,
              'currentTask': 0,
            },
            'lastCompaction': null,
          },
          contextUsageAfterCompaction: {
            'usedTokens': 28000,
            'meterMaxTokens': 200000,
            'hardWindowTokens': 1000000,
            'triggerTokens': 160000,
            'reservedOutputTokens': 16384,
            'windowSource': 'inferred',
            'estimationMode': 'estimated',
            'modelName': 'gemini-2.5-pro',
            'historyTurns': 0,
            'historyOmitted': 0,
            'compactableTurns': 0,
            'canCompact': false,
            'compactDisabledReason': '距上次压缩后暂无新的已完成对话',
            'breakdown': {
              'systemAndTools': 4000,
              'compactionSummary': 18000,
              'history': 0,
              'workingSet': 6000,
              'currentTask': 0,
            },
            'lastCompaction': {
              'compactedAt': '2026-12-04T10:10:00Z',
              'compactedTurns': 2,
              'sourceChars': 6400,
              'summaryChars': 420,
              'savedTokensEstimate': 128000,
            },
          },
        );
        addTearDown(api.events.close);

        await tester.pumpWidget(
          _wrapApp(
            AgentScreen(
              api: api,
              location: agentLocation(
                AgentView.conversation,
                conversation: 'conv-1',
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();

        final meterFinder = find.byKey(
          const ValueKey('agent-context-meter-button'),
        );
        expect(meterFinder, findsOneWidget);
        expect(
          find.descendant(of: meterFinder, matching: find.text('78%')),
          findsOneWidget,
        );
        final initialSnapshotCount = api.snapshotRequests;

        await tester.tap(meterFinder);
        await tester.pumpAndSettle();

        expect(find.text('上下文窗口'), findsOneWidget);
        expect(find.text('156k / 200k'), findsOneWidget);
        expect(find.text('估算'), findsOneWidget);
        expect(find.text('保留重点（可选）'), findsNothing);
        expect(
          find.byKey(const ValueKey('agent-compaction-instruction-input')),
          findsNothing,
        );
        expect(
          find.byKey(const ValueKey('agent-compaction-confirm-button')),
          findsNothing,
        );
        expect(
          find.textContaining('模型请求 3 次 · 工具调用 5 次 · 用时 12 秒'),
          findsOneWidget,
        );

        // Tap quiet ghost footer shortcut to close popover and prefill `/compact `.
        await tester.tap(
          find.byKey(const ValueKey('agent-context-meter-compact-shortcut')),
        );
        await tester.pumpAndSettle();

        final composerInput = find.byWidgetPredicate(
          (w) =>
              w is TextField &&
              (w.decoration?.hintText?.startsWith('向 Agent 提问') ?? false),
        );
        expect(
          tester.widget<TextField>(composerInput).controller!.text,
          '/compact ',
        );
        expect(
          find.byKey(const ValueKey('agent-compact-command-bar')),
          findsOneWidget,
        );

        final sendButton = find.byWidgetPredicate(
          (w) => w is IconButton && w.tooltip == '发送',
        );

        // Rejects instruction exceeding 500 code points.
        await tester.enterText(composerInput, '/compact ${'a' * 501}');
        await tester.pumpAndSettle();
        expect(find.text('保留重点最多 500 字（当前 501 / 500）'), findsOneWidget);
        expect(tester.widget<IconButton>(sendButton).onPressed, isNull);

        // Transient failure preserves `/compact ...` text and keeps same operationId on retry.
        await tester.enterText(composerInput, '/compact 保留接口与契约');
        await tester.pumpAndSettle();
        expect(find.text('7 / 500'), findsOneWidget);
        api.nextCompactionError = const ApiException(
          message: '暂时无法连接模型服务',
          statusCode: 503,
        );
        await tester.tap(sendButton);
        await tester.pumpAndSettle();
        expect(find.text('暂时无法连接模型服务'), findsOneWidget);
        expect(
          tester.widget<TextField>(composerInput).controller!.text,
          '/compact 保留接口与契约',
        );
        expect(api.compactionRequests, hasLength(1));

        // Retry with gate to verify loading state, then resolve.
        final gate = Completer<void>();
        api.compactionGate = gate;
        await tester.tap(sendButton);
        await tester.pump();
        expect(find.text('正在压缩较早上下文…'), findsOneWidget);
        expect(tester.widget<IconButton>(sendButton).onPressed, isNull);

        gate.complete();
        await tester.pumpAndSettle();

        expect(api.compactionRequests, hasLength(2));
        expect(
          api.compactionRequests[1]['operationId'],
          api.compactionRequests[0]['operationId'],
        );
        expect(api.compactionRequests[1]['instruction'], '保留接口与契约');
        expect(
          tester.widget<TextField>(composerInput).controller!.text,
          isEmpty,
        );

        // Post-compaction snapshot refresh dropped ring immediately from 78% to 14%.
        expect(api.snapshotRequests, greaterThan(initialSnapshotCount));
        expect(
          find.descendant(of: meterFinder, matching: find.text('14%')),
          findsOneWidget,
        );

        // Divider card rendered immediately.
        expect(find.text('已压缩较早上下文（涵盖 2 轮） · 查看摘要'), findsOneWidget);

        // Matching SSE message event must NOT create a duplicate divider card.
        api.emitEvent(
          AgentEvent('conv-1', null, api.sequence, 'message', {
            'message': {
              'id': 'msg-cmp-1',
              'conversationId': 'conv-1',
              'role': 'system',
              'kind': 'compaction_summary',
              'content': '### 阶段性交接\n- 已锁定 OpenAPI 契约与表结构\n- 待完成端到端联调',
              'compactionMeta': {
                'compactedTurns': 2,
                'sourceChars': 6400,
                'summaryChars': 420,
                'instruction': '保留接口与契约',
              },
              'createdAt': '2026-12-04T10:10:00Z',
            },
          }),
        );
        await tester.pumpAndSettle();
        expect(find.text('已压缩较早上下文（涵盖 2 轮） · 查看摘要'), findsOneWidget);

        // Re-opening meter reflects refreshed server-authoritative disabled reason + lastCompaction note.
        await tester.tap(meterFinder);
        await tester.pumpAndSettle();
        expect(find.text('距上次压缩后暂无新的已完成对话'), findsOneWidget);
        expect(find.text('上次压缩：涵盖 2 轮 · 释放约 128k tokens'), findsOneWidget);
        expect(
          find.byKey(const ValueKey('agent-compaction-confirm-button')),
          findsNothing,
        );
      },
    );

    testWidgets(
      'companion panel shows context meter and 4xx rejection issues a fresh operationId on retry',
      (tester) async {
        KbMotion.disableContinuousAnimations = true;
        addTearDown(() => KbMotion.disableContinuousAnimations = false);
        tester.view.devicePixelRatio = 1;
        tester.view.physicalSize = const Size(520, 820);
        addTearDown(tester.view.resetDevicePixelRatio);
        addTearDown(tester.view.resetPhysicalSize);

        final api = _CompactionTestApi(tasks: [_completedTask()]);
        addTearDown(api.events.close);

        await tester.pumpWidget(
          _wrapApp(
            AgentScreen(
              api: api,
              onClose: () {},
              location: agentLocation(
                AgentView.conversation,
                conversation: 'conv-1',
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();

        final meterFinder = find.byKey(
          const ValueKey('agent-context-meter-button'),
        );
        expect(meterFinder, findsOneWidget);
        expect(find.byType(AgentContextMeter), findsOneWidget);

        await tester.tap(meterFinder);
        await tester.pumpAndSettle();

        await tester.tap(
          find.byKey(const ValueKey('agent-context-meter-compact-shortcut')),
        );
        await tester.pumpAndSettle();

        final sendButton = find.byWidgetPredicate(
          (w) => w is IconButton && w.tooltip == '发送',
        );
        api.nextCompactionError = const ApiException(
          message: '当前存在运行中任务，请等待完成后重试',
          code: 'conflict',
          statusCode: 409,
        );
        await tester.tap(sendButton);
        await tester.pumpAndSettle();
        expect(find.text('当前存在运行中任务，请等待完成后重试'), findsOneWidget);

        await tester.tap(sendButton);
        await tester.pumpAndSettle();
        expect(api.compactionRequests, hasLength(2));
        expect(
          api.compactionRequests[1]['operationId'],
          isNot(api.compactionRequests[0]['operationId']),
        );
        expect(api.compactionRequests[1].containsKey('instruction'), isFalse);
        expect(find.text('已压缩较早上下文（涵盖 2 轮） · 查看摘要'), findsOneWidget);
      },
    );
  });
}
