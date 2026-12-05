// Shares Flutter Material primitives with widget tests.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import 'package:dontskb_client/app/workspace_theme.dart';
import 'package:dontskb_client/features/agent/agent_overview_hub.dart';
import 'package:dontskb_client/features/agent/agent_overview_summary.dart';
import 'package:dontskb_client/ui/core/ui_core.dart';

Widget _wrap(Widget child, {Brightness brightness = Brightness.light}) =>
    buildWorkspaceShadApp(
      themeMode: brightness == Brightness.dark
          ? ThemeMode.dark
          : ThemeMode.light,
      appBuilder: (_) => MaterialApp(
        theme: workspaceTheme(brightness),
        home: Scaffold(
          body: Align(
            alignment: Alignment.topRight,
            child: Padding(padding: const EdgeInsets.all(16), child: child),
          ),
        ),
      ),
    );

List<Map<String, dynamic>> _sampleTasks() => <Map<String, dynamic>>[
  {
    'id': 't-removed',
    'status': 'cancelled',
    'queueDisposition': 'removed',
    'toolCalls': 99,
    'activeMillis': 99000,
    'proposals': [
      {'id': 'p-ignored', 'kind': 'document_edit', 'status': 'pending'},
    ],
  },
  {
    'id': 't-applied-queue',
    'status': 'completed',
    'queueDisposition': 'applied',
    'toolCalls': 88,
    'activeMillis': 88000,
  },
  {
    'id': 't1',
    'status': 'completed',
    'goal': '第一轮研究与自动编辑',
    'toolCalls': 6,
    'activeMillis': 12300,
    'proposals': [
      {
        'id': 'p-auto-1',
        'kind': 'document_edit',
        'status': 'applied',
        'autoApproved': true,
        'targetId': 'doc-1',
        'baseRevision': 1,
        'summary': '润色引言',
      },
      {
        'id': 'p-applied-manual',
        'kind': 'document_create',
        'status': 'applied',
        'autoApproved': false,
        'targetId': 'doc-2',
        'summary': '新建附注',
      },
    ],
    'workspaceOutputs': [
      {
        'id': 'out-1',
        'relativePath': 'outputs/report.md',
        'role': 'output',
        'sourceKind': 'explicit',
      },
    ],
    'materials': [
      {'id': 'mat-1', 'title': '材料一'},
      {'id': 'mat-2', 'title': '材料二'},
    ],
    'sandbox': {'status': 'stopped', 'executionStatus': 'completed'},
    'delegatedTasks': [
      {
        'id': 'sub-old-done',
        'role': '资料检索',
        'goal': '检索历史资料',
        'status': 'succeeded',
        'durationMs': 14000,
      },
      {
        'id': 'sub-old-timeout',
        'role': '深度检索',
        'goal': '检索历史文章引用',
        'status': 'failed',
        'errorCode': 'timeout',
        'durationMs': 180000,
      },
    ],
  },
  {
    'id': 't2',
    'status': 'running',
    'goal': '第二轮并行审阅',
    'toolCalls': 4,
    'executionUsage': {'toolAttempts': 12},
    'activeMillis': 30000,
    'proposals': [
      {
        'id': 'p-pending-doc',
        'kind': 'document_edit',
        'status': 'pending',
        'targetId': 'doc-1',
        'summary': '更新结语',
      },
      {
        'id': 'p-pending-input',
        'kind': 'user_input',
        'status': 'pending',
        'summary': '确认受众定位',
      },
    ],
    'inputAssets': [
      {'assetId': 'in-1', 'fileName': 'notes.txt'},
    ],
    'materials': [
      // Duplicate mat-1 across tasks should deduplicate by id.
      {'id': 'mat-1', 'title': '材料一'},
    ],
    'delegatedTasks': [
      {
        'id': 'sub-new-cancelled',
        'role': '结构审阅',
        'goal': '检查第 02 篇衔接',
        'status': 'cancelled',
      },
      {
        'id': 'sub-new-running',
        'role': '知识调研',
        'goal': '梳理 Pi Agent Core 架构',
        'status': 'running',
        'iterationCount': 2,
        'maxIterations': 8,
        'durationMs': 9000,
      },
    ],
  },
];

void main() {
  setUp(() => KbMotion.disableContinuousAnimations = true);
  tearDown(() => KbMotion.disableContinuousAnimations = false);

  test('AgentOverviewSummary aggregates across tasks, excludes removed/applied queue items, handles historical sandbox, timeout classification, and stable subagent ordering', () {
    final summary = AgentOverviewSummary.fromTasks(
      _sampleTasks(),
      approvalMode: 'bypass',
      schedulesCount: 2,
    );

    expect(summary.activeTaskCount, 2);
    expect(summary.approvalMode, 'bypass');
    expect(summary.schedulesCount, 2);

    // Reviews & Changes
    expect(summary.pendingDocCount, 1);
    expect(summary.autoAppliedDocCount, 1);
    expect(summary.appliedDocCount, 1);
    expect(summary.totalDocCount, 3);
    expect(summary.pendingOtherCount, 1);
    expect(summary.reviewTarget?.taskId, 't2');
    expect(summary.reviewTarget?.proposalId, 'p-pending-doc');
    expect(summary.pendingOtherTarget?.taskId, 't2');
    expect(summary.pendingOtherTarget?.proposalId, 'p-pending-input');

    // Outputs & Files
    expect(summary.deliverablesCount, 1);
    // 1 inputAsset + 2 unique materials (mat-1 deduped across t1/t2 + mat-2)
    expect(summary.otherFilesCount, 3);
    expect(summary.hasActiveSandbox, isTrue);
    expect(summary.outputsOrFilesTargetTaskId, 't1');
    expect(summary.outputsOrFilesOpensOutputs, isTrue);

    // Historical sandbox with unloaded commands stays enabled and shows 点击查看!
    expect(summary.commandCount, 0);
    expect(summary.runningCommandCount, 0);
    expect(summary.hasSandboxTerminal, isTrue);
    expect(summary.hasTerminal, isTrue);
    expect(summary.terminalTargetTaskId, 't1');
    expect(summary.terminalTrailingLabel, '点击查看');

    // Execution trace uses executionUsage.toolAttempts when present (6 + 12 = 18)
    expect(summary.totalToolCalls, 18);
    expect(summary.totalActiveMillis, 42300);
    expect(summary.hasRunningTask, isTrue);
    expect(summary.traceTargetTaskId, 't2');

    // Subagents: running first, then newest task (t2) before older task (t1), preserving order within task.
    expect(summary.subagents.map((e) => e.childId).toList(), <String>[
      'sub-new-running',
      'sub-new-cancelled',
      'sub-old-done',
      'sub-old-timeout',
    ]);
    final timeoutEntry = summary.subagents.firstWhere(
      (e) => e.childId == 'sub-old-timeout',
    );
    expect(timeoutEntry.isTimeout, isTrue);
    expect(timeoutEntry.displayTitle, '深度检索');
    expect(timeoutEntry.displayTitle, isNot(contains('检索历史文章引用')));
    expect(summary.runningSubagentCount, 1);

    // Fallback when role is missing/generic cleans raw tool directive without leaking `read_document`.
    final fallbackSummary = AgentOverviewSummary.fromTasks([
      {
        'id': 't-fallback',
        'status': 'completed',
        'delegatedTasks': [
          {
            'id': 'sub-generic',
            'role': '子任务',
            'goal': '请先用 read_document 通读第 02 篇全文（材料 ID：`88131fac-5918-4...`',
            'status': 'succeeded',
          },
        ],
      },
    ]);
    expect(fallbackSummary.subagents.single.displayTitle, '通读第 02 篇全文');
  });

  test('AgentOverviewSummary merges cached workspace details without double-counting commands or deliverables', () {
    final summary = AgentOverviewSummary.fromTasks(
      [
        {
          'id': 't1',
          'status': 'completed',
          'toolCalls': 3,
          'activeMillis': 5400,
          'sandbox': {'status': 'stopped', 'executionStatus': 'completed'},
          'sandboxCommands': [
            {'callId': 'c1', 'command': 'ls', 'state': 'dispatched'},
          ],
        },
      ],
      cachedWorkspaces: {
        't1': {
          'commands': [
            {
              'callId': 'c1',
              'command': 'ls',
              'state': 'completed',
              'exitCode': 0,
            },
            {'callId': 'c2', 'command': 'python run.py', 'state': 'dispatched'},
          ],
          'files': [
            {'relativePath': 'outputs/final.md', 'role': 'output'},
            {'relativePath': 'scratch/helper.py', 'role': 'source'},
          ],
          'outputs': [
            {
              'id': 'o1',
              'relativePath': 'outputs/final.md',
              'role': 'output',
              'sourceKind': 'explicit',
            },
          ],
        },
      },
    );

    expect(summary.commandCount, 2);
    expect(summary.runningCommandCount, 1);
    expect(summary.deliverablesCount, 1);
    expect(summary.otherFilesCount, 1);
    expect(summary.terminalTrailingLabel, '1 运行中');
    expect(summary.traceTrailingLabel, '3 次调用 · 5.4s');
  });

  testWidgets(
    'AgentOverviewHub renders 4 trigger states, desktop popover, >6 subagents collapse, inline skills disclosure, timeout icon, and WebView-safe KbGlassPanel.reading',
    (tester) async {
      tester.view.devicePixelRatio = 1;
      tester.view.physicalSize = const Size(1280, 900);
      addTearDown(tester.view.reset);

      // 1. idle-empty state (0 tasks)
      final emptySummary = AgentOverviewSummary.fromTasks(const []);
      await tester.pumpWidget(
        _wrap(
          AgentOverviewHub(
            summary: emptySummary,
            workspaceOpen: false,
            avoidBackdropBlur: false,
            onOpenReview: (_, _) {},
            onOpenOutputsOrFiles: (_, {required bool openOutputs}) {},
            onOpenTerminal: (_) {},
            onOpenTrace: (_) {},
            onOpenSubagent: (_, _) {},
            onOpenSkills: () {},
            onOpenConnections: () {},
            onOpenSchedules: () {},
            onOpenSettings: () {},
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(
        find.byKey(const ValueKey('agent-overview-trigger')),
        findsOneWidget,
      );
      expect(find.text('概览'), findsOneWidget);

      // 2. Full summary with >6 subagents + WebView-safe avoidBackdropBlur: true
      final subagents = <Map<String, dynamic>>[
        {
          'id': 's-run',
          'role': '知识调研',
          'goal': '梳理架构',
          'status': 'running',
          'iterationCount': 2,
          'maxIterations': 8,
        },
        {
          'id': 's-timeout',
          'role': '协议对照',
          'goal': '核对 OpenAPI 字段差异',
          'status': 'failed',
          'errorCode': 'timeout',
          'durationMs': 180000,
        },
        for (var i = 1; i <= 6; i++)
          {
            'id': 's-done-$i',
            'role': '审阅 $i',
            'goal': '审阅第 $i 节',
            'status': 'succeeded',
            'durationMs': i * 5000,
          },
      ];
      final fullSummary = AgentOverviewSummary.fromTasks(
        [
          {
            'id': 't1',
            'status': 'completed',
            'toolCalls': 10,
            'activeMillis': 42300,
            'sandbox': {'status': 'stopped', 'executionStatus': 'completed'},
            'proposals': [
              {
                'id': 'p1',
                'kind': 'document_edit',
                'status': 'pending',
                'summary': '更新引言',
              },
              {
                'id': 'p2',
                'kind': 'document_edit',
                'status': 'applied',
                'autoApproved': true,
                'summary': '自动润色',
              },
            ],
            'delegatedTasks': subagents,
          },
        ],
        approvalMode: 'bypass',
        schedulesCount: 1,
      );

      String? openedReviewProposal;
      String? openedTerminalTask;
      String? openedTraceTask;
      (String, String)? openedSubagent;
      var openedSkills = false;
      var openedConnections = false;
      var openedSchedules = false;
      var openedSettings = false;
      var closedWorkspace = false;

      await tester.pumpWidget(
        _wrap(
          AgentOverviewHub(
            summary: fullSummary,
            workspaceOpen: true,
            avoidBackdropBlur: true,
            activeSubagent: (taskId: 't1', childId: 's-run'),
            onOpenReview: (taskId, proposalId) =>
                openedReviewProposal = '$taskId:$proposalId',
            onOpenOutputsOrFiles: (_, {required bool openOutputs}) {},
            onOpenTerminal: (taskId) => openedTerminalTask = taskId,
            onOpenTrace: (taskId) => openedTraceTask = taskId,
            onOpenSubagent: (taskId, childId) =>
                openedSubagent = (taskId, childId),
            onOpenSkills: () => openedSkills = true,
            onOpenConnections: () => openedConnections = true,
            onOpenSchedules: () => openedSchedules = true,
            onOpenSettings: () => openedSettings = true,
            onCloseWorkspace: () => closedWorkspace = true,
          ),
        ),
      );
      await tester.pumpAndSettle();

      // Trigger badge shows pending count `概览 · 1`
      expect(find.text('概览 · 1'), findsOneWidget);

      // Open popover
      await tester.tap(find.byKey(const ValueKey('agent-overview-trigger')));
      await tester.pumpAndSettle();

      // HARD RED LINE: avoidBackdropBlur == true -> ZERO BackdropFilter!
      expect(find.byType(BackdropFilter), findsNothing);
      final glassPanel = tester.widget<KbGlassPanel>(
        find.byKey(const ValueKey('agent-overview-popover-surface')),
      );
      expect(glassPanel.material, KbGlassMaterial.reading);
      expect(glassPanel.enableBlur, isFalse);

      // Header has 收起工作区 when workspaceOpen == true
      expect(find.text('收起工作区'), findsOneWidget);

      // 5 primary rows visible
      expect(find.text('审阅与变更'), findsOneWidget);
      expect(find.text('待确认 1'), findsOneWidget);
      expect(find.textContaining('自动 1'), findsOneWidget);
      expect(find.text('产物与文件'), findsOneWidget);
      expect(find.text('终端'), findsOneWidget);
      expect(find.text('点击查看'), findsOneWidget);
      expect(find.text('执行轨迹'), findsOneWidget);
      expect(find.text('10 次调用 · 42.3s'), findsOneWidget);
      expect(find.text('技能与连接'), findsOneWidget);

      // Timeout subagent shows Clock icon + 超时
      expect(find.byIcon(LucideIcons.clock), findsOneWidget);
      expect(find.text('超时'), findsOneWidget);

      // >6 subagents shows 6 items + 展开其余 2 个子智能体
      expect(find.text('展开其余 2 个子智能体'), findsOneWidget);
      expect(
        find.byKey(const ValueKey('agent-overview-subagent-t1-s-done-6')),
        findsNothing,
      );
      await tester.tap(
        find.byKey(const ValueKey('agent-overview-subagents-more')),
      );
      await tester.pumpAndSettle();
      expect(
        find.byKey(const ValueKey('agent-overview-subagent-t1-s-done-6')),
        findsOneWidget,
      );

      // Inline skills disclosure opens 4 entries without nested popover
      await tester.tap(find.byKey(const ValueKey('agent-overview-row-skills')));
      await tester.pumpAndSettle();
      expect(find.text('技能管理'), findsOneWidget);
      expect(find.text('MCP 连接与授权'), findsOneWidget);
      expect(find.text('定时任务'), findsOneWidget);
      expect(find.text('全部 Agent 设置'), findsOneWidget);

      // Click 技能管理 -> fires callback & closes popover
      await tester.tap(
        find.byKey(const ValueKey('agent-overview-action-skills')),
      );
      await tester.pumpAndSettle();
      expect(openedSkills, isTrue);
      expect(
        find.byKey(const ValueKey('agent-overview-popover-surface')),
        findsNothing,
      );

      // Reopen and verify remaining callbacks
      Future<void> reopenAndTap(Key key) async {
        await tester.tap(find.byKey(const ValueKey('agent-overview-trigger')));
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(key));
        await tester.pumpAndSettle();
      }

      await reopenAndTap(const ValueKey('agent-overview-row-review'));
      expect(openedReviewProposal, 't1:p1');

      await reopenAndTap(const ValueKey('agent-overview-row-terminal'));
      expect(openedTerminalTask, 't1');

      await reopenAndTap(const ValueKey('agent-overview-row-trace'));
      expect(openedTraceTask, 't1');

      await reopenAndTap(
        const ValueKey('agent-overview-subagent-t1-s-timeout'),
      );
      expect(openedSubagent, ('t1', 's-timeout'));

      await tester.tap(find.byKey(const ValueKey('agent-overview-trigger')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('agent-overview-row-skills')));
      await tester.pumpAndSettle();
      await tester.tap(
        find.byKey(const ValueKey('agent-overview-action-connections')),
      );
      await tester.pumpAndSettle();
      expect(openedConnections, isTrue);

      await tester.tap(find.byKey(const ValueKey('agent-overview-trigger')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('agent-overview-row-skills')));
      await tester.pumpAndSettle();
      await tester.tap(
        find.byKey(const ValueKey('agent-overview-action-schedules')),
      );
      await tester.pumpAndSettle();
      expect(openedSchedules, isTrue);

      await tester.tap(find.byKey(const ValueKey('agent-overview-trigger')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('agent-overview-row-skills')));
      await tester.pumpAndSettle();
      await tester.tap(
        find.byKey(const ValueKey('agent-overview-action-settings')),
      );
      await tester.pumpAndSettle();
      expect(openedSettings, isTrue);

      await tester.tap(find.byKey(const ValueKey('agent-overview-trigger')));
      await tester.pumpAndSettle();
      await tester.tap(find.text('收起工作区'));
      await tester.pumpAndSettle();
      expect(closedWorkspace, isTrue);
    },
  );

  testWidgets(
    'AgentOverviewHub uses KbGlassPanel.chrome when avoidBackdropBlur is false, and renders >=44px mobile Bottom Sheet on compact viewports',
    (tester) async {
      // 1. Desktop standalone with workspace closed -> chrome glass allowed
      tester.view.devicePixelRatio = 1;
      tester.view.physicalSize = const Size(1280, 900);
      addTearDown(tester.view.reset);

      final summary = AgentOverviewSummary.fromTasks(_sampleTasks());
      await tester.pumpWidget(
        _wrap(
          AgentOverviewHub(
            summary: summary,
            workspaceOpen: false,
            avoidBackdropBlur: false,
            onOpenReview: (_, _) {},
            onOpenOutputsOrFiles: (_, {required bool openOutputs}) {},
            onOpenTerminal: (_) {},
            onOpenTrace: (_) {},
            onOpenSubagent: (_, _) {},
            onOpenSkills: () {},
            onOpenConnections: () {},
            onOpenSchedules: () {},
            onOpenSettings: () {},
          ),
        ),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('agent-overview-trigger')));
      await tester.pumpAndSettle();

      final chromePanel = tester.widget<KbGlassPanel>(
        find.byKey(const ValueKey('agent-overview-popover-surface')),
      );
      expect(chromePanel.material, KbGlassMaterial.chrome);
      expect(chromePanel.enableBlur, isTrue);

      // 2. Mobile compact viewport (390x844) -> Bottom Sheet with >=44px trigger & >=54px rows
      tester.view.physicalSize = const Size(390, 844);
      String? traceOpened;
      await tester.pumpWidget(
        _wrap(
          AgentOverviewHub(
            summary: summary,
            workspaceOpen: false,
            avoidBackdropBlur: false,
            onOpenReview: (_, _) {},
            onOpenOutputsOrFiles: (_, {required bool openOutputs}) {},
            onOpenTerminal: (_) {},
            onOpenTrace: (taskId) => traceOpened = taskId,
            onOpenSubagent: (_, _) {},
            onOpenSkills: () {},
            onOpenConnections: () {},
            onOpenSchedules: () {},
            onOpenSettings: () {},
          ),
        ),
      );
      await tester.pumpAndSettle();

      final triggerRect = tester.getRect(
        find.byKey(const ValueKey('agent-overview-trigger')),
      );
      expect(triggerRect.height, greaterThanOrEqualTo(44.0));

      await tester.tap(find.byKey(const ValueKey('agent-overview-trigger')));
      await tester.pumpAndSettle();

      expect(find.byType(KbSheetGrabber), findsOneWidget);
      final traceRowFinder = find.byKey(
        const ValueKey('agent-overview-row-trace'),
      );
      expect(traceRowFinder, findsOneWidget);
      expect(tester.getRect(traceRowFinder).height, greaterThanOrEqualTo(54.0));

      await tester.tap(traceRowFinder);
      await tester.pumpAndSettle();
      expect(traceOpened, 't2');
      expect(find.byType(KbSheetGrabber), findsNothing);
    },
  );

  testWidgets(
    'Companion 340px narrow mode renders icon-only/compact trigger with zero overflow and blur-free KbGlassPanel.reading',
    (tester) async {
      tester.view.devicePixelRatio = 1;
      tester.view.physicalSize = const Size(340, 800);
      addTearDown(tester.view.reset);

      final summary = AgentOverviewSummary.fromTasks(_sampleTasks());
      await tester.pumpWidget(
        buildWorkspaceShadApp(
          themeMode: ThemeMode.dark,
          appBuilder: (_) => MaterialApp(
            theme: workspaceTheme(Brightness.dark),
            home: Scaffold(
              body: SizedBox(
                width: 280,
                child: Align(
                  alignment: Alignment.topRight,
                  child: AgentOverviewHub(
                    summary: summary,
                    workspaceOpen: false,
                    avoidBackdropBlur: true,
                    companion: true,
                    iconOnly: true,
                    narrowBadge: true,
                    onOpenReview: (_, _) {},
                    onOpenOutputsOrFiles: (_, {required bool openOutputs}) {},
                    onOpenTerminal: (_) {},
                    onOpenTrace: (_) {},
                    onOpenSubagent: (_, _) {},
                    onOpenSkills: () {},
                    onOpenConnections: () {},
                    onOpenSchedules: () {},
                    onOpenSettings: () {},
                  ),
                ),
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);
      expect(
        find.byKey(const ValueKey('agent-overview-trigger')),
        findsOneWidget,
      );
      expect(find.byType(BackdropFilter), findsNothing);
    },
  );
}
