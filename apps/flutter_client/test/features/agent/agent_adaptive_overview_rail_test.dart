import 'dart:async';

import 'package:dio/dio.dart';
// Shares Flutter Material primitives with widget tests.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'package:dontskb_client/app/workspace_theme.dart';
import 'package:dontskb_client/data/api_client.dart';
import 'package:dontskb_client/features/agent/agent_composer_card.dart';
import 'package:dontskb_client/features/agent/agent_location.dart';
import 'package:dontskb_client/features/agent/agent_overview_rail.dart';
import 'package:dontskb_client/features/agent/agent_screen.dart';
import 'package:dontskb_client/features/agent/agent_screen_main_column.dart';
import 'package:dontskb_client/features/agent/agent_workspace_pane.dart';
import 'package:dontskb_client/features/agent/agent_thread_view.dart';
import 'package:dontskb_client/features/agent/agent_ui_kit.dart';
import 'package:dontskb_client/ui/core/ui_core.dart';

class _AdaptiveRailApi extends ApiClient {
  _AdaptiveRailApi({
    required this.conversations,
    required this.tasks,
    required this.messages,
    this.snapshotGate,
  }) : super(origin: Uri.parse('http://localhost'));

  final List<Map<String, dynamic>> conversations;
  final List<Map<String, dynamic>> tasks;
  final List<Map<String, dynamic>> messages;
  final Completer<void>? snapshotGate;
  final StreamController<List<int>> events =
      StreamController<List<int>>.broadcast();

  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    if (path == '/api/v1/agent/conversations') {
      return conversations;
    }
    if (path == '/api/v1/agent/approval-settings') {
      return {'mode': 'default'};
    }
    if (path == '/api/v1/agent/model-providers') {
      return {
        'revision': 1,
        'items': [
          {'id': 'service', 'name': '默认服务商'},
        ],
      };
    }
    if (path == '/api/v1/agent/model-profiles') {
      return {
        'revision': 1,
        'defaultSource': 'personal',
        'defaultProfileId': 'p1',
        'items': [
          {
            'id': 'p1',
            'name': '默认模型',
            'providerId': 'service',
            'enabled': true,
            'archived': false,
            'configurationVersionId': 'v1',
            'revision': 1,
          },
        ],
      };
    }
    if (path.endsWith('/model')) {
      return {
        'revision': 1,
        'selection': {'source': 'personal', 'profileId': 'p1'},
      };
    }
    if (path.endsWith('/schedules')) {
      return {'items': const <Object>[]};
    }
    if (path.endsWith('/snapshot')) {
      if (snapshotGate != null) {
        await snapshotGate!.future;
      }
      return {
        'conversation': conversations.isNotEmpty
            ? conversations.first
            : {'id': 'conv-1', 'title': '宽屏自适应验证'},
        'sequence': 2,
        'tasks': tasks,
        'messages': messages,
        'references': const <Object>[],
      };
    }
    if (path.endsWith('/workspace')) {
      return {
        'taskId': 'task-1',
        'goalRevision': 1,
        'sandbox': {'status': 'stopped', 'executionStatus': 'completed'},
        'inputAssets': const <Object>[],
        'outputs': [
          {
            'id': 'out-1',
            'relativePath': 'outputs/report.md',
            'workspacePath': 'outputs/report.md',
            'fileName': 'report.md',
            'role': 'output',
            'sourceKind': 'explicit',
            'assetId': 'asset-1',
            'contentType': 'text/markdown',
            'size': 24,
            'version': 1,
          },
        ],
        'files': const <Object>[],
        'commands': [
          {
            'callId': 'cmd-1',
            'state': 'completed',
            'command': 'echo ok',
            'stdout': 'ok',
            'stderr': '',
            'exitCode': 0,
          },
        ],
      };
    }
    if (path.endsWith('/execution-items')) {
      return {'items': const <Object>[], 'nextCursor': null};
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

Widget _wrapScreen(Widget child) => buildWorkspaceShadApp(
  themeMode: ThemeMode.light,
  appBuilder: (_) => MaterialApp(
    theme: workspaceTheme(Brightness.light),
    home: Scaffold(body: child),
  ),
);

_AdaptiveRailApi _nonEmptyApi() => _AdaptiveRailApi(
  conversations: [
    {
      'id': 'conv-1',
      'title': '宽屏自适应验证',
      'updatedAt': '2026-12-08T01:00:00Z',
      'attention': const <Object>[],
    },
  ],
  tasks: [
    {
      'id': 'task-1',
      'status': 'completed',
      'goal': '帮我整理本周数据表与指标卡',
      'goalRevision': 1,
      'triggerMessageId': 'msg-user-1',
      'toolCalls': 4,
      'activeMillis': 12500,
      'sandbox': {'status': 'stopped', 'executionStatus': 'completed'},
      'workspaceOutputs': [
        {
          'id': 'out-1',
          'relativePath': 'outputs/report.md',
          'role': 'output',
          'sourceKind': 'explicit',
        },
      ],
    },
  ],
  messages: [
    {
      'id': 'msg-user-1',
      'role': 'user',
      'kind': 'goal',
      'text': '帮我整理本周数据表与指标卡',
      'linkedTaskId': 'task-1',
    },
    {
      'id': 'msg-assistant-1',
      'role': 'assistant',
      'kind': 'answer',
      'text': '这是完整的数据汇总与趋势分析结果。',
      'linkedTaskId': 'task-1',
    },
  ],
);

void main() {
  setUp(() => KbMotion.disableContinuousAnimations = true);
  tearDown(() => KbMotion.disableContinuousAnimations = false);

  testWidgets(
    'Docked overview rail auto-renders on >=1280px non-empty conversation, toggles via top-right trigger and header collapse, adapts main column width between 768 and 920, and hands off cleanly to WorkspacePane',
    (tester) async {
      tester.view.devicePixelRatio = 1;
      tester.view.physicalSize = const Size(1440, 900);
      addTearDown(tester.view.reset);

      final api = _nonEmptyApi();
      addTearDown(() => api.events.isClosed ? null : api.events.close());

      await tester.pumpWidget(
        _wrapScreen(
          AgentScreen(
            api: api,
            hideSidebar: true,
            location: agentLocation(
              AgentView.conversation,
              conversation: 'conv-1',
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      // 1. Wide (>=1280) non-empty conversation with workspace closed:
      //    compact floating overview card auto-renders at 272px width (content-sized
      //    height, NOT full viewport height), hides duplicate header trigger, and
      //    keeps main column wide at 960px.
      final railFinder = find.byKey(const ValueKey('agent-docked-overview-rail'));
      final cardFinder = find.byKey(const ValueKey('agent-docked-overview-card'));
      expect(railFinder, findsOneWidget);
      expect(cardFinder, findsOneWidget);
      expect(tester.getSize(cardFinder).width, kAgentDockedOverviewWidth);
      expect(tester.getSize(cardFinder).height, lessThan(450));
      expect(find.byKey(const ValueKey('agent-overview-trigger')), findsNothing);
      expect(
        find.byKey(const ValueKey('agent-overview-popover-surface')),
        findsNothing,
      );

      final threadWide = tester.widget<AgentThreadView>(
        find.byType(AgentThreadView),
      );
      final composerWide = tester.widget<AgentComposerCard>(
        find.byType(AgentComposerCard),
      );
      expect(threadWide.maxContentWidth, kAgentMainColumnWideMaxWidth);
      expect(composerWide.maxWidth, kAgentMainColumnWideMaxWidth);
      expect(
        tester
            .getSize(find.byKey(const ValueKey('agent-composer-max-width')))
            .width,
        kAgentMainColumnWideMaxWidth,
      );

      // 2. Clicking card header collapse button (收起概览) hides the floating
      //    card and restores the top-right 概览 toggle button.
      await tester.tap(
        find.byKey(const ValueKey('agent-overview-rail-collapse')),
      );
      await tester.pumpAndSettle();

      expect(railFinder, findsNothing);
      expect(find.byKey(const ValueKey('agent-overview-trigger')), findsOneWidget);
      expect(
        find.byKey(const ValueKey('agent-overview-popover-surface')),
        findsNothing,
      );
      expect(
        tester.widget<AgentThreadView>(find.byType(AgentThreadView)).maxContentWidth,
        kAgentMainColumnWideMaxWidth,
      );

      // 3. Clicking top-right 概览 toggle re-expands the floating card and hides
      //    the duplicate top-right trigger again.
      await tester.tap(find.byKey(const ValueKey('agent-overview-trigger')));
      await tester.pumpAndSettle();

      expect(railFinder, findsOneWidget);
      expect(find.byKey(const ValueKey('agent-overview-trigger')), findsNothing);
      expect(
        find.byKey(const ValueKey('agent-overview-popover-surface')),
        findsNothing,
      );

      // 4. Clicking 执行轨迹 inside floating card opens WorkspacePane, hides the
      //    floating card (never two right panels), and tightens main column to 768px.
      await tester.tap(find.byKey(const ValueKey('agent-overview-row-trace')));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 45));
      final pane = find.byKey(const ValueKey('agent-workspace-pane'));
      final canvas = find.byType(AgentScreenSidebarFrame);
      final divider = find.byType(AgentWorkspaceDivider);
      final front = tester.getTopLeft(pane).dx;
      final canvasEdge = tester.getTopRight(canvas).dx;
      expect(front, inExclusiveRange(960, 1440));
      expect(canvasEdge, lessThan(front));
      expect(tester.getCenter(divider).dx, closeTo(front, 1.5));
      await tester.pumpAndSettle();
      expect(tester.getTopRight(canvas).dx, canvasEdge);
      expect(tester.getTopLeft(pane).dx, closeTo(canvasEdge, 1.5));

      expect(
        find.byKey(const ValueKey('agent-workspace-pane')),
        findsOneWidget,
      );
      expect(railFinder, findsNothing);
      expect(
        tester.widget<AgentThreadView>(find.byType(AgentThreadView)).maxContentWidth,
        kAgentMainColumnSplitMaxWidth,
      );
      expect(
        tester.widget<AgentComposerCard>(find.byType(AgentComposerCard)).maxWidth,
        kAgentMainColumnSplitMaxWidth,
      );

      // 5. Closing WorkspacePane restores the floating overview card and 960px main column.
      await tester.tap(find.byTooltip('关闭预览'));
      await tester.pumpAndSettle();
      expect(
        find.byKey(const ValueKey('agent-workspace-pane')),
        findsNothing,
      );
      expect(railFinder, findsOneWidget);
      expect(
        tester.widget<AgentThreadView>(find.byType(AgentThreadView)).maxContentWidth,
        kAgentMainColumnWideMaxWidth,
      );

      await tester.pumpWidget(const SizedBox.shrink());
      await api.events.close();
      await tester.pump(const Duration(seconds: 31));
    },
  );

  testWidgets(
    'Docked overview rail hides automatically below 1280px, falls back to popover trigger, and widens main column to 920px',
    (tester) async {
      tester.view.devicePixelRatio = 1;
      tester.view.physicalSize = const Size(1200, 900);
      addTearDown(tester.view.reset);

      final api = _nonEmptyApi();
      addTearDown(() => api.events.isClosed ? null : api.events.close());

      await tester.pumpWidget(
        _wrapScreen(
          AgentScreen(
            api: api,
            hideSidebar: true,
            location: agentLocation(
              AgentView.conversation,
              conversation: 'conv-1',
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      // Below 1280px: rail is hidden and main column uses wide 920px max width.
      expect(
        find.byKey(const ValueKey('agent-docked-overview-rail')),
        findsNothing,
      );
      expect(
        tester.widget<AgentThreadView>(find.byType(AgentThreadView)).maxContentWidth,
        kAgentMainColumnWideMaxWidth,
      );
      expect(
        tester.widget<AgentComposerCard>(find.byType(AgentComposerCard)).maxWidth,
        kAgentMainColumnWideMaxWidth,
      );

      // Clicking top-right 概览 trigger opens the standard desktop popover.
      await tester.tap(find.byKey(const ValueKey('agent-overview-trigger')));
      await tester.pumpAndSettle();
      expect(
        find.byKey(const ValueKey('agent-overview-popover-surface')),
        findsOneWidget,
      );

      await tester.pumpWidget(const SizedBox.shrink());
      await api.events.close();
      await tester.pump(const Duration(seconds: 31));
    },
  );

  testWidgets(
    'Docked overview rail stays hidden on empty new conversation and blank home even on >=1280px viewports',
    (tester) async {
      tester.view.devicePixelRatio = 1;
      tester.view.physicalSize = const Size(1440, 900);
      addTearDown(tester.view.reset);

      final api = _AdaptiveRailApi(
        conversations: const [],
        tasks: const [],
        messages: const [],
      );
      addTearDown(() => api.events.isClosed ? null : api.events.close());

      // Empty draft conversation
      await tester.pumpWidget(
        _wrapScreen(
          AgentScreen(
            api: api,
            hideSidebar: true,
            location: agentLocation(AgentView.draft),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(
        find.byKey(const ValueKey('agent-docked-overview-rail')),
        findsNothing,
      );
      expect(
        tester.widget<AgentComposerCard>(find.byType(AgentComposerCard)).maxWidth,
        kAgentMainColumnWideMaxWidth,
      );

      // Blank home view
      await tester.pumpWidget(
        _wrapScreen(
          AgentScreen(
            api: api,
            hideSidebar: true,
            location: agentLocation(AgentView.home),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(
        find.byKey(const ValueKey('agent-docked-overview-rail')),
        findsNothing,
      );

      await tester.pumpWidget(const SizedBox.shrink());
      await api.events.close();
      await tester.pump(const Duration(seconds: 31));
    },
  );

  testWidgets(
    'Clicking a conversation from AgentHome immediately shows conversation skeleton, keeps composer mounted, and displays target title while snapshot loads',
    (tester) async {
      tester.view.devicePixelRatio = 1;
      tester.view.physicalSize = const Size(1440, 900);
      addTearDown(tester.view.reset);

      final snapshotGate = Completer<void>();
      final api = _AdaptiveRailApi(
        conversations: [
          {
            'id': 'conv-1',
            'title': '宽屏自适应验证',
            'updatedAt': '2026-12-08T01:00:00Z',
            'attention': const <Object>[],
          },
        ],
        tasks: _nonEmptyApi().tasks,
        messages: _nonEmptyApi().messages,
        snapshotGate: snapshotGate,
      );
      addTearDown(() => api.events.isClosed ? null : api.events.close());

      await tester.pumpWidget(
        _wrapScreen(
          AgentScreen(
            api: api,
            hideSidebar: true,
            location: agentLocation(AgentView.home),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('有什么可以帮你？'), findsOneWidget);
      await tester.tap(find.text('宽屏自适应验证'));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 220));

      // While snapshot is still in flight: Home is gone, conversation skeleton
      // is shown, composer stays mounted, and header shows the target title.
      expect(find.text('有什么可以帮你？'), findsNothing);
      expect(find.byType(AgentConversationSkeleton), findsOneWidget);
      expect(find.byType(AgentComposerCard), findsOneWidget);
      expect(find.text('宽屏自适应验证'), findsOneWidget);

      snapshotGate.complete();
      await tester.pumpAndSettle();

      expect(find.byType(AgentConversationSkeleton), findsNothing);
      expect(find.byType(AgentThreadView), findsOneWidget);
      expect(find.byType(AgentComposerCard), findsOneWidget);

      await tester.pumpWidget(const SizedBox.shrink());
      await api.events.close();
      await tester.pump(const Duration(seconds: 31));
    },
  );
}
