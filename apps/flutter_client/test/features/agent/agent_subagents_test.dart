import 'dart:async';
import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:dontskb_client/data/api_client.dart';
import 'package:dontskb_client/features/agent/agent_controller.dart';
import 'package:dontskb_client/features/agent/agent_delegated_tasks.dart';
import 'package:dontskb_client/features/agent/agent_location.dart';
import 'package:dontskb_client/features/agent/agent_protocol.dart';
import 'package:dontskb_client/features/agent/agent_screen.dart';
import 'package:dontskb_client/features/agent/agent_thread_view.dart';
import 'package:dontskb_client/features/agent/agent_ui_kit.dart';
import 'package:dontskb_client/features/agent/agent_workspace.dart';
import 'package:dontskb_client/features/agent/agent_workspace_subagents.dart';
import 'package:dontskb_client/ui/core/ui_core.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

class _DelegatedTestApi extends ApiClient {
  _DelegatedTestApi({
    required this.tasks,
    required this.details,
    this.materials = const {},
  }) : super(origin: Uri.parse('http://localhost'));

  final List<Map<String, dynamic>> tasks;
  final Map<String, FutureOr<Map<String, dynamic>> Function(int? afterStep)>
  details;
  final Map<String, Map<String, dynamic>> materials;
  final events = StreamController<List<int>>.broadcast();

  void emitEvent(AgentEvent event) {
    final frame =
        'event: ${event.kind}\n'
        'data: ${jsonEncode({'schemaVersion': 2, 'eventId': 'e-${event.sequence}', 'conversationId': event.conversationId, 'taskId': event.taskId, 'sequence': event.sequence, 'kind': event.kind, 'payload': event.payload})}\n\n';
    events.add(utf8.encode(frame));
  }

  final detailRequests = <({String taskId, String childId, int? afterStep})>[];
  final cancelRequests = <({String taskId, String childId})>[];
  final materialRequests = <({String taskId, String materialId})>[];
  int sequence = 1;

  Map<String, dynamic> Function(String taskId, String childId)? onCancel;

  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    if (path == '/api/v1/agent/conversations') {
      return [
        {'id': 'conv-1', 'title': '子任务会话', 'updatedAt': '2026-12-04T10:00:00Z'},
      ];
    }
    if (path == '/api/v1/agent/approval-settings') {
      return {'defaultMode': 'default'};
    }
    if (path == '/api/v1/agent/conversations/conv-1/snapshot') {
      return {
        'conversation': {
          'id': 'conv-1',
          'title': '子任务会话',
          'approvalMode': 'default',
        },
        'sequence': sequence,
        'tasks': tasks,
        'messages': [
          {
            'id': 'm-user-1',
            'role': 'user',
            'content': '请并行调研并审阅第 01 篇博客',
            'linkedTaskId': 'task-1',
          },
        ],
        'references': const [],
      };
    }
    if (path == '/api/v1/agent/conversations/conv-1/schedules') {
      return const [];
    }
    if (path == '/api/v1/agent/models') {
      return {'profiles': const [], 'defaultProfileId': null};
    }
    if (path == '/api/v1/agent/conversations/conv-1/model') {
      return {'profileId': null};
    }
    if (path.endsWith('/workspace')) {
      final task = tasks.first;
      return {
        'taskId': task['id'],
        'goalRevision': task['goalRevision'] ?? 1,
        'sandbox': null,
        'outputs': const [],
        'inputAssets': const [],
        'files': const [],
        'commands': const [],
      };
    }
    final delegatedMatch = RegExp(
      r'^/api/v1/agent/tasks/([^/]+)/delegated/([^/]+)$',
    ).firstMatch(path);
    if (delegatedMatch != null) {
      final taskId = Uri.decodeComponent(delegatedMatch.group(1)!);
      final childId = Uri.decodeComponent(delegatedMatch.group(2)!);
      final afterStep = query?['afterStep'] as int?;
      detailRequests.add((
        taskId: taskId,
        childId: childId,
        afterStep: afterStep,
      ));
      final builder = details[childId];
      if (builder == null) {
        throw const ApiException(message: '未找到子任务详情', statusCode: 404);
      }
      return builder(afterStep);
    }
    final materialMatch = RegExp(
      r'^/api/v1/agent/tasks/([^/]+)/materials/([^/]+)$',
    ).firstMatch(path);
    if (materialMatch != null) {
      final taskId = Uri.decodeComponent(materialMatch.group(1)!);
      final materialId = Uri.decodeComponent(materialMatch.group(2)!);
      materialRequests.add((taskId: taskId, materialId: materialId));
      return materials[materialId] ??
          {
            'offset': 0,
            'text': '冻结原文内容',
            'material': {
              'id': materialId,
              'title': '冻结材料',
              'revision': 1,
              'sha256': 'hash-$materialId',
              'characters': 6,
              'readCharacters': 6,
              'byteSize': 18,
            },
          };
    }
    return null;
  }

  @override
  Future<Object?> post(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    final cancelMatch = RegExp(
      r'^/api/v1/agent/tasks/([^/]+)/delegated/([^/]+)/cancel$',
    ).firstMatch(path);
    if (cancelMatch != null) {
      final taskId = Uri.decodeComponent(cancelMatch.group(1)!);
      final childId = Uri.decodeComponent(cancelMatch.group(2)!);
      cancelRequests.add((taskId: taskId, childId: childId));
      if (onCancel case final handler?) {
        return handler(taskId, childId);
      }
      final existing = agentList(tasks.first['delegatedTasks'])
          .firstWhere((item) => item['id'] == childId);
      return {
        ...existing,
        'status': 'cancelled',
        'currentActivity': null,
        'errorCode': 'cancelled_by_user',
        'errorMessage': '已手动停止此子任务。',
      };
    }
    return null;
  }

  @override
  Stream<List<int>> stream(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) => events.stream;
}

List<Map<String, dynamic>> _sampleDelegatedTasks() => [
  {
    'id': 'c-running',
    'goal': '读取《架构演进笔记》全文并抽读参考文档',
    'role': '知识调研',
    'status': 'running',
    'currentActivity': 'read_doc · 第 2/3 页',
    'iterationCount': 4,
    'maxIterations': 12,
    'toolCallCount': 3,
    'traceVersion': 2,
    'durationMs': 34000,
    'startedAt': '2026-12-04T10:00:00Z',
  },
  {
    'id': 'c-failed',
    'goal': '通读《接口设计稿》并对照协议篇 a8',
    'role': '协议对照',
    'status': 'failed',
    'iterationCount': 3,
    'maxIterations': 12,
    'toolCallCount': 2,
    'traceVersion': 4,
    'durationMs': 180000,
    'errorCode': 'timeout',
    'errorMessage': '模型在生成字段差异对照表时等待响应超时。',
    'startedAt': '2026-12-04T10:00:00Z',
    'finishedAt': '2026-12-04T10:03:00Z',
  },
  {
    'id': 'c-done',
    'goal': '以 8 年一线工程视角严格审阅第 01 篇博客',
    'role': '内容审阅',
    'status': 'succeeded',
    'summary': '输出 6 条审阅建议，点击右侧查看全文',
    'iterationCount': 1,
    'maxIterations': 12,
    'toolCallCount': 1,
    'traceVersion': 2,
    'durationMs': 26000,
    'truncated': true,
    'fullResultChars': 1680,
    'startedAt': '2026-12-04T10:00:00Z',
    'finishedAt': '2026-12-04T10:00:26Z',
  },
];

Map<String, dynamic> _sampleParentTask(
  List<Map<String, dynamic>> delegatedTasks,
) => {
  'id': 'task-1',
  'conversationId': 'conv-1',
  'goal': '请并行调研并审阅第 01 篇博客',
  'goalRevision': 1,
  'status': 'running',
  'triggerMessageId': 'm-user-1',
  'delegatedTasks': delegatedTasks,
  'materials': [
    {
      'id': 'mat-1',
      'title': '架构演进笔记',
      'documentId': 'doc-arch',
      'revision': 12,
      'characters': 12000,
    },
    {
      'id': 'mat-2',
      'title': '接口设计稿',
      'documentId': 'doc-api',
      'revision': 9,
      'characters': 6200,
    },
  ],
};

void main() {
  setUp(() => KbMotion.disableContinuousAnimations = true);
  tearDown(() => KbMotion.disableContinuousAnimations = false);

  test('computeDelegatedAfterStep and merge helpers handle running steps', () {
    expect(computeDelegatedAfterStep(const []), 0);
    expect(
      computeDelegatedAfterStep([
        {'stepNo': 1, 'status': 'completed'},
        {'stepNo': 2, 'status': 'completed'},
      ]),
      2,
    );
    expect(
      computeDelegatedAfterStep([
        {'stepNo': 1, 'status': 'completed'},
        {'stepNo': 2, 'status': 'running'},
        {'stepNo': 3, 'status': 'running'},
      ]),
      1,
    );
    expect(
      computeDelegatedAfterStep([
        {'stepNo': 1, 'status': 'running'},
      ]),
      0,
    );

    final merged = mergeDelegatedSteps(
      [
        {'id': 's1', 'stepNo': 1, 'status': 'completed', 'title': 'step1'},
        {'id': 's2', 'stepNo': 2, 'status': 'running', 'title': 'step2'},
      ],
      [
        {'id': 's3', 'stepNo': 3, 'status': 'running', 'title': 'step3'},
        {'id': 's2', 'stepNo': 2, 'status': 'completed', 'title': 'step2-done'},
      ],
    );
    expect(merged.map((s) => s['stepNo']), [1, 2, 3]);
    expect(merged[1]['status'], 'completed');
    expect(merged[1]['title'], 'step2-done');

    final snapshot = AgentSnapshot.fromJson({
      'conversation': {'id': 'conv-1'},
      'sequence': 5,
      'tasks': [
        {
          'id': 't1',
          'conversationId': 'conv-1',
          'goalRevision': 1,
          'status': 'running',
          'delegatedTasks': [
            {'id': 'c1', 'goal': 'g1', 'status': 'running'},
            {'id': 'c2', 'goal': 'g2', 'status': 'succeeded'},
          ],
        },
      ],
    });
    final updated = snapshot.withUpdatedDelegatedTask('t1', {
      'id': 'c1',
      'goal': 'g1',
      'status': 'cancelled',
      'errorCode': 'cancelled_by_user',
    });
    expect(updated.sequence, 5);
    expect(
      agentList(updated.tasks.single['delegatedTasks']).first['status'],
      'cancelled',
    );
    expect(
      agentList(updated.tasks.single['delegatedTasks']).last['status'],
      'succeeded',
    );
  });

  testWidgets(
    'desktop chat cards avoid eager detail fetch, support incremental afterStep on traceVersion bump, sibling switch, and stop polling on close',
    (tester) async {
      tester.view.devicePixelRatio = 1;
      tester.view.physicalSize = const Size(1280, 860);
      addTearDown(tester.view.reset);

      final runningStepsPhase1 = [
        {
          'id': 's1',
          'stepNo': 1,
          'kind': 'thinking',
          'status': 'completed',
          'title': '思考摘要',
          'detailSummary': '先分页读取架构演进笔记全文。',
          'durationMs': 4000,
          'startedAt': '2026-12-04T10:00:01Z',
        },
        {
          'id': 's2',
          'stepNo': 2,
          'kind': 'tool_call',
          'status': 'running',
          'title': 'read_document',
          'detailSummary': '架构演进笔记 · 第 2 页',
          'inputJson': '{"documentId":"doc-arch","offset":12000}',
          'durationMs': null,
          'startedAt': '2026-12-04T10:00:05Z',
        },
      ];
      final runningStepsPhase2 = [
        {
          'id': 's2',
          'stepNo': 2,
          'kind': 'tool_call',
          'status': 'completed',
          'title': 'read_document',
          'detailSummary': '架构演进笔记 · 第 2 页',
          'inputJson': '{"documentId":"doc-arch","offset":12000}',
          'outputPreview': '已读取 12,000 字',
          'materialId': 'mat-1',
          'durationMs': 400,
          'startedAt': '2026-12-04T10:00:05Z',
          'finishedAt': '2026-12-04T10:00:06Z',
        },
        {
          'id': 's3',
          'stepNo': 3,
          'kind': 'tool_call',
          'status': 'completed',
          'title': 'read_document',
          'detailSummary': '性能基线参考 · 第 1 页',
          'outputPreview': '已读取 4,200 字',
          'durationMs': 300,
          'startedAt': '2026-12-04T10:00:06Z',
          'finishedAt': '2026-12-04T10:00:07Z',
        },
      ];
      var runningCallCount = 0;
      final delegated = _sampleDelegatedTasks();
      final api = _DelegatedTestApi(
        tasks: [_sampleParentTask(delegated)],
        details: {
          'c-running': (afterStep) {
            runningCallCount++;
            if (runningCallCount == 1) {
              return {
                'task': delegated[0],
                'context': '父任务背景：重点关注状态同步与容错边界。',
                'steps': runningStepsPhase1,
                'materials': [
                  {
                    'id': 'mat-1',
                    'title': '架构演进笔记',
                    'documentId': 'doc-arch',
                    'revision': 12,
                    'characters': 12000,
                  },
                ],
              };
            }
            if (runningCallCount == 2) {
              return {
                'task': {...delegated[0], 'traceVersion': 3},
                'steps': runningStepsPhase2,
                'materials': [
                  {
                    'id': 'mat-1',
                    'title': '架构演进笔记',
                    'documentId': 'doc-arch',
                    'revision': 12,
                    'characters': 12000,
                  },
                ],
              };
            }
            return {
              'task': {...delegated[0], 'traceVersion': 4},
              'steps': [
                {
                  'id': 's4',
                  'stepNo': 4,
                  'kind': 'tool_call',
                  'status': 'completed',
                  'title': 'search_references',
                  'detailSummary': '检查引用清单',
                  'durationMs': 200,
                  'startedAt': '2026-12-04T10:00:08Z',
                },
              ],
              'materials': const [],
            };
          },
          'c-failed': (_) => {
            'task': delegated[1],
            'context': '核对协议篇 a8 字段定义。',
            'errorDiagnostic': 'errorCode=timeout modelWaitMs=142400',
            'steps': [
              {
                'id': 'fs1',
                'stepNo': 1,
                'kind': 'tool_call',
                'status': 'completed',
                'title': 'read_document',
                'detailSummary': '接口设计稿 · 完整读取',
                'durationMs': 500,
                'startedAt': '2026-12-04T10:00:01Z',
              },
              {
                'id': 'fs2',
                'stepNo': 2,
                'kind': 'error',
                'status': 'failed',
                'title': '模型生成阶段超时',
                'detailSummary': '已安全中止该子任务，其余并行子任务不受影响。',
                'durationMs': 142400,
                'startedAt': '2026-12-04T10:00:37Z',
              },
            ],
            'materials': [
              {
                'id': 'mat-2',
                'title': '接口设计稿',
                'documentId': 'doc-api',
                'revision': 9,
                'characters': 6200,
              },
            ],
          },
        },
      );
      addTearDown(api.events.close);

      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: AgentScreen(
              api: api,
              hideSidebar: true,
              location: agentLocation(
                AgentView.conversation,
                conversation: 'conv-1',
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      // Unified grouped Native panel visible in main chat; ZERO on-demand detail calls yet!
      final chatThread = find.byType(AgentThreadView);
      expect(find.textContaining('子智能体 · 1/3 已完成'), findsOneWidget);
      expect(find.textContaining('1 超时'), findsOneWidget);
      expect(find.text('并行委派'), findsNothing);
      expect(
        find.descendant(of: chatThread, matching: find.text('知识调研')),
        findsOneWidget,
      );
      expect(
        find.descendant(of: chatThread, matching: find.text('协议对照')),
        findsOneWidget,
      );
      expect(
        find.descendant(of: chatThread, matching: find.text('内容审阅')),
        findsOneWidget,
      );
      // Tool ID in live activity is humanized and raw goal/summary stay out of chat rows.
      expect(find.text('读取文章 · 第 2/3 页'), findsOneWidget);
      expect(find.text('↳ read_doc · 第 2/3 页'), findsNothing);
      expect(find.text('4/12 轮 · 34s'), findsOneWidget);
      expect(find.text('3 轮 · 180s'), findsOneWidget);
      expect(find.text('1 轮 · 26s'), findsOneWidget);
      expect(find.text('输出 6 条审阅建议，点击右侧查看全文'), findsNothing);
      expect(find.text('执行超时 · 模型在生成字段差异对照表时等待响应超时。'), findsOneWidget);
      expect(api.detailRequests, isEmpty);

      // Tap running row -> opens docked right workspace pane on subagents tab.
      await tester.tap(find.byKey(const ValueKey('c-running')));
      await tester.pumpAndSettle();

      expect(
        find.byKey(const ValueKey('agent-workspace-pane')),
        findsOneWidget,
      );
      // Right inspector promotes role to 15px semibold primary heading + soft 委派指令 block.
      final roleHeading = tester.widget<Text>(
        find.byKey(const ValueKey('agent-subagent-role-heading')),
      );
      expect(roleHeading.data, '知识调研');
      expect(roleHeading.style?.fontSize, 15);
      expect(roleHeading.style?.fontWeight, FontWeight.w600);
      final goalBlock = find.byKey(const ValueKey('agent-subagent-goal-block'));
      expect(goalBlock, findsOneWidget);
      expect(
        find.descendant(of: goalBlock, matching: find.text('委派指令')),
        findsOneWidget,
      );
      expect(
        find.descendant(
          of: goalBlock,
          matching: find.text('读取《架构演进笔记》全文并抽读参考文档'),
        ),
        findsOneWidget,
      );
      expect(api.detailRequests, hasLength(1));
      expect(api.detailRequests.single.childId, 'c-running');
      expect(api.detailRequests.single.afterStep, isNull);

      // Context is collapsed by default; tapping expands it.
      expect(find.text('父任务背景：重点关注状态同步与容错边界。'), findsNothing);
      await tester.tap(
        find.byKey(const ValueKey('agent-subagent-context-toggle')),
      );
      await tester.pumpAndSettle();
      expect(find.text('父任务背景：重点关注状态同步与容错边界。'), findsOneWidget);

      // Bump traceVersion 2 -> 3 via SSE: step 2 was running, so afterStep == 1.
      final updatedDelegatedV3 = [
        {...delegated[0], 'traceVersion': 3, 'toolCallCount': 4},
        delegated[1],
        delegated[2],
      ];
      api.emitEvent(
        AgentEvent('conv-1', 'task-1', 2, 'task', {
          'task': _sampleParentTask(updatedDelegatedV3),
        }),
      );
      await tester.pumpAndSettle();

      expect(api.detailRequests, hasLength(2));
      expect(api.detailRequests[1].childId, 'c-running');
      expect(api.detailRequests[1].afterStep, 1);
      expect(find.textContaining('性能基线参考 · 第 1 页'), findsOneWidget);

      // Bump traceVersion 3 -> 4 when steps 1..3 are all completed: afterStep == 3.
      final updatedDelegatedV4 = [
        {...delegated[0], 'traceVersion': 4, 'toolCallCount': 5},
        delegated[1],
        delegated[2],
      ];
      api.emitEvent(
        AgentEvent('conv-1', 'task-1', 3, 'task', {
          'task': _sampleParentTask(updatedDelegatedV4),
        }),
      );
      await tester.pumpAndSettle();

      expect(api.detailRequests, hasLength(3));
      expect(api.detailRequests[2].afterStep, 3);
      expect(find.textContaining('检查引用清单'), findsOneWidget);

      // Switch sibling via top batch chip to c-failed -> fetches c-failed once.
      await tester.tap(
        find.byKey(const ValueKey('agent-subagent-chip-c-failed')),
      );
      await tester.pumpAndSettle();
      expect(api.detailRequests, hasLength(4));
      expect(api.detailRequests[3].childId, 'c-failed');
      expect(api.detailRequests[3].afterStep, isNull);

      // Bumping c-running traceVersion while viewing c-failed does NOT fetch c-running!
      final updatedDelegatedV5 = [
        {...delegated[0], 'traceVersion': 5},
        delegated[1],
        delegated[2],
      ];
      api.emitEvent(
        AgentEvent('conv-1', 'task-1', 4, 'task', {
          'task': _sampleParentTask(updatedDelegatedV5),
        }),
      );
      await tester.pumpAndSettle();
      expect(api.detailRequests, hasLength(4));

      // Close workspace pane -> further traceVersion bumps do NOT fetch anything.
      await tester.tap(find.byTooltip('关闭预览'));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('agent-workspace-pane')), findsNothing);

      final updatedDelegatedV6 = [
        {...delegated[0], 'traceVersion': 6},
        {...delegated[1], 'traceVersion': 5},
        delegated[2],
      ];
      api.emitEvent(
        AgentEvent('conv-1', 'task-1', 5, 'task', {
          'task': _sampleParentTask(updatedDelegatedV6),
        }),
      );
      await tester.pumpAndSettle();
      expect(api.detailRequests, hasLength(4));

      await tester.pumpWidget(const SizedBox.shrink());
    },
  );

  testWidgets(
    'single-stop from card and detail updates snapshot immediately; failure diagnostic, draft prefill, and frozen material jump to files tab work',
    (tester) async {
      tester.view.devicePixelRatio = 1;
      tester.view.physicalSize = const Size(1280, 860);
      addTearDown(tester.view.reset);

      final delegated = _sampleDelegatedTasks();
      final api = _DelegatedTestApi(
        tasks: [_sampleParentTask(delegated)],
        details: {
          'c-failed': (_) => {
            'task': delegated[1],
            'errorDiagnostic': 'errorCode=timeout modelWaitMs=142400',
            'steps': [
              {
                'id': 'fs1',
                'stepNo': 1,
                'kind': 'error',
                'status': 'failed',
                'title': '模型生成阶段超时',
                'detailSummary': '已安全中止该子任务。',
                'durationMs': 142400,
                'startedAt': '2026-12-04T10:00:37Z',
              },
            ],
            'materials': [
              {
                'id': 'mat-2',
                'title': '接口设计稿',
                'documentId': 'doc-api',
                'revision': 9,
                'characters': 6200,
              },
            ],
          },
        },
        materials: {
          'mat-2': {
            'offset': 0,
            'text': '接口设计稿冻结正文内容',
            'material': {
              'id': 'mat-2',
              'title': '接口设计稿',
              'revision': 9,
              'sha256': 'hash-mat-2',
              'documentId': 'doc-api',
              'characters': 11,
              'readCharacters': 11,
              'byteSize': 33,
            },
          },
        },
      );
      addTearDown(api.events.close);

      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: AgentScreen(
              api: api,
              hideSidebar: true,
              location: agentLocation(
                AgentView.conversation,
                conversation: 'conv-1',
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      // Inline quick action: 单停 on running card updates immediately without opening pane.
      await tester.tap(
        find.byKey(const ValueKey('agent-delegated-stop-c-running')),
      );
      await tester.pumpAndSettle();

      expect(api.cancelRequests, hasLength(1));
      expect(api.cancelRequests.single.childId, 'c-running');
      expect(find.byKey(const ValueKey('agent-workspace-pane')), findsNothing);
      final stoppedRow = find.byKey(const ValueKey('c-running'));
      expect(
        find.descendant(of: stoppedRow, matching: find.byIcon(LucideIcons.ban)),
        findsOneWidget,
      );
      expect(
        find.descendant(of: stoppedRow, matching: find.text('已手动停止此子任务。')),
        findsOneWidget,
      );

      // Open failed card -> warm diagnostic banner + collapsed tech diagnostic.
      await tester.tap(find.byKey(const ValueKey('c-failed')));
      await tester.pumpAndSettle();

      expect(
        find.byKey(const ValueKey('agent-subagent-diagnostic-banner')),
        findsOneWidget,
      );
      expect(find.text('执行超时（达到 180s 上限）'), findsOneWidget);
      expect(find.textContaining('前期读取的 1 份材料已冻结保留'), findsOneWidget);
      expect(find.textContaining('modelWaitMs=142400'), findsNothing);

      // Expand technical diagnostic.
      await tester.tap(
        find.byKey(const ValueKey('agent-subagent-diagnostic-toggle')),
      );
      await tester.pumpAndSettle();
      expect(find.textContaining('modelWaitMs=142400'), findsOneWidget);

      // Tap "带此目标重新委派" -> prefills composer draft.
      await tester.tap(
        find.byKey(const ValueKey('agent-subagent-redelegate-button')),
      );
      await tester.pumpAndSettle();
      final composer = tester.widget<TextField>(
        find.byWidgetPredicate(
          (w) =>
              w is TextField &&
              (w.decoration?.hintText?.startsWith('向 Agent 提问') ?? false),
        ),
      );
      expect(composer.controller?.text, contains('通读《接口设计稿》并对照协议篇 a8'));

      // Tap frozen material chip -> switches to files tab and opens material preview!
      final materialChip = find.byKey(
        const ValueKey('agent-subagent-material-mat-2'),
      );
      await tester.ensureVisible(materialChip);
      await tester.tap(materialChip);
      await tester.pumpAndSettle();

      expect(api.materialRequests, hasLength(1));
      expect(api.materialRequests.single.materialId, 'mat-2');
      expect(find.text('接口设计稿冻结正文内容'), findsOneWidget);
      // Close material dialog and confirm underlying workspace switched to files tab.
      await tester.tap(find.text('关闭'));
      await tester.pumpAndSettle();
      expect(find.text('参考来源'), findsOneWidget);

      await tester.pumpWidget(const SizedBox.shrink());
    },
  );

  testWidgets(
    'narrow phone layout opens subagent sheet, collapses trace by default when succeeded, copies full markdown, and prefills follow-up',
    (tester) async {
      tester.view.devicePixelRatio = 1;
      tester.view.physicalSize = const Size(390, 844);
      addTearDown(tester.view.reset);

      String? copiedText;
      final messenger =
          TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
      messenger.setMockMethodCallHandler(SystemChannels.platform, (call) async {
        if (call.method == 'Clipboard.setData') {
          copiedText = (call.arguments as Map)['text'] as String?;
        }
        return null;
      });
      addTearDown(
        () => messenger.setMockMethodCallHandler(SystemChannels.platform, null),
      );

      final delegated = _sampleDelegatedTasks();
      const fullMarkdown = '## 审阅结论\n\n结构扎实，但有 **3 处关键硬伤** 需修订。';
      final api = _DelegatedTestApi(
        tasks: [_sampleParentTask(delegated)],
        details: {
          'c-done': (_) => {
            'task': delegated[2],
            'fullOutput': fullMarkdown,
            'outputTruncated': false,
            'steps': [
              {
                'id': 'ds1',
                'stepNo': 1,
                'kind': 'tool_call',
                'status': 'completed',
                'title': 'read_document',
                'detailSummary': '第 01 篇博客草稿',
                'durationMs': 450,
                'startedAt': '2026-12-04T10:00:01Z',
              },
            ],
            'materials': const [],
          },
        },
      );
      addTearDown(api.events.close);

      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: AgentScreen(
              api: api,
              hideSidebar: true,
              location: agentLocation(
                AgentView.conversation,
                conversation: 'conv-1',
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      // Open completed card on narrow 390px viewport -> opens modal sheet.
      final doneCard = find.byKey(const ValueKey('c-done'));
      await tester.ensureVisible(doneCard);
      await tester.tap(doneCard);
      await tester.pumpAndSettle();

      expect(
        find.byKey(const ValueKey('agent-workspace-pane')),
        findsOneWidget,
      );
      expect(find.text('3 / 3'), findsOneWidget);
      // Trace collapsed by default when succeeded with fullOutput.
      expect(find.text('查看执行轨迹（1 步）'), findsOneWidget);
      expect(find.textContaining('第 01 篇博客草稿'), findsNothing);
      // Full markdown output is directly visible.
      expect(find.textContaining('审阅结论', findRichText: true), findsOneWidget);
      expect(find.textContaining('完整正文（1,680 字）'), findsOneWidget);

      // Expand trace toggle -> reveals step.
      await tester.tap(
        find.byKey(const ValueKey('agent-subagent-trace-toggle')),
      );
      await tester.pumpAndSettle();
      expect(find.textContaining('第 01 篇博客草稿'), findsOneWidget);

      // Mobile sticky bottom bar copy markdown button.
      await tester.tap(
        find.byKey(const ValueKey('agent-subagent-mobile-copy-button')),
      );
      await tester.pumpAndSettle();
      expect(copiedText, fullMarkdown);

      // Mobile sticky bottom bar follow-up closes sheet and prefills composer.
      await tester.tap(
        find.byKey(const ValueKey('agent-subagent-mobile-followup-button')),
      );
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('agent-workspace-pane')), findsNothing);
      final composer = tester.widget<TextField>(
        find.byWidgetPredicate(
          (w) =>
              w is TextField &&
              (w.decoration?.hintText?.startsWith('向 Agent 提问') ?? false),
        ),
      );
      expect(composer.controller?.text, contains('内容审阅'));

      // Clean up toast timers cleanly.
      await tester.pump(const Duration(seconds: 4));
      await tester.pumpWidget(const SizedBox.shrink());
    },
  );

  testWidgets(
    'AgentWorkspace subagents tab stops running child from detail bar',
    (tester) async {
      final delegated = _sampleDelegatedTasks();
      final api = _DelegatedTestApi(
        tasks: [_sampleParentTask(delegated)],
        details: {
          'c-running': (_) => {
            'task': delegated[0],
            'steps': const [],
            'materials': const [],
          },
        },
      );
      addTearDown(api.events.close);

      final vm = AgentController(api);
      addTearDown(vm.dispose);
      vm.snapshot = AgentSnapshot.fromJson({
        'conversation': {'id': 'conv-1'},
        'sequence': 1,
        'tasks': [_sampleParentTask(delegated)],
      });

      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: AgentWorkspace(
              api: api,
              controller: vm,
              initialTaskId: 'task-1',
              selection: (
                taskId: 'task-1',
                tab: AgentWorkspaceTab.subagents,
                outputId: null,
                outputVersion: null,
                filePath: null,
                proposalId: null,
                delegatedTaskId: 'c-running',
              ),
              onSelectionChanged: (_) {},
              onReviewProposal: (_) async {},
              onClose: () {},
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      await tester.tap(
        find.byKey(const ValueKey('agent-subagent-stop-button')),
      );
      await tester.pumpAndSettle();

      expect(api.cancelRequests, hasLength(1));
      expect(api.cancelRequests.single.childId, 'c-running');
      expect(find.text('已手动停止此子任务'), findsOneWidget);
      await tester.pumpWidget(const SizedBox.shrink());
    },
  );

  testWidgets(
    'AgentWorkspaceSubagents keeps previous sibling visible while loading and caches visited children per task',
    (tester) async {
      final delegated = _sampleDelegatedTasks();
      final failedGate = Completer<void>();
      final api = _DelegatedTestApi(
        tasks: [_sampleParentTask(delegated)],
        details: {
          'c-running': (_) => {
            'task': delegated[0],
            'steps': [
              {
                'id': 's1',
                'stepNo': 1,
                'kind': 'tool_call',
                'status': 'completed',
                'title': 'read_document',
                'detailSummary': '子任务一已加载轨迹',
                'durationMs': 300,
              },
            ],
            'materials': const [],
          },
          'c-failed': (_) async {
            await failedGate.future;
            return {
              'task': delegated[1],
              'steps': [
                {
                  'id': 'fs1',
                  'stepNo': 1,
                  'kind': 'error',
                  'status': 'failed',
                  'title': '子任务二失败轨迹',
                  'detailSummary': '超时详情',
                  'durationMs': 500,
                },
              ],
              'materials': const [],
            };
          },
        },
      );
      addTearDown(api.events.close);

      final vm = AgentController(api);
      addTearDown(vm.dispose);
      final selectedChild = ValueNotifier<String>('c-running');
      addTearDown(selectedChild.dispose);

      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: ValueListenableBuilder<String>(
              valueListenable: selectedChild,
              builder: (context, childId, _) => AgentWorkspaceSubagents(
                controller: vm,
                taskId: 'task-1',
                delegatedTasks: delegated,
                selectedDelegatedTaskId: childId,
                onOpenMaterial: (_) {},
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.textContaining('子任务一已加载轨迹'), findsOneWidget);
      expect(api.detailRequests, hasLength(1));

      // Switch to c-failed while response is pending -> keeps c-running detail visible (no skeleton wipe).
      selectedChild.value = 'c-failed';
      await tester.pump();
      expect(find.textContaining('子任务一已加载轨迹'), findsOneWidget);
      expect(find.text('正在加载子任务详情…'), findsOneWidget);
      expect(find.byType(KbSkeleton), findsNothing);

      failedGate.complete();
      await tester.pumpAndSettle();
      expect(find.text('子任务二失败轨迹'), findsOneWidget);
      expect(api.detailRequests, hasLength(2));

      // Switching back to c-running hits per-task cache immediately with zero extra fetch.
      selectedChild.value = 'c-running';
      await tester.pump();
      expect(find.textContaining('子任务一已加载轨迹'), findsOneWidget);
      expect(api.detailRequests, hasLength(2));
    },
  );

  test('isomorphic pure helpers sanitize markdown/UUID fragments, resolve human titles, map live activity, compute parallel duration, and format failure/cancel reasons', () {
    // 1. agentDelegatedSanitizeSnippet
    expect(
      agentDelegatedSanitizeSnippet(
        '以下复审基于全文精读第 01 篇《展开一次编码循环：从三十行 while 循环到 Pi》（材料 ID：`88131fac-5918-4...',
      ),
      '以下复审基于全文精读第 01 篇《展开一次编码循环：从三十行 while 循环到 Pi》',
    );
    expect(
      agentDelegatedSanitizeSnippet(
        '## > - 以下以**第一次接触 Pi**视角精读 [第 01 篇](dontskb-material:88131fac-5918-4b72-9c2a-1234567890ab)（材料 ID：`88131fac-5918-4b72-9c2a-1234567890ab`）并使用 `read_document` **',
      ),
      '以下以第一次接触 Pi视角精读 第 01 篇并使用 read_document',
    );
    expect(
      agentDelegatedSanitizeSnippet(
        '![架构图](https://example.com/a.png) 参考 88131fac-5918-4b72-9c2a-1234567890ab · ',
      ),
      '架构图 参考',
    );
    expect(agentDelegatedSanitizeSnippet('   \n\t  '), isNull);
    expect(agentDelegatedSanitizeSnippet(null), isNull);

    // 2. agentDelegatedDisplayTitle
    expect(
      agentDelegatedDisplayTitle({
        'role': '读者视角审阅（第02篇）',
        'goal': '请先用 read_document 通读第 02 篇全文（注意检查 hasMore 续读）',
      }),
      '读者视角审阅（第02篇）',
    );
    expect(
      agentDelegatedDisplayTitle({
        'role': '子任务',
        'goal': '请先用 read_document 通读第 02 篇全文',
      }),
      '通读第 02 篇全文',
    );
    expect(
      agentDelegatedDisplayTitle({
        'role': 'Subagent',
        'goal': '请使用 search_knowledge 核对 **Pi Core** 引用',
      }),
      '核对 Pi Core 引用',
    );
    expect(agentDelegatedDisplayTitle({'role': '', 'goal': ''}), '子任务');

    // 3. agentDelegatedLiveActivity
    expect(
      agentDelegatedLiveActivity({
        'currentActivity': 'read_doc · 第 2/3 页',
      }),
      '读取文章 · 第 2/3 页',
    );
    expect(
      agentDelegatedLiveActivity({
        'currentActivity': 'search: Pi Agent',
      }),
      '搜索知识库 · Pi Agent',
    );
    expect(
      agentDelegatedLiveActivity({'currentActivity': 'web_search'}),
      '网页搜索',
    );
    expect(
      agentDelegatedLiveActivity({'currentActivity': null, 'toolCallCount': 3}),
      '已调用 3 次工具…',
    );
    expect(agentDelegatedLiveActivity({'currentActivity': '  '}), '正在执行…');

    // 4. agentDelegatedBatchDurationMs (parallel wall-clock span, NEVER sum)
    expect(
      agentDelegatedBatchDurationMs([
        {
          'status': 'succeeded',
          'startedAt': '2026-12-04T10:00:00Z',
          'finishedAt': '2026-12-04T10:03:36Z',
          'durationMs': 216000,
        },
        {
          'status': 'succeeded',
          'startedAt': '2026-12-04T10:00:00Z',
          'finishedAt': '2026-12-04T10:01:56Z',
          'durationMs': 116000,
        },
      ]),
      216000,
    );
    expect(
      agentDelegatedBatchDurationMs([
        {'status': 'succeeded', 'durationMs': 216000},
        {'status': 'succeeded', 'durationMs': 116000},
      ]),
      216000,
    );
    expect(
      agentDelegatedBatchDurationMs([
        {'status': 'running', 'startedAt': '2026-12-04T10:00:00Z'},
      ], nowMs: DateTime.parse('2026-12-04T10:00:48Z').millisecondsSinceEpoch),
      48000,
    );

    // 5. Failure & cancel reasons
    expect(
      agentDelegatedFailureReason({
        'status': 'failed',
        'errorCode': 'timeout',
        'errorMessage': '已保留前 2 份冻结材料',
      }),
      '执行超时 · 已保留前 2 份冻结材料',
    );
    expect(
      agentDelegatedFailureReason({
        'status': 'failed',
        'errorCode': 'timeout',
        'errorMessage': '执行超时，已保留材料',
      }),
      '执行超时，已保留材料',
    );
    expect(
      agentDelegatedFailureReason({
        'status': 'failed',
        'errorCode': 'max_iterations',
        'maxIterations': 12,
      }),
      '已达到 12 轮迭代上限',
    );
    expect(
      agentDelegatedCancelReason({
        'status': 'cancelled',
        'errorCode': 'parent_cancelled',
      }),
      '父任务已停止，此子任务随之结束',
    );
    expect(
      agentDelegatedCancelReason({
        'status': 'cancelled',
        'errorCode': 'cancelled_by_user',
      }),
      '已手动停止',
    );
  });

  testWidgets(
    'AgentDelegatedTasks collapses all-succeeded batch to 1 quiet row, expands to unified blur-free KbGlassPanel, preserves manual state across SSE updates, and auto-expands on selection or task change',
    (tester) async {
      final allDoneTasks = <Map<String, dynamic>>[
        {
          'id': 'c-1',
          'role': '读者视角审阅（第02篇）',
          'goal': '请先用 read_document 通读第 02 篇全文',
          'status': 'succeeded',
          'summary': '以下以**第一次接触 Pi**视角（材料 ID：`88131fac-5918-4...',
          'iterationCount': 7,
          'maxIterations': 12,
          'durationMs': 216000,
          'startedAt': '2026-12-04T10:00:00Z',
          'finishedAt': '2026-12-04T10:03:36Z',
        },
        {
          'id': 'c-2',
          'role': '连载读者复审（第01篇与衔接）',
          'goal': '请先用 read_document 精读第 01 篇',
          'status': 'succeeded',
          'summary': '复审结论 **重点**',
          'iterationCount': 4,
          'maxIterations': 12,
          'durationMs': 116000,
          'startedAt': '2026-12-04T10:00:00Z',
          'finishedAt': '2026-12-04T10:01:56Z',
        },
      ];

      final state =
          ValueNotifier<
            ({
              String taskId,
              List<Map<String, dynamic>> tasks,
              String? selected,
            })
          >((taskId: 'task-a', tasks: allDoneTasks, selected: null));
      addTearDown(state.dispose);
      final inspected = <String>[];

      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: SingleChildScrollView(
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: ValueListenableBuilder(
                  valueListenable: state,
                  builder: (context, current, _) => AgentDelegatedTasks(
                    taskId: current.taskId,
                    tasks: current.tasks,
                    selectedTaskId: current.selected,
                    onSelect: inspected.add,
                  ),
                ),
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      // Default collapsed quiet line: parallel wall-clock 216s (NOT 332s), zero panel/rows/raw goal.
      expect(
        find.text('2 个子智能体已完成 · 读者视角审阅（第02篇）、连载读者复审（第01篇与衔接）'),
        findsOneWidget,
      );
      expect(find.text('216s'), findsOneWidget);
      expect(find.text('332s'), findsNothing);
      expect(
        find.byKey(const ValueKey('agent-delegated-group-panel')),
        findsNothing,
      );
      expect(find.byKey(const ValueKey('c-1')), findsNothing);
      expect(find.textContaining('read_document'), findsNothing);
      expect(find.byType(BackdropFilter), findsNothing);

      // Tap quiet summary -> expands unified blur-free KbGlassPanel with 40px inset Divider.
      await tester.tap(find.byKey(const ValueKey('agent-delegated-toggle')));
      await tester.pumpAndSettle();

      final panelFinder = find.byKey(
        const ValueKey('agent-delegated-group-panel'),
      );
      expect(panelFinder, findsOneWidget);
      final panel = tester.widget<KbGlassPanel>(panelFinder);
      expect(panel.enableBlur, isFalse);
      expect(find.byType(BackdropFilter), findsNothing);

      final divider = tester.widget<Divider>(find.byType(Divider));
      expect(divider.indent, 40);
      expect(divider.thickness, 0.5);

      // Bare icons (zero Bot icon), single-line succeeded rows (no /12, no raw markdown summary), single ChevronRight.
      expect(find.byIcon(LucideIcons.bot), findsNothing);
      expect(find.byIcon(LucideIcons.check), findsNWidgets(2));
      expect(find.byIcon(LucideIcons.chevronRight), findsNWidgets(2));
      expect(
        find.byKey(const ValueKey('agent-delegated-expand-c-1')),
        findsNothing,
      );
      expect(
        find.byKey(const ValueKey('agent-delegated-inline-rail-c-1')),
        findsNothing,
      );
      expect(find.text('7 轮 · 216s'), findsOneWidget);
      expect(find.textContaining('7/12'), findsNothing);
      expect(find.textContaining('第一次接触 Pi'), findsNothing);
      expect(find.textContaining('复审结论'), findsNothing);

      // SSE metadata update does NOT clobber manualOpen = true.
      state.value = (
        taskId: 'task-a',
        tasks: [
          {...allDoneTasks[0], 'traceVersion': 9},
          allDoneTasks[1],
        ],
        selected: null,
      );
      await tester.pumpAndSettle();
      expect(panelFinder, findsOneWidget);

      // Tap row opens right inspector via onSelect.
      await tester.tap(find.byKey(const ValueKey('c-1')));
      await tester.pump();
      expect(inspected, <String>['c-1']);

      // Collapse manually, then trigger selection from overview (false -> true): auto-expands!
      await tester.tap(find.byKey(const ValueKey('agent-delegated-toggle')));
      await tester.pumpAndSettle();
      expect(panelFinder, findsNothing);

      state.value = (taskId: 'task-a', tasks: allDoneTasks, selected: 'c-2');
      await tester.pumpAndSettle();
      expect(panelFinder, findsOneWidget);

      // Clearing selection returns to auto-collapsed quiet line.
      state.value = (taskId: 'task-a', tasks: allDoneTasks, selected: null);
      await tester.pumpAndSettle();
      expect(panelFinder, findsNothing);

      // Manually expand on task-a, then switch taskId -> resets manualOpen to auto-collapsed!
      await tester.tap(find.byKey(const ValueKey('agent-delegated-toggle')));
      await tester.pumpAndSettle();
      expect(panelFinder, findsOneWidget);

      state.value = (taskId: 'task-b', tasks: allDoneTasks, selected: null);
      await tester.pumpAndSettle();
      expect(panelFinder, findsNothing);

      // Transition allSucceeded true -> false auto-expands immediately even after manual collapse.
      state.value = (
        taskId: 'task-b',
        tasks: [
          ...allDoneTasks,
          {
            'id': 'c-3',
            'role': '补充检索',
            'goal': '检索补充证据',
            'status': 'running',
            'currentActivity': 'search · Pi',
            'iterationCount': 1,
            'maxIterations': 8,
            'durationMs': 5000,
          },
        ],
        selected: null,
      );
      await tester.pumpAndSettle();
      expect(panelFinder, findsOneWidget);
      expect(find.byType(KbTextShimmer), findsOneWidget);
      expect(find.text('搜索知识库 · Pi'), findsOneWidget);

      // Transition running -> all succeeded smoothly collapses back to quiet summary line.
      state.value = (
        taskId: 'task-b',
        tasks: [
          ...allDoneTasks,
          {
            'id': 'c-3',
            'role': '补充检索',
            'goal': '检索补充证据',
            'status': 'succeeded',
            'iterationCount': 2,
            'maxIterations': 8,
            'durationMs': 12000,
            'startedAt': '2026-12-04T10:00:00Z',
            'finishedAt': '2026-12-04T10:00:12Z',
          },
        ],
        selected: null,
      );
      await tester.pumpAndSettle();
      expect(panelFinder, findsNothing);
      expect(
        find.text('3 个子智能体已完成 · 读者视角审阅（第02篇）、连载读者复审（第01篇与衔接） 等'),
        findsOneWidget,
      );
    },
  );

  testWidgets(
    'AgentDelegatedTasks enforces #115 compact button width, isolates stop/retry taps from row selection, and hides iterations on narrow <340px width with zero overflow',
    (tester) async {
      final selected = <String>[];
      final cancelled = <String>[];
      final retried = <String>[];
      final mixedTasks = _sampleDelegatedTasks();

      // 1. Wide 640px desktop container: #115 guard ensures compact quick action widths.
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: SizedBox(
              width: 640,
              child: AgentDelegatedTasks(
                taskId: 'task-wide',
                tasks: mixedTasks,
                onSelect: selected.add,
                onCancel: cancelled.add,
                onRetry: (task) => retried.add('${task['id']}'),
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      final stopFinder = find.byKey(
        const ValueKey('agent-delegated-stop-c-running'),
      );
      final retryFinder = find.byKey(
        const ValueKey('agent-delegated-retry-c-failed'),
      );
      expect(stopFinder, findsOneWidget);
      expect(retryFinder, findsOneWidget);
      expect(tester.getSize(stopFinder).width, lessThan(100));
      expect(tester.getSize(retryFinder).width, lessThan(100));

      // Tapping 单停 / 重试 must NOT fire onSelect.
      await tester.tap(stopFinder);
      await tester.tap(retryFinder);
      await tester.pump();
      expect(cancelled, <String>['c-running']);
      expect(retried, <String>['c-failed']);
      expect(selected, isEmpty);

      // Tapping row itself fires onSelect.
      await tester.tap(find.byKey(const ValueKey('c-done')));
      await tester.pump();
      expect(selected, <String>['c-done']);

      // 2. Narrow <340px container (308px): hides iteration counts and stays overflow-free.
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: SizedBox(
              width: 308,
              child: AgentDelegatedTasks(
                taskId: 'task-narrow',
                tasks: mixedTasks,
                onSelect: (_) {},
                onCancel: (_) {},
                onRetry: (_) {},
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);
      expect(find.textContaining('4/12 轮'), findsNothing);
      expect(find.textContaining('3 轮'), findsNothing);
      expect(find.text('34s'), findsOneWidget);
      expect(find.text('180s'), findsOneWidget);
      expect(find.text('26s'), findsOneWidget);
      expect(find.byType(BackdropFilter), findsNothing);
    },
  );
}
