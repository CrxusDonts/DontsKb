import 'package:dontskb_client/app/workspace_theme.dart';
import 'package:dontskb_client/data/api_client.dart';
import 'package:dontskb_client/features/agent/agent_compaction_status.dart';
import 'package:dontskb_client/features/agent/agent_context_meter.dart';
import 'package:dontskb_client/features/agent/agent_controller.dart';
import 'package:dontskb_client/features/agent/agent_protocol.dart';
import 'package:dontskb_client/features/agent/agent_run_turn.dart';
import 'package:dontskb_client/features/agent/agent_task_execution.dart';
import 'package:dontskb_client/ui/core/ui_core.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

class _StubApi extends ApiClient {
  _StubApi() : super(origin: Uri.parse('http://localhost'));

  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    dynamic cancelToken,
  }) async {
    if (path.endsWith('/execution-items')) {
      return {'items': const <Map<String, dynamic>>[], 'nextCursor': null};
    }
    return const <String, dynamic>{};
  }
}

Widget _wrapApp(Widget child, {bool disableAnimations = false}) =>
    buildWorkspaceShadApp(
      themeMode: ThemeMode.light,
      appBuilder: (_) => MaterialApp(
        theme: workspaceTheme(Brightness.light),
        builder: (context, inner) => MediaQuery(
          data: MediaQuery.of(
            context,
          ).copyWith(disableAnimations: disableAnimations),
          child: inner!,
        ),
        home: Scaffold(
          body: Align(
            alignment: Alignment.bottomRight,
            child: Padding(padding: const EdgeInsets.all(24), child: child),
          ),
        ),
      ),
    );

Map<String, dynamic> _usageMap({
  required int usedTokens,
  int meterMaxTokens = 200000,
}) => {
  'usedTokens': usedTokens,
  'meterMaxTokens': meterMaxTokens,
  'hardWindowTokens': 1000000,
  'triggerTokens': 160000,
  'reservedOutputTokens': 16384,
  'windowSource': 'inferred',
  'estimationMode': 'exact',
  'modelName': 'gemini-4-neon',
  'historyTurns': 8,
  'historyOmitted': 0,
  'compactableTurns': 8,
  'canCompact': true,
  'compactDisabledReason': null,
  'breakdown': {
    'systemAndTools': 2800,
    'compactionSummary': 1400,
    'history': usedTokens - 4200,
    'workingSet': 0,
    'currentTask': 0,
  },
  'lastCompaction': null,
};

AgentRunView _buildRunView({
  required ApiClient api,
  required AgentController controller,
  required Map<String, dynamic> task,
  VoidCallback? onOpenTrace,
}) => AgentRunView(
  api: api,
  controller: controller,
  task: task,
  canEditQueuedGoal: false,
  canChooseSendMode: true,
  standaloneMode: true,
  workflowProgress: null,
  workflowRecovery: const <Widget>[],
  completedAnswerActions: null,
  onOpenWorkspace: () {},
  onOpenWorkspaceFile: (_) {},
  onOpenWorkspaceOutput: (_) {},
  onLoadHistory: () {},
  onEditQueuedGoal: () {},
  onCancelTask: () {},
  onResumeTask: () {},
  onShowProposal: (_) {},
  onShowMaterial: (_) {},
  onOpenTrace: onOpenTrace,
);

void main() {
  group('autocompact derivation helpers', () {
    test('detects running autocompact via currentAction or liveExecutionItems', () {
      expect(
        isAgentTaskAutoCompacting({
          'id': 't-1',
          'status': 'running',
          'currentAction': 'context_compaction',
        }),
        isTrue,
      );
      expect(
        isAgentTaskAutoCompacting({
          'id': 't-1',
          'status': 'running',
          'liveExecutionItems': [
            {
              'id': 'item-1',
              'kind': 'compaction',
              'status': 'running',
            },
          ],
        }),
        isTrue,
      );
      expect(
        isAgentTaskAutoCompacting({
          'id': 't-1',
          'status': 'running',
          'liveExecutionItems': [
            {
              'id': 'item-1',
              'kind': 'tool',
              'name': 'context_compaction',
              'status': 'running',
            },
          ],
        }),
        isTrue,
      );
      expect(
        isAgentTaskAutoCompacting({
          'id': 't-1',
          'status': 'completed',
          'currentAction': 'context_compaction',
        }),
        isFalse,
      );
      expect(
        isAgentTaskAutoCompacting({
          'id': 't-1',
          'status': 'running',
          'liveExecutionItems': [
            {
              'id': 'item-1',
              'kind': 'compaction',
              'name': 'context_compaction',
              'status': 'completed',
              'preview': '释放约 42k tokens · 压缩 6 轮',
            },
          ],
        }),
        isFalse,
      );
    });

    test('extracts completed compactions and formats pill copy', () {
      final completed = extractCompletedAgentCompactions({
        'id': 't-1',
        'status': 'completed',
        'liveExecutionItems': [
          {
            'id': 'item-read',
            'kind': 'tool',
            'name': 'read_doc',
            'status': 'completed',
          },
          {
            'id': 'item-cmp-1',
            'kind': 'compaction',
            'name': 'context_compaction',
            'status': 'completed',
            'preview': '释放约 42k tokens · 压缩 6 轮',
          },
        ],
      });
      expect(completed, hasLength(1));
      expect(
        formatAgentCompletedCompactionLabel(completed),
        '已自动压缩上下文 · 释放约 42k tokens · 压缩 6 轮',
      );
      expect(
        formatAgentCompletedCompactionLabel([
          {
            'id': 'item-cmp-2',
            'kind': 'compaction',
            'status': 'completed',
          },
        ]),
        '已自动压缩上下文',
      );
    });
  });

  group('AgentContextMeter smooth ring motion & autoCompacting state', () {
    testWidgets(
      'smoothly sweeps progress ring when usage drops after compaction and respects disableAnimations',
      (tester) async {
        KbMotion.disableContinuousAnimations = true;
        addTearDown(() => KbMotion.disableContinuousAnimations = false);
        tester.view.devicePixelRatio = 1;
        tester.view.physicalSize = const Size(1280, 900);
        addTearDown(tester.view.resetDevicePixelRatio);
        addTearDown(tester.view.resetPhysicalSize);

        AgentContextMeterRingPainter readRingPainter() {
          final customPaint = tester.widget<CustomPaint>(
            find.byKey(const ValueKey('agent-context-meter-ring')),
          );
          return customPaint.painter! as AgentContextMeterRingPainter;
        }

        final highSnap = AgentSnapshot(
          {'id': 'conv-1', 'title': '压缩动效'},
          const [],
          1,
          contextUsage: _usageMap(usedTokens: 156000), // 78%
        );
        final lowSnap = AgentSnapshot(
          {'id': 'conv-1', 'title': '压缩动效'},
          const [],
          2,
          contextUsage: _usageMap(usedTokens: 28000), // 14%
        );

        await tester.pumpWidget(
          _wrapApp(AgentContextMeter(snapshot: highSnap)),
        );
        await tester.pumpAndSettle();
        expect(readRingPainter().pct, closeTo(0.78, 0.001));

        // Trigger drop from 78% -> 14% and verify intermediate sweep at 150ms.
        await tester.pumpWidget(_wrapApp(AgentContextMeter(snapshot: lowSnap)));
        await tester.pump(const Duration(milliseconds: 120));
        final midPct = readRingPainter().pct;
        expect(midPct, lessThan(0.78));
        expect(midPct, greaterThan(0.14));

        await tester.pumpAndSettle();
        expect(readRingPainter().pct, closeTo(0.14, 0.001));

        // With disableAnimations: true, jumps immediately without intermediate frames.
        await tester.pumpWidget(
          _wrapApp(
            AgentContextMeter(snapshot: highSnap),
            disableAnimations: true,
          ),
        );
        await tester.pump();
        expect(readRingPainter().pct, closeTo(0.78, 0.001));
      },
    );

    testWidgets(
      'displays autoCompacting tooltip, spinner, and panel status distinct from manual compacting',
      (tester) async {
        KbMotion.disableContinuousAnimations = true;
        addTearDown(() => KbMotion.disableContinuousAnimations = false);
        tester.view.devicePixelRatio = 1;
        tester.view.physicalSize = const Size(1280, 900);
        addTearDown(tester.view.resetDevicePixelRatio);
        addTearDown(tester.view.resetPhysicalSize);

        final autoCompactSnap = AgentSnapshot(
          {'id': 'conv-1', 'title': '自动压缩测试'},
          const [
            {
              'id': 'task-1',
              'status': 'running',
              'goalRevision': 1,
              'currentAction': 'context_compaction',
            },
          ],
          1,
          contextUsage: _usageMap(usedTokens: 164000),
        );

        await tester.pumpWidget(
          _wrapApp(
            AgentContextMeter(
              snapshot: autoCompactSnap,
              onPrefillCompact: () {},
            ),
          ),
        );
        await tester.pumpAndSettle();

        // Trigger shows spinner & distinct auto-compacting tooltip.
        expect(
          find.byKey(const ValueKey('agent-context-meter-spinner')),
          findsOneWidget,
        );
        expect(
          find.byKey(const ValueKey('agent-context-meter-ring')),
          findsNothing,
        );
        final tooltipFinder = find.ancestor(
          of: find.byKey(const ValueKey('agent-context-meter-button')),
          matching: find.byType(Tooltip),
        );
        expect(
          tester.widget<Tooltip>(tooltipFinder).message,
          '正在自动压缩上下文…',
        );

        // Open popover -> shows '正在自动压缩上下文…' status row.
        await tester.tap(
          find.byKey(const ValueKey('agent-context-meter-button')),
        );
        await tester.pumpAndSettle();
        expect(find.text('正在自动压缩上下文…'), findsOneWidget);

        // Close popover and verify manual compacting still uses '正在压缩上下文…' / '正在压缩较早上下文…'.
        await tester.tap(
          find.byKey(const ValueKey('agent-context-meter-button')),
        );
        await tester.pumpAndSettle();

        final idleSnap = AgentSnapshot(
          {'id': 'conv-1', 'title': '手动压缩测试'},
          const [],
          2,
          contextUsage: _usageMap(usedTokens: 164000),
        );
        await tester.pumpWidget(
          _wrapApp(
            AgentContextMeter(
              snapshot: idleSnap,
              compacting: true,
              onPrefillCompact: () {},
            ),
          ),
        );
        await tester.pumpAndSettle();
        expect(
          tester.widget<Tooltip>(tooltipFinder).message,
          '正在压缩上下文…',
        );
        await tester.tap(
          find.byKey(const ValueKey('agent-context-meter-button')),
        );
        await tester.pumpAndSettle();
        expect(find.text('正在压缩较早上下文…'), findsOneWidget);
      },
    );
  });

  group('Task card live auto-compacting status & completed compaction pill', () {
    testWidgets(
      'shows calm live indicator on running task with currentAction == context_compaction and transitions to clickable completed pill',
      (tester) async {
        KbMotion.disableContinuousAnimations = true;
        addTearDown(() => KbMotion.disableContinuousAnimations = false);
        tester.view.devicePixelRatio = 1;
        tester.view.physicalSize = const Size(1280, 900);
        addTearDown(tester.view.resetDevicePixelRatio);
        addTearDown(tester.view.resetPhysicalSize);

        final api = _StubApi();
        final controller = AgentController(api);
        addTearDown(controller.dispose);
        var openTraceCount = 0;

        // 1. Running task with currentAction == 'context_compaction'
        final runningTaskByAction = <String, dynamic>{
          'id': 'task-1',
          'status': 'running',
          'goalRevision': 1,
          'currentAction': 'context_compaction',
        };
        await tester.pumpWidget(
          _wrapApp(
            SingleChildScrollView(
              child: _buildRunView(
                api: api,
                controller: controller,
                task: runningTaskByAction,
                onOpenTrace: () => openTraceCount++,
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();

        expect(
          find.byKey(const ValueKey('agent-autocompact-live-status')),
          findsOneWidget,
        );
        expect(find.text('正在自动压缩上下文…'), findsOneWidget);
        expect(find.byIcon(LucideIcons.sparkles), findsOneWidget);
        expect(find.byType(KbSpinner), findsOneWidget);
        expect(
          find.byKey(const ValueKey('agent-compaction-completed-pill')),
          findsNothing,
        );

        // 2. Running task with a running compaction item in liveExecutionItems
        final runningTaskByItem = <String, dynamic>{
          'id': 'task-1',
          'status': 'running',
          'goalRevision': 1,
          'liveExecutionItems': [
            {
              'id': 'cmp-item-1',
              'taskId': 'task-1',
              'revision': 1,
              'kind': 'compaction',
              'name': 'context_compaction',
              'status': 'running',
              'startedAt': '2026-12-09T10:00:00Z',
            },
          ],
        };
        await tester.pumpWidget(
          _wrapApp(
            SingleChildScrollView(
              child: _buildRunView(
                api: api,
                controller: controller,
                task: runningTaskByItem,
                onOpenTrace: () => openTraceCount++,
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();

        expect(
          find.byKey(const ValueKey('agent-autocompact-live-status')),
          findsOneWidget,
        );
        expect(find.text('正在自动压缩上下文'), findsOneWidget);

        // 3. Compaction finishes -> calm live status transitions to quiet clickable pill
        final completedTask = <String, dynamic>{
          'id': 'task-1',
          'status': 'completed',
          'goalRevision': 1,
          'answer': '已完成分析。',
          'liveExecutionItems': [
            {
              'id': 'cmp-item-1',
              'taskId': 'task-1',
              'revision': 2,
              'kind': 'compaction',
              'name': 'context_compaction',
              'status': 'completed',
              'preview': '释放约 42k tokens · 压缩 6 轮',
              'startedAt': '2026-12-09T10:00:00Z',
            },
          ],
        };
        await tester.pumpWidget(
          _wrapApp(
            SingleChildScrollView(
              child: _buildRunView(
                api: api,
                controller: controller,
                task: completedTask,
                onOpenTrace: () => openTraceCount++,
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();

        expect(
          find.byKey(const ValueKey('agent-autocompact-live-status')),
          findsNothing,
        );
        final pillFinder = find.byKey(
          const ValueKey('agent-compaction-completed-pill'),
        );
        expect(pillFinder, findsOneWidget);
        expect(
          find.text('已自动压缩上下文 · 释放约 42k tokens · 压缩 6 轮'),
          findsOneWidget,
        );

        await tester.tap(pillFinder);
        await tester.pumpAndSettle();
        expect(openTraceCount, 1);
      },
    );

    testWidgets(
      'renders running compaction step cleanly inside AgentTaskExecution',
      (tester) async {
        KbMotion.disableContinuousAnimations = true;
        addTearDown(() => KbMotion.disableContinuousAnimations = false);

        final api = _StubApi();
        final task = <String, dynamic>{
          'id': 'task-1',
          'status': 'running',
          'goalRevision': 1,
          'liveExecutionItems': [
            {
              'id': 'cmp-live-1',
              'taskId': 'task-1',
              'revision': 1,
              'kind': 'compaction',
              'name': 'context_compaction',
              'status': 'running',
              'startedAt': '2026-12-09T10:00:00Z',
            },
          ],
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

        expect(find.text('正在自动压缩上下文'), findsOneWidget);
        expect(find.text('正在自动压缩上下文…'), findsOneWidget);
        expect(find.text('已自动压缩较早上下文'), findsNothing);
      },
    );
  });
}
