import 'dart:async';

import 'package:dio/dio.dart';
// Shares Flutter Material primitives with widget tests.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'package:dontskb_client/app/workspace_theme.dart';
import 'package:dontskb_client/data/api_client.dart';
import 'package:dontskb_client/features/agent/agent_controller.dart';
import 'package:dontskb_client/features/agent/agent_protocol.dart';
import 'package:dontskb_client/features/agent/agent_task_execution.dart';
import 'package:dontskb_client/features/agent/agent_trace_builder.dart';
import 'package:dontskb_client/features/agent/agent_trace_waterfall.dart';
import 'package:dontskb_client/features/agent/agent_workspace.dart';
import 'package:dontskb_client/ui/core/ui_core.dart';

class _TraceTestApi extends ApiClient {
  _TraceTestApi({
    required this.task,
    required this.executionItems,
    this.delegatedDetails = const {},
  }) : super(origin: Uri.parse('http://localhost'));

  final Map<String, dynamic> task;
  final List<Map<String, dynamic>> executionItems;
  final Map<String, Map<String, dynamic>> delegatedDetails;
  final List<String> requestedPaths = <String>[];
  final StreamController<List<int>> events =
      StreamController<List<int>>.broadcast();

  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    requestedPaths.add(path);
    if (path == '/api/v1/agent/conversations/c1/snapshot') {
      return {
        'conversation': {'id': 'c1', 'title': '轨迹测试'},
        'sequence': 1,
        'messages': const [],
        'references': const [],
        'tasks': [task],
      };
    }
    if (path == '/api/v1/agent/conversations/c1/schedules') {
      return const [];
    }
    if (path.endsWith('/workspace')) {
      return {
        'taskId': task['id'],
        'goalRevision': task['goalRevision'] ?? 1,
        'sandbox': task['sandbox'],
        'outputs': task['workspaceOutputs'] ?? const [],
        'inputAssets': task['inputAssets'] ?? const [],
        'files': const [],
        'commands': task['sandboxCommands'] ?? const [],
      };
    }
    if (path.endsWith('/execution-items')) {
      // Backend returns newest first.
      return {'items': executionItems.reversed.toList(), 'nextCursor': null};
    }
    final detailMatch = RegExp(
      r'^/api/v1/agent/tasks/[^/]+/execution-items/([^/]+)$',
    ).firstMatch(path);
    if (detailMatch != null) {
      final id = Uri.decodeComponent(detailMatch.group(1)!);
      final item = executionItems.firstWhere((e) => e['id'] == id);
      return {
        'item': item,
        'input': '{"path":"outputs/spec.md"}',
        'output': '已读取完整文件正文',
      };
    }
    final delegatedMatch = RegExp(
      r'^/api/v1/agent/tasks/[^/]+/delegated/([^/]+)$',
    ).firstMatch(path);
    if (delegatedMatch != null) {
      final childId = Uri.decodeComponent(delegatedMatch.group(1)!);
      return delegatedDetails[childId] ??
          {
            'task': {'id': childId, 'status': 'succeeded'},
            'steps': const [],
            'materials': const [],
          };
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

Widget _wrap(Widget child) => buildWorkspaceShadApp(
  themeMode: ThemeMode.light,
  appBuilder: (_) => MaterialApp(
    theme: workspaceTheme(Brightness.light),
    home: Scaffold(body: child),
  ),
);

void main() {
  setUp(() => KbMotion.disableContinuousAnimations = true);
  tearDown(() => KbMotion.disableContinuousAnimations = false);

  test('buildAgentTraceSpans builds 3-level nesting under delegate_tasks window, guards empty data, and computes wall-clock vs active tooltip without fake cost', () {
    // 1. Empty task returns empty spans without NaN/-Infinity.
    final emptyResult = buildAgentTraceSpans(
      task: const {
        'id': 't-empty',
        'goal': '空任务',
        'status': 'completed',
        'createdAt': '2026-12-05T10:00:00Z',
      },
    );
    expect(emptyResult.spans, isEmpty);
    expect(computeAgentTraceTicks(0).ticks, isNotEmpty);

    // 2. Full 3-level hierarchy with delegate_tasks nesting + long approval gap.
    final task = <String, dynamic>{
      'id': 't1',
      'goal': '并行调研并汇总架构演进方案',
      'status': 'completed',
      'createdAt': '2026-12-05T10:00:00Z',
      'activeMillis': 24000,
      'modelRequests': 3,
      'toolCalls': 2,
      'executionUsage': {
        'modelAttempts': 3,
        'toolAttempts': 2,
        'inputTokens': 12000,
        'outputTokensUsed': 3400,
      },
      'delegatedTasks': [
        {
          'id': 'child-1',
          'role': '知识调研',
          'goal': '梳理 Pi Agent Core 架构',
          'status': 'succeeded',
          'traceVersion': 2,
          'durationMs': 14000,
          'startedAt': '2026-12-05T10:00:04Z',
          'finishedAt': '2026-12-05T10:00:18Z',
        },
        {
          'id': 'child-timeout',
          'role': '协议对照',
          'goal': '核对 OpenAPI 字段',
          'status': 'failed',
          'errorCode': 'timeout',
          'traceVersion': 1,
          'durationMs': 180000,
          'startedAt': '2026-12-05T10:00:05Z',
          'finishedAt': '2026-12-05T10:03:05Z',
        },
      ],
    };

    final items = <Map<String, dynamic>>[
      {
        'id': 'ei-read',
        'taskId': 't1',
        'kind': 'tool',
        'name': 'read_file',
        'status': 'completed',
        'displayLabel': '读取架构稿',
        'workspacePath': 'outputs/spec.md',
        'startedAt': '2026-12-05T10:00:01Z',
        'finishedAt': '2026-12-05T10:00:02Z',
        'durationMillis': 1000,
      },
      {
        'id': 'ei-delegate',
        'taskId': 't1',
        'kind': 'tool',
        'name': 'delegate_tasks',
        'status': 'completed',
        'startedAt': '2026-12-05T10:00:03Z',
        'finishedAt': '2026-12-05T10:03:06Z',
        'durationMillis': 183000,
      },
      {
        'id': 'ei-msg',
        'taskId': 't1',
        'kind': 'message',
        'status': 'completed',
        'startedAt': '2026-12-05T10:03:07Z',
        'finishedAt': '2026-12-05T10:03:12Z',
        'durationMillis': 5000,
      },
    ];

    final details = <String, Map<String, dynamic>>{
      'child-1': {
        'steps': [
          {
            'id': 'st-1',
            'stepNo': 1,
            'kind': 'thinking',
            'status': 'completed',
            'title': '分析模块边界',
            'durationMs': 3000,
            'startedAt': '2026-12-05T10:00:05Z',
            'finishedAt': '2026-12-05T10:00:08Z',
          },
          {
            'id': 'st-2',
            'stepNo': 2,
            'kind': 'tool_call',
            'status': 'completed',
            'title': 'read_document',
            'durationMs': 2500,
            'startedAt': '2026-12-05T10:00:08Z',
            'finishedAt': '2026-12-05T10:00:10.500Z',
          },
        ],
      },
    };

    final result = buildAgentTraceSpans(
      task: task,
      executionItems: items,
      delegatedDetails: details,
    );

    expect(result.spans, hasLength(1));
    final root = result.spans.single;
    expect(root.kind, AgentTraceSpanKind.agent);
    expect(root.tokens, 15400);
    expect(root.tooltip, contains('墙钟'));
    expect(root.tooltip, contains('主动执行 24.0s'));

    // Level 1 children of root: ei-read, ei-delegate, ei-msg (subagents nested inside ei-delegate!)
    expect(root.children, hasLength(3));
    final delegateSpan = root.children[1];
    expect(delegateSpan.name, '分派子任务');
    expect(delegateSpan.children, hasLength(2));

    // Level 2: child-1 has 2 loaded steps; child-timeout is expandable for lazy load
    final child1 = delegateSpan.children[0];
    expect(child1.name, '知识调研');
    expect(child1.children, hasLength(2));
    expect(child1.children[0].kind, AgentTraceSpanKind.llm);
    expect(child1.children[1].kind, AgentTraceSpanKind.tool);

    final childTimeout = delegateSpan.children[1];
    expect(childTimeout.isTimeout, isTrue);
    expect(childTimeout.error, isTrue);
    expect(childTimeout.expandable, isTrue);

    // Extended ruler handles 600s+ durations cleanly
    final longRuler = computeAgentTraceTicks(720);
    expect(longRuler.step, greaterThanOrEqualTo(120));
    expect(longRuler.ticks.length, inInclusiveRange(2, 6));
  });

  testWidgets(
    'AgentWorkspace 5-Tab KbAnimatedIndexedStack keeps outputs/files unanimated, loads trace lazily, expands subagent steps on demand, jumps to subagents tab, and renders zero fake cost',
    (tester) async {
      tester.view.devicePixelRatio = 1;
      tester.view.physicalSize = const Size(520, 820);
      addTearDown(tester.view.reset);

      final task = <String, dynamic>{
        'id': 't1',
        'conversationId': 'c1',
        'goal': '并行调研并输出结论',
        'modelName': 'pinned-model-v2',
        'goalRevision': 1,
        'status': 'completed',
        'createdAt': '2026-12-05T10:00:00Z',
        'activeMillis': 18500,
        'modelRequests': 2,
        'toolCalls': 2,
        'workspaceOutputs': [
          {
            'id': 'out-1',
            'relativePath': 'outputs/spec.md',
            'workspacePath': 'outputs/spec.md',
            'fileName': 'spec.md',
            'role': 'output',
            'sourceKind': 'explicit',
          },
        ],
        'sandboxCommands': [
          {
            'callId': 'cmd-1',
            'command': 'echo ok',
            'state': 'completed',
            'exitCode': 0,
          },
        ],
        'delegatedTasks': [
          {
            'id': 'child-1',
            'role': '知识调研',
            'goal': '梳理架构',
            'status': 'succeeded',
            'traceVersion': 2,
            'durationMs': 12000,
            'startedAt': '2026-12-05T10:00:03Z',
            'finishedAt': '2026-12-05T10:00:15Z',
          },
        ],
      };

      final api = _TraceTestApi(
        task: task,
        executionItems: [
          {
            'id': 'ei-1',
            'taskId': 't1',
            'kind': 'tool',
            'name': 'delegate_tasks',
            'status': 'completed',
            'startedAt': '2026-12-05T10:00:02Z',
            'finishedAt': '2026-12-05T10:00:16Z',
            'durationMillis': 14000,
            'revision': 1,
          },
          {
            'id': 'ei-2',
            'taskId': 't1',
            'kind': 'tool',
            'name': 'read_file',
            'status': 'completed',
            'displayLabel': '读取规范文件',
            'workspacePath': 'outputs/spec.md',
            'preview': 'outputs/spec.md',
            'outputPreview': '共 120 行',
            'startedAt': '2026-12-05T10:00:16Z',
            'finishedAt': '2026-12-05T10:00:18Z',
            'durationMillis': 2000,
            'revision': 1,
          },
        ],
        delegatedDetails: {
          'child-1': {
            'task': {
              'id': 'child-1',
              'role': '知识调研',
              'goal': '梳理架构',
              'status': 'succeeded',
              'traceVersion': 2,
            },
            'steps': [
              {
                'id': 's1',
                'stepNo': 1,
                'kind': 'tool_call',
                'status': 'completed',
                'title': 'lazy_loaded_step_title',
                'durationMs': 1500,
                'startedAt': '2026-12-05T10:00:04Z',
                'finishedAt': '2026-12-05T10:00:05.500Z',
              },
            ],
            'materials': const [],
          },
        },
      );
      addTearDown(api.events.close);

      final vm = AgentController(api);
      addTearDown(vm.dispose);
      vm.snapshot = AgentSnapshot.fromJson({
        'conversation': {'id': 'c1', 'title': '轨迹测试'},
        'sequence': 1,
        'tasks': [task],
      });

      final selection = ValueNotifier<AgentWorkspaceSelection>((
        taskId: 't1',
        tab: AgentWorkspaceTab.trace,
        outputId: null,
        outputVersion: null,
        filePath: null,
        proposalId: null,
        delegatedTaskId: null,
      ));
      addTearDown(selection.dispose);

      await tester.pumpWidget(
        _wrap(
          ValueListenableBuilder<AgentWorkspaceSelection>(
            valueListenable: selection,
            builder: (context, sel, _) => AgentWorkspace(
              api: api,
              controller: vm,
              initialTaskId: 't1',
              selection: sel,
              onSelectionChanged: (next) => selection.value = next,
              onReviewProposal: (_) async {},
              onClose: () {},
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      // Verify KbAnimatedIndexedStack has 5 slots and keeps outputs & files unanimated!
      final indexedStack = tester.widget<KbAnimatedIndexedStack>(
        find.byType(KbAnimatedIndexedStack),
      );
      expect(indexedStack.children, hasLength(5));
      expect(
        indexedStack.unanimatedIndices,
        equals(<int>{
          AgentWorkspaceTab.outputs.index,
          AgentWorkspaceTab.files.index,
        }),
      );

      // Verify zero fake `$` cost rendered anywhere
      expect(find.textContaining('\$'), findsNothing);
      expect(find.textContaining('pinned-model-v2'), findsOneWidget);

      // Verify execution-items were fetched lazily for trace tab, and subagent detail NOT fetched yet
      expect(
        api.requestedPaths.where((p) => p.endsWith('/execution-items')),
        hasLength(1),
      );
      expect(
        api.requestedPaths.where((p) => p.contains('/delegated/')),
        isEmpty,
      );

      // Tool & subagent spans visible
      expect(find.text('分派子任务'), findsOneWidget);
      expect(find.text('知识调研'), findsOneWidget);
      expect(find.text('读取规范文件'), findsOneWidget);

      // Expand subagent chevron -> lazy-loads delegated detail and renders step!
      await tester.tap(
        find.byKey(const ValueKey('agent-trace-expand-subagent:child-1')),
      );
      await tester.pumpAndSettle();
      expect(
        api.requestedPaths.where((p) => p.endsWith('/delegated/child-1')),
        hasLength(1),
      );
      expect(find.text('lazy_loaded_step_title'), findsOneWidget);

      // Click tool span -> shows detail drawer with 在文件中查看
      await tester.tap(find.byKey(const ValueKey('agent-trace-row-item:ei-2')));
      await tester.pumpAndSettle();
      expect(
        find.byKey(const ValueKey('agent-trace-selected-detail')),
        findsOneWidget,
      );
      expect(find.text('在文件中查看'), findsOneWidget);

      // Verify anti-crowding rule (<560px with 5 tabs hides inactive `(1)` count on subagents tab)
      expect(find.text('(1)'), findsNothing);

      // Click subagent span -> jumps to AgentWorkspaceTab.subagents with child-1 selected!
      await tester.tap(
        find.byKey(const ValueKey('agent-trace-row-subagent:child-1')),
      );
      await tester.pumpAndSettle();
      expect(selection.value.tab, AgentWorkspaceTab.subagents);
      expect(selection.value.delegatedTaskId, 'child-1');

      await tester.pumpWidget(const SizedBox.shrink());
    },
  );

  testWidgets(
    'AgentTaskExecution exposes unified 过程与耗时 footer inside expanded completed rail and hides clutter while idle running',
    (tester) async {
      final task = <String, dynamic>{
        'id': 't1',
        'goal': '测试任务',
        'goalRevision': 1,
        'status': 'completed',
        'toolCalls': 1,
        'activeMillis': 2000,
      };
      final api = _TraceTestApi(task: task, executionItems: const []);
      addTearDown(api.events.close);

      var traceOpened = false;
      await tester.pumpWidget(
        _wrap(
          SingleChildScrollView(
            child: AgentTaskExecution(
              api: api,
              task: task,
              historyVersion: 0,
              onOpenFile: (_) {},
              onOpenTrace: () => traceOpened = true,
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      await tester.tap(find.byKey(const ValueKey('agent-execution-toggle')));
      await tester.pumpAndSettle();
      final traceBtn = find.byKey(const ValueKey('agent-execution-open-trace'));
      expect(traceBtn, findsOneWidget);
      expect(find.text('过程与耗时'), findsOneWidget);
      expect(find.text('查看轨迹瀑布图'), findsNothing);
      await tester.tap(traceBtn);
      await tester.pump();
      expect(traceOpened, isTrue);
    },
  );
}
