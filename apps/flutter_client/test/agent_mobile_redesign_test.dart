import 'dart:async';
import 'dart:typed_data';

import 'package:dio/dio.dart';
// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'package:dontskb_client/app/workspace_theme.dart';
import 'package:dontskb_client/data/api_client.dart';
import 'package:dontskb_client/features/agent/agent_composer_card.dart';
import 'package:dontskb_client/features/agent/agent_composer_toolbar.dart';
import 'package:dontskb_client/features/agent/agent_conversation_list.dart';
import 'package:dontskb_client/features/agent/agent_draft_start.dart';
import 'package:dontskb_client/features/agent/agent_home.dart';
import 'package:dontskb_client/features/agent/agent_location.dart';
import 'package:dontskb_client/features/agent/agent_screen.dart';
import 'package:dontskb_client/ui/core/ui_core.dart';

class _AgentMobileRedesignApi extends ApiClient {
  _AgentMobileRedesignApi({
    this.conversations = const [],
    this.tasks = const [],
    this.messages = const [],
    this.contextUsage,
    this.approvalMode = 'default',
    this.workspaceOutputs = const [],
  }) : super(origin: Uri.parse('http://localhost'));

  final List<Map<String, dynamic>> conversations;
  final List<Map<String, dynamic>> tasks;
  final List<Map<String, dynamic>> messages;
  final Map<String, dynamic>? contextUsage;
  String approvalMode;
  final List<Map<String, dynamic>> workspaceOutputs;
  final StreamController<Uint8List> events =
      StreamController<Uint8List>.broadcast();
  final List<Map<String, dynamic>> capturePosts = <Map<String, dynamic>>[];
  final String createdCaptureId = '11111111-2222-4333-8444-555555555555';

  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    if (path == '/api/v1/agent/conversations') {
      return conversations;
    }
    if (path == '/api/v1/agent/settings/approval') {
      return {'approvalMode': approvalMode};
    }
    if (path == '/api/v1/agent/model-providers') {
      return {
        'revision': 1,
        'items': [
          {'id': 'prov-1', 'name': 'Anthropic', 'enabled': true},
        ],
      };
    }
    if (path == '/api/v1/agent/model-profiles') {
      return {
        'revision': 1,
        'defaultSource': 'personal',
        'defaultProfileId': 'prof-1',
        'items': [
          {
            'id': 'prof-1',
            'providerId': 'prov-1',
            'name': 'Claude Sonnet',
            'modelId': 'claude-sonnet',
            'enabled': true,
            'archived': false,
            'configurationVersionId': 'v1',
            'revision': 1,
            'supportedReasoningEfforts': ['low', 'medium', 'high'],
            'defaultReasoningEffort': 'medium',
          },
        ],
      };
    }
    if (path.endsWith('/model')) {
      return {
        'revision': 1,
        'selection': {'source': 'personal', 'profileId': 'prof-1'},
      };
    }
    if (path.endsWith('/schedules')) {
      return {'count': 0, 'items': const []};
    }
    if (path.endsWith('/workspace')) {
      return {
        'taskId': tasks.isNotEmpty ? tasks.first['id'] : 'task-1',
        'goalRevision': 1,
        'files': const [],
        'outputs': workspaceOutputs,
        'inputAssets': const [],
        'commands': const [],
      };
    }
    if (path.endsWith('/snapshot')) {
      final id = path.split('/')[5];
      final conv = conversations
          .where((c) => c['id'] == id)
          .firstOrNull ??
          {'id': id, 'title': '整理具身智能笔记', 'approvalMode': approvalMode};
      return {
        'conversation': {...conv, 'approvalMode': approvalMode},
        'tasks': tasks,
        'messages': messages,
        'references': const [],
        'sequence': 1,
        'contextUsage': ?contextUsage,
      };
    }
    if (path == '/api/v1/agent/skills') {
      return {'items': const []};
    }
    return const <Object>[];
  }

  @override
  Future<Object?> post(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    if (path == '/api/v1/captures') {
      final map = Map<String, dynamic>.from(data as Map);
      capturePosts.add(map);
      return {
        'id': createdCaptureId,
        'revision': 1,
        'capture': {'id': createdCaptureId, 'revision': 1},
      };
    }
    return const {};
  }

  @override
  Future<Object?> put(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    if (path.endsWith('/approval-mode')) {
      final map = Map<String, dynamic>.from(data as Map);
      approvalMode = '${map['approvalMode'] ?? 'default'}';
      return {'approvalMode': approvalMode};
    }
    return const {};
  }

  @override
  Future<Uint8List> getBytesBounded(
    String path,
    int maxBytes, {
    CancelToken? cancelToken,
  }) async => Uint8List.fromList('# Summary\n\nBody'.codeUnits);

  @override
  Stream<List<int>> stream(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) => events.stream;
}

Widget _wrapApp(Widget child, {TargetPlatform platform = TargetPlatform.android}) {
  final base = workspaceTheme(Brightness.light);
  return buildWorkspaceShadApp(
    themeMode: ThemeMode.light,
    appBuilder: (_) => MaterialApp(
      theme: base.copyWith(platform: platform),
      home: Scaffold(body: child),
    ),
  );
}

List<Map<String, dynamic>> _sampleConversations() => const [
  {
    'id': 'c1',
    'title': '整理本周具身智能笔记',
    'updatedAt': '2026-12-08T02:30:00Z',
    'attention': [
      {'kind': 'approval', 'taskId': 't1', 'title': '更新读书笔记'},
    ],
  },
  {
    'id': 'c2',
    'title': '把三篇论文汇总成收集卡片',
    'updatedAt': '2026-12-08T01:00:00Z',
  },
  {
    'id': 'c3',
    'title': '排查选区工具栏定位问题',
    'updatedAt': '2026-12-07T14:00:00Z',
  },
  {
    'id': 'c4',
    'title': '总结今日阅读灵感',
    'updatedAt': '2026-12-06T10:00:00Z',
  },
  {
    'id': 'c5',
    'title': '第五条超出首页卡片上限',
    'updatedAt': '2026-12-05T10:00:00Z',
  },
];

void main() {
  setUp(() {
    KbMotion.disableContinuousAnimations = true;
  });

  tearDown(() {
    KbMotion.disableContinuousAnimations = false;
  });

  testWidgets(
    '1. One-tap save-as-capture on Agent answer posts idempotently and switches to 查看卡片, plus starter chip order',
    (tester) async {
      tester.view.physicalSize = const Size(424, 622);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      final api = _AgentMobileRedesignApi(
        conversations: _sampleConversations(),
        tasks: const [
          {
            'id': 'task-ans-1',
            'conversationId': 'c2',
            'goal': '帮我总结 VLA 要点',
            'status': 'completed',
            'answer': '# VLA 核心脉络\n\n端到端统一范式与世界模型协同。',
          },
        ],
        messages: const [
          {
            'id': 'm1',
            'role': 'user',
            'content': '帮我总结 VLA 要点',
            'linkedTaskId': 'task-ans-1',
          },
        ],
      );
      addTearDown(api.events.close);

      final openedCaptures = <String>[];
      final createdDeltas = <int>[];

      await tester.pumpWidget(
        _wrapApp(
          AgentScreen(
            api: api,
            isMobile: true,
            location: agentLocation(AgentView.conversation, conversation: 'c2'),
            onOpenCapture: openedCaptures.add,
            onCaptureCreated: createdDeltas.add,
          ),
        ),
      );
      await tester.pumpAndSettle();

      final saveBtn = find.byKey(
        const ValueKey('agent-answer-save-capture-task-ans-1'),
      );
      expect(saveBtn, findsOneWidget);
      expect(find.text('存为收集卡片'), findsOneWidget);

      await tester.tap(saveBtn);
      await tester.pumpAndSettle();

      expect(api.capturePosts, hasLength(1));
      expect(api.capturePosts.single['title'], 'VLA 核心脉络');
      expect(api.capturePosts.single['rawText'], '端到端统一范式与世界模型协同。');
      expect(api.capturePosts.single['clientOperationId'], isA<String>());
      expect(createdDeltas, [1]);
      expect(find.text('查看卡片'), findsOneWidget);

      // Tapping again opens the created card without duplicate POST.
      await tester.tap(saveBtn);
      await tester.pump();
      expect(api.capturePosts, hasLength(1));
      expect(openedCaptures, [api.createdCaptureId]);

      // Verify starter chip ordering and prefill text on blank AgentDraftStart.
      String? filled;
      await tester.pumpWidget(
        _wrapApp(AgentDraftStart(fill: (text) => filled = text)),
      );
      await tester.pumpAndSettle();

      final captureChip = find.text('记成收集卡片');
      final organizeChip = find.text('整理收集箱');
      final searchChip = find.text('检索知识库');
      final draftChip = find.text('起草笔记');
      expect(captureChip, findsOneWidget);
      expect(organizeChip, findsOneWidget);
      expect(searchChip, findsOneWidget);
      expect(draftChip, findsOneWidget);
      expect(
        tester.getTopLeft(captureChip).dx,
        lessThan(tester.getTopLeft(organizeChip).dx),
      );
      await tester.tap(captureChip);
      expect(filled, '请帮我把下面内容整理并保存为一条收集卡片：');
    },
  );

  testWidgets(
    '2. Zero-bottom-bar compact mobile Agent home (424x622): slim 48dp header, attention pill, 4x 52dp rows, no auto-focus, zero-jump composer',
    (tester) async {
      tester.view.physicalSize = const Size(424, 622);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      final api = _AgentMobileRedesignApi(
        conversations: _sampleConversations(),
        tasks: const [],
      );
      addTearDown(api.events.close);

      await tester.pumpWidget(
        _wrapApp(
          AgentScreen(
            api: api,
            isMobile: true,
            location: agentLocation(AgentView.home),
            mobileTopBar: Container(
              key: const ValueKey('injected-mobile-top-bar'),
              height: 48,
              alignment: Alignment.center,
              child: const Text('Shell Top Bar'),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      // Custom mobileTopBar is mounted; old 28px slogan/subtitle are gone.
      expect(find.byKey(const ValueKey('injected-mobile-top-bar')), findsOneWidget);
      expect(find.text('随时提问或整理收集'), findsNothing);
      expect(find.text('基于你的个人知识库与近期灵感，保持专注与秩序。'), findsNothing);

      // Attention pill is visible and recent card caps at 4 compact >= 52dp rows.
      expect(
        find.byKey(const ValueKey('agent-home-attention-pill')),
        findsOneWidget,
      );
      expect(find.text('最近对话'), findsOneWidget);
      expect(find.text('全部'), findsOneWidget);
      expect(find.text('总结今日阅读灵感'), findsOneWidget);
      expect(find.text('第五条超出首页卡片上限'), findsNothing);

      // Cold start does NOT auto-focus the composer TextField.
      final textField = tester.widget<TextField>(find.byType(TextField).first);
      expect(textField.focusNode?.hasFocus, isFalse);

      // Single-row composer hugs bottom with zero always-on desktop toolbar/model bar.
      expect(find.byKey(const ValueKey('agent-mobile-composer-row')), findsOneWidget);
      expect(find.byType(AgentComposerToolbar), findsNothing);
      expect(
        find.byKey(const ValueKey('agent-mobile-composer-status-strip')),
        findsNothing,
      );
      final homeComposerBottom = tester
          .getBottomLeft(find.byType(AgentComposerCard))
          .dy;

      // Tap a recent conversation -> composer stays pinned at the exact bottom (0px jump).
      await tester.tap(find.text('把三篇论文汇总成收集卡片'));
      await tester.pumpAndSettle();
      expect(
        find.byKey(const ValueKey('agent-mobile-conversation-header')),
        findsOneWidget,
      );
      final chatComposerBottom = tester
          .getBottomLeft(find.byType(AgentComposerCard))
          .dy;
      expect((chatComposerBottom - homeComposerBottom).abs(), lessThan(1.0));
    },
  );

  testWidgets(
    '3. Slim 48dp mobile conversation header, title action sheet, and unified new chat -> home',
    (tester) async {
      tester.view.physicalSize = const Size(424, 622);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      final api = _AgentMobileRedesignApi(
        conversations: _sampleConversations(),
      );
      addTearDown(api.events.close);

      await tester.pumpWidget(
        _wrapApp(
          AgentScreen(
            api: api,
            isMobile: true,
            location: agentLocation(AgentView.conversation, conversation: 'c2'),
          ),
        ),
      );
      await tester.pumpAndSettle();

      final header = find.byKey(
        const ValueKey('agent-mobile-conversation-header'),
      );
      expect(header, findsOneWidget);
      expect(tester.getSize(header).height, 48.0);
      expect(
        tester.getSize(find.byKey(const ValueKey('agent-mobile-back-home'))),
        const Size(44, 44),
      );

      // Tapping title opens clean Bottom Sheet with Rename / Switch / Compact.
      await tester.tap(find.byKey(const ValueKey('agent-mobile-title-trigger')));
      await tester.pumpAndSettle();
      expect(find.text('重命名对话'), findsOneWidget);
      expect(find.text('切换会话'), findsOneWidget);
      expect(find.text('压缩上下文'), findsOneWidget);

      // Dismiss sheet.
      await tester.tapAt(const Offset(10, 10));
      await tester.pumpAndSettle();

      // 1-tap New Chat in header returns directly to AgentView.home (no duplicate draft).
      await tester.tap(
        find.byKey(const ValueKey('agent-mobile-header-new-chat')),
      );
      await tester.pumpAndSettle();
      expect(find.byType(AgentHome), findsOneWidget);
    },
  );

  testWidgets(
    '4. Mobile single-row composer + [+] Control Bottom Sheet + conditional status strip (Bypass & >=60% context)',
    (tester) async {
      tester.view.physicalSize = const Size(424, 622);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      final api = _AgentMobileRedesignApi(
        conversations: _sampleConversations(),
        approvalMode: 'bypass',
        contextUsage: const {
          'usedTokens': 72000,
          'meterMaxTokens': 100000,
          'canCompact': true,
        },
      );
      addTearDown(api.events.close);

      var quickCaptureTapped = false;
      await tester.pumpWidget(
        _wrapApp(
          AgentScreen(
            api: api,
            isMobile: true,
            location: agentLocation(AgentView.conversation, conversation: 'c2'),
            onOpenQuickCapture: () => quickCaptureTapped = true,
          ),
        ),
      );
      await tester.pumpAndSettle();

      // Status strip appears because Bypass is on and context usage is 72% (>= 60%).
      expect(
        find.byKey(const ValueKey('agent-mobile-composer-status-strip')),
        findsOneWidget,
      );
      expect(find.byKey(const ValueKey('agent-mobile-status-bypass')), findsOneWidget);
      expect(find.byKey(const ValueKey('agent-mobile-status-context')), findsOneWidget);

      // Plus button is 40x40; send button is 36x36.
      final plusBtn = find.byKey(const ValueKey('agent-mobile-composer-plus'));
      final sendBtn = find.byKey(const ValueKey('agent-mobile-composer-send'));
      expect(tester.getSize(plusBtn), const Size(40, 40));
      expect(tester.getSize(sendBtn), const Size(36, 36));

      // Tapping [+] opens the thumb-friendly Control Bottom Sheet.
      await tester.tap(plusBtn);
      await tester.pumpAndSettle();

      expect(find.byKey(const ValueKey('agent-mobile-composer-sheet')), findsOneWidget);
      expect(find.text('随手记卡片'), findsOneWidget);
      expect(find.text('选择图片/文件'), findsOneWidget);
      expect(find.text('引用文档 (@)'), findsOneWidget);
      expect(find.text('引用收集卡片'), findsOneWidget);
      expect(find.text('应用技能 (/)'), findsOneWidget);
      expect(find.text('模型与思考力度'), findsOneWidget);
      expect(find.text('审批模式'), findsOneWidget);
      expect(find.text('上下文用量与压缩'), findsOneWidget);

      await tester.tap(find.byKey(const ValueKey('agent-composer-sheet-quick-capture')));
      await tester.pumpAndSettle();
      expect(quickCaptureTapped, isTrue);
    },
  );

  testWidgets(
    '5. FoldableWide (840x590, isMobile: true) renders 268dp collapsible touch session list + inline model pill',
    (tester) async {
      tester.view.physicalSize = const Size(840, 590);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      final api = _AgentMobileRedesignApi(
        conversations: _sampleConversations(),
      );
      addTearDown(api.events.close);

      await tester.pumpWidget(
        _wrapApp(
          AgentScreen(
            api: api,
            isMobile: true,
            location: agentLocation(AgentView.conversation, conversation: 'c2'),
          ),
        ),
      );
      await tester.pumpAndSettle();

      // Left 268dp collapsible touch-native session pane (268dp inner glass + 12dp outer margin).
      final pane = find.byKey(const ValueKey('agent-foldable-session-pane'));
      expect(pane, findsOneWidget);
      expect(
        tester.getSize(find.byType(AgentConversationList)).width,
        closeTo(268.0, 2.0),
      );
      expect(find.byType(AgentConversationList), findsOneWidget);
      expect(find.byKey(const ValueKey('agent-touch-drawer-footer')), findsOneWidget);
      expect(find.text('定时任务'), findsOneWidget);
      expect(find.text('Agent 设置'), findsOneWidget);

      // Right pane has 48dp foldable header + inline model pill inside single-row composer.
      expect(
        find.byKey(const ValueKey('agent-foldable-conversation-header')),
        findsOneWidget,
      );
      expect(
        find.byKey(const ValueKey('agent-foldable-inline-model-pill')),
        findsOneWidget,
      );

      // Collapse session pane via header toggle.
      await tester.tap(
        find.byKey(const ValueKey('agent-foldable-toggle-sidebar')),
      );
      await tester.pumpAndSettle();
      expect(pane, findsNothing);
    },
  );

  testWidgets(
    '6. Full-width 92% bottom sheet workspace overlay on compact (<720dp) + Desktop (1280x800) zero regression',
    (tester) async {
      // Part A: Compact mobile workspace overlay renders as full-width 92% bottom sheet.
      tester.view.physicalSize = const Size(424, 622);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      final compactApi = _AgentMobileRedesignApi(
        conversations: _sampleConversations(),
        tasks: const [
          {
            'id': 'task-ws-1',
            'conversationId': 'c2',
            'goal': '生成图表',
            'status': 'completed',
            'answer': '已生成产物。',
            'workspaceOutputs': [
              {
                'id': 'out-1',
                'fileName': 'summary.md',
                'relativePath': 'outputs/summary.md',
                'version': 1,
                'mimeType': 'text/markdown',
              },
            ],
          },
        ],
        workspaceOutputs: const [
          {
            'id': 'out-1',
            'fileName': 'summary.md',
            'relativePath': 'outputs/summary.md',
            'version': 1,
            'mimeType': 'text/markdown',
          },
        ],
      );
      addTearDown(compactApi.events.close);

      await tester.pumpWidget(
        _wrapApp(
          AgentScreen(
            api: compactApi,
            isMobile: true,
            location: agentLocation(AgentView.conversation, conversation: 'c2'),
          ),
        ),
      );
      await tester.pumpAndSettle();

      // Open workspace via Overview hub -> outputs row.
      await tester.tap(find.byKey(const ValueKey('agent-overview-trigger')));
      await tester.pumpAndSettle();
      final outputsRow = find.byKey(const ValueKey('agent-overview-row-outputs'));
      expect(outputsRow, findsOneWidget);
      await tester.tap(outputsRow);
      await tester.pumpAndSettle();
      final sheet = find.byKey(
        const ValueKey('agent-workspace-mobile-sheet'),
      );
      expect(sheet, findsOneWidget);
      final rect = tester.getRect(sheet);
      expect(rect.width, closeTo(424.0, 1.0));
      expect(rect.height, closeTo(622.0 * 0.92, 2.0));
      expect(
        find.descendant(of: sheet, matching: find.byType(KbSheetGrabber)),
        findsOneWidget,
      );

      final grabber = find.descendant(
        of: sheet,
        matching: find.byType(KbSheetGrabber),
      );
      final drag = await tester.startGesture(tester.getCenter(grabber));
      await drag.moveBy(const Offset(0, 24));
      await drag.moveBy(const Offset(0, 46));
      await tester.pump();
      final dragged = tester.getRect(sheet).top;
      expect(dragged, greaterThan(rect.top + 40));
      await drag.up();
      await tester.pump();
      expect(tester.getRect(sheet).top, closeTo(dragged, 0.1));
      await tester.pump(const Duration(milliseconds: 16));
      expect(tester.getRect(sheet).top, inExclusiveRange(rect.top, dragged));
      await tester.pumpAndSettle();
      expect(tester.getRect(sheet).top, closeTo(rect.top, 0.1));

      // Part B: Desktop (1280x800, macOS) keeps existing desktop AgentHome and toolbar unchanged.
      tester.view.physicalSize = const Size(1280, 800);
      final desktopApi = _AgentMobileRedesignApi(
        conversations: _sampleConversations(),
      );
      addTearDown(desktopApi.events.close);

      await tester.pumpWidget(
        _wrapApp(
          AgentScreen(
            api: desktopApi,
            location: agentLocation(AgentView.home),
          ),
          platform: TargetPlatform.macOS,
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('有什么可以帮你？'), findsOneWidget);
      expect(find.byType(AgentComposerToolbar), findsOneWidget);
      expect(find.byKey(const ValueKey('agent-mobile-composer-row')), findsNothing);
    },
  );
}
