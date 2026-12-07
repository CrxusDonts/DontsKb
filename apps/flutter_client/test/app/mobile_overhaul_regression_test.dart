import 'dart:async';

import 'package:dio/dio.dart';
import 'package:dontskb_client/app/document_search.dart';
import 'package:dontskb_client/app/login_screen.dart';
import 'package:dontskb_client/app/workspace_theme.dart';
import 'package:dontskb_client/data/api_client.dart';
import 'package:dontskb_client/data/asset_service.dart';
import 'package:dontskb_client/data/session.dart';
import 'package:dontskb_client/features/agent/agent_citations.dart';
import 'package:dontskb_client/features/agent/agent_composer_card.dart';
import 'package:dontskb_client/features/agent/agent_context_meter.dart';
import 'package:dontskb_client/features/agent/agent_controller.dart';
import 'package:dontskb_client/features/agent/agent_conversation_header.dart';
import 'package:dontskb_client/features/agent/agent_location.dart';
import 'package:dontskb_client/features/agent/agent_protocol.dart';
import 'package:dontskb_client/features/agent/agent_screen.dart';
import 'package:dontskb_client/features/agent/agent_thread_view.dart';
import 'package:dontskb_client/features/agent/agent_user_input_card.dart';
import 'package:dontskb_client/features/blog/blog_api.dart';
import 'package:dontskb_client/features/blog/blog_tag_manager.dart';
import 'package:dontskb_client/features/captures/capture_widgets.dart';
import 'package:dontskb_client/features/captures/captures_screen.dart';
import 'package:dontskb_client/features/documents/document_history_dialog.dart';
import 'package:dontskb_client/platform/html_editor_dialog.dart';
import 'package:dontskb_client/ui/core/ui_core.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

Widget _wrapViewport(Widget child) => buildWorkspaceShadApp(
  themeMode: ThemeMode.light,
  appBuilder: (_) => MaterialApp(
    theme: workspaceTheme(Brightness.light),
    builder: (_, inner) => ShadAppBuilder(child: inner),
    home: Scaffold(body: child),
  ),
);

class _NullSessionStore implements SessionStore {
  @override
  Future<void> delete(String origin) async {}

  @override
  Future<String?> read(String origin) async => null;

  @override
  Future<void> write(String origin, String token) async {}
}

class _OverhaulMockApi extends ApiClient {
  _OverhaulMockApi() : super(origin: Uri.parse('https://example.test'));

  final StreamController<List<int>> events =
      StreamController<List<int>>.broadcast();

  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    if (path == '/api/v1/captures') {
      final view = query?['view'] ?? 'inbox';
      return {
        'items': [
          {
            'id': 'cap-$view-1',
            'kind': 'note',
            'displayTitle': '移动端收集测试卡片',
            'rawText': '用于验证 360px 窄屏单入口 FAB 与过滤条布局。',
            'excerpt': '用于验证 360px 窄屏单入口 FAB 与过滤条布局。',
            'status': 'ready',
            'pinned': false,
            'archived': false,
            'tags': ['设计', '移动端'],
            'assets': <Object>[],
            'entries': <Object>[],
            'createdAt': '2026-12-05T08:00:00Z',
            'updatedAt': '2026-12-05T08:00:00Z',
          },
        ],
        'nextCursor': null,
      };
    }
    if (path == '/api/v1/captures/stats') {
      return {'total': 5, 'inbox': 3, 'pinned': 1, 'archived': 1, 'trashed': 0};
    }
    if (path == '/api/v1/captures/tags') {
      return [
        {'name': '设计', 'count': 2},
        {'name': '移动端', 'count': 3},
      ];
    }
    if (path == '/api/v1/documents/doc-1/versions') {
      return {
        'items': [
          {'revision': 2, 'title': '文档修订 2', 'savedAt': '2026-12-05T08:30:00Z'},
          {'revision': 1, 'title': '文档修订 1', 'savedAt': '2026-12-04T08:30:00Z'},
        ],
        'nextCursor': null,
      };
    }
    if (path == '/api/v1/documents/doc-1/versions/2' ||
        path == '/api/v1/documents/doc-1/versions/1') {
      return {
        'revision': path.endsWith('/2') ? 2 : 1,
        'title': path.endsWith('/2') ? '文档修订 2' : '文档修订 1',
        'content': {
          'schemaVersion': 4,
          'editor': {
            'type': 'doc',
            'content': [
              {
                'type': 'paragraph',
                'attrs': {'blockId': 'b-1'},
                'content': [
                  {'type': 'text', 'text': '历史正文段落内容'},
                ],
              },
            ],
          },
        },
      };
    }
    if (path == '/api/v1/search') {
      return {'items': <Object>[]};
    }
    if (path == '/api/v1/publishing/tags') {
      return {
        'items': [
          {'slug': 'flutter', 'name': 'Flutter', 'count': 4},
          {'slug': 'mobile-ui', 'name': '移动端设计', 'count': 2},
        ],
        'total': 2,
      };
    }
    if (path == '/api/v1/publishing/posts') {
      return {
        'items': [
          {
            'id': 'post-1',
            'revision': 3,
            'metadata': {'title': '移动端排版实践'},
          },
        ],
        'total': 1,
      };
    }
    if (path == '/api/v1/agent/conversations') {
      return [
        {
          'id': 'conv-1',
          'title': '移动界面优化长标题会话检查',
          'updatedAt': '2026-12-05T08:00:00Z',
        },
      ];
    }
    if (path == '/api/v1/agent/approval-settings') {
      return {'defaultMode': 'default'};
    }
    if (path == '/api/v1/agent/conversations/conv-1/snapshot') {
      return {
        'conversation': {
          'id': 'conv-1',
          'title': '移动界面优化长标题会话检查',
          'approvalMode': 'default',
        },
        'tasks': [
          {
            'id': 'task-1',
            'conversationId': 'conv-1',
            'goal': '帮我检查上下文占用',
            'goalRevision': 1,
            'status': 'completed',
            'answer': '已完成排查。',
            'createdAt': '2026-12-05T08:00:00Z',
          },
        ],
        'messages': <Object>[],
        'references': <Object>[],
        'sequence': 1,
        'contextUsage': {
          'usedTokens': 2800,
          'meterMaxTokens': 1000000,
          'hardWindowTokens': 1000000,
          'triggerTokens': 160000,
          'windowSource': 'configured',
          'estimationMode': 'exact',
          'modelName': 'gemini-4-hydrogen',
          'canCompact': false,
          'compactDisabledReason': '对话轮次较少，暂无需压缩',
        },
      };
    }
    if (path == '/api/v1/agent/conversations/conv-1/schedules') {
      return const <Object>[];
    }
    if (path == '/api/v1/agent/model-profiles') {
      return {
        'revision': 1,
        'defaultSource': 'personal',
        'defaultProfileId': 'p1',
        'items': [
          {
            'id': 'p1',
            'name': 'Gemini 4 Hydrogen',
            'modelName': 'gemini-4-hydrogen',
            'providerId': 'prov-1',
            'providerName': 'Google',
            'enabled': true,
            'archived': false,
          },
        ],
      };
    }
    if (path == '/api/v1/agent/conversations/conv-1/model') {
      return {
        'revision': 1,
        'selection': {'source': 'personal', 'profileId': 'p1'},
      };
    }
    return <String, dynamic>{};
  }

  @override
  Stream<List<int>> stream(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) => events.stream;
}

void main() {
  setUp(() => KbMotion.disableContinuousAnimations = true);
  tearDown(() => KbMotion.disableContinuousAnimations = false);

  testWidgets(
    'CaptureActionButton centers label text vertically inside button bounds',
    (tester) async {
      await tester.pumpWidget(
        _wrapViewport(
          Center(
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                CaptureActionButton(
                  label: '保存',
                  primary: true,
                  onPressed: () {},
                ),
                const SizedBox(width: 8),
                CaptureActionButton(label: '取消', onPressed: () {}),
              ],
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      final saveButton = find.widgetWithText(CaptureActionButton, '保存');
      final saveText = find.descendant(
        of: saveButton,
        matching: find.text('保存'),
      );
      final buttonRect = tester.getRect(saveButton);
      final textRect = tester.getRect(saveText);
      expect(buttonRect.height, greaterThanOrEqualTo(32));
      expect((textRect.center.dy - buttonRect.center.dy).abs(), lessThan(2.5));
    },
  );

  testWidgets(
    'CaptureActionButton shrink-wraps inside Center, Align, and Wrap without expanding to full width',
    (tester) async {
      tester.view.physicalSize = const Size(720, 800);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      await tester.pumpWidget(
        _wrapViewport(
          Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Center(
                child: CaptureActionButton(label: '加载更多', onPressed: () {}),
              ),
              const SizedBox(height: 12),
              Align(
                alignment: Alignment.centerLeft,
                child: CaptureActionButton(
                  label: '打开原链接',
                  compact: true,
                  onPressed: () {},
                ),
              ),
              const SizedBox(height: 12),
              Wrap(
                spacing: 8,
                children: [
                  CaptureActionButton(
                    label: '重试',
                    compact: true,
                    onPressed: () {},
                  ),
                  CaptureActionButton(
                    label: '返回',
                    compact: true,
                    onPressed: () {},
                  ),
                ],
              ),
            ],
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);

      final loadMoreRect = tester.getRect(
        find.widgetWithText(CaptureActionButton, '加载更多'),
      );
      final openLinkRect = tester.getRect(
        find.widgetWithText(CaptureActionButton, '打开原链接'),
      );
      final retryRect = tester.getRect(
        find.widgetWithText(CaptureActionButton, '重试'),
      );
      final backRect = tester.getRect(
        find.widgetWithText(CaptureActionButton, '返回'),
      );

      expect(loadMoreRect.width, lessThan(160.0));
      expect(openLinkRect.width, lessThan(160.0));
      expect(retryRect.width, lessThan(120.0));
      expect(backRect.width, lessThan(120.0));
      expect((retryRect.center.dy - backRect.center.dy).abs(), lessThan(2.0));
      expect(retryRect.right, lessThanOrEqualTo(backRect.left + 0.5));
    },
  );

  testWidgets(
    'AgentInlineCitationChip renders tightly inline (< 60px wide) at 360x800 without stretching',
    (tester) async {
      tester.view.physicalSize = const Size(360, 800);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      final snapshot = AgentSnapshot(
        {'id': 'conv-cite', 'title': '引用排版'},
        [
          {
            'id': 'task-1',
            'conversationId': 'conv-cite',
            'goal': '验证内联引用不撑满整行',
            'goalRevision': 1,
            'status': 'completed',
            'answer': '这一句以紧贴正文的内联引用结尾[1](dontskb-material:mat-1)，绝不单独占满一整行。',
            'usedSources': [
              {
                'sourceTaskId': 'task-1',
                'material': {
                  'id': 'mat-1',
                  'title': '移动端排版规范',
                  'documentId': 'doc-1',
                  'revision': 2,
                  'card': {'kind': 'document', 'summary': '内联角标应保持紧凑宽度'},
                },
              },
            ],
            'createdAt': '2026-12-05T08:00:00Z',
          },
        ],
        1,
      );

      await tester.pumpWidget(
        _wrapViewport(
          AgentThreadView(
            snapshot: snapshot,
            compact: true,
            onShowMaterial: (_) {},
            runBuilder: (_, _, answer, _) => answer ?? const SizedBox.shrink(),
          ),
        ),
      );
      await tester.pumpAndSettle();

      final chip = find.byType(AgentInlineCitationChip);
      expect(chip, findsOneWidget);
      final size = tester.getSize(chip);
      expect(size.width, lessThan(60.0));
      expect(size.height, lessThan(32.0));
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets(
    'AgentComposerCard keeps slim single-row pill (context meter in [+] sheet, absent from header) at 360x800',
    (tester) async {
      tester.view.physicalSize = const Size(360, 800);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      final api = _OverhaulMockApi();
      addTearDown(api.events.close);
      await tester.pumpWidget(
        _wrapViewport(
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

      final composerFinder = find.byType(AgentComposerCard);
      final headerFinder = find.byType(AgentConversationHeader);
      expect(composerFinder, findsOneWidget);
      expect(headerFinder, findsOneWidget);

      // ContextMeter is absent from top header AND hidden from default single-row pill (<60% usage).
      final meterInHeader = find.descendant(
        of: headerFinder,
        matching: find.byType(AgentContextMeter),
      );
      expect(meterInHeader, findsNothing);
      expect(
        find.byKey(const ValueKey('agent-mobile-composer-row')),
        findsOneWidget,
      );
      expect(
        find.byKey(const ValueKey('agent-mobile-composer-status-strip')),
        findsNothing,
      );

      // Single-row alignment: [+] button and send button share one horizontal band.
      final plusFinder = find.byKey(
        const ValueKey('agent-mobile-composer-plus'),
      );
      final sendFinder = find.descendant(
        of: composerFinder,
        matching: find.byTooltip('发送'),
      );
      expect(plusFinder, findsOneWidget);
      expect(sendFinder, findsOneWidget);
      expect(
        (tester.getCenter(plusFinder).dy - tester.getCenter(sendFinder).dy)
            .abs(),
        lessThan(6.0),
      );

      // Tapping [+] opens the control sheet exposing context usage, model, and approval mode.
      await tester.tap(plusFinder);
      await tester.pumpAndSettle();
      expect(
        find.byKey(const ValueKey('agent-composer-sheet-context')),
        findsOneWidget,
      );
      expect(
        find.byKey(const ValueKey('agent-composer-sheet-model')),
        findsOneWidget,
      );
      expect(
        find.byKey(const ValueKey('agent-composer-sheet-approval')),
        findsOneWidget,
      );
      expect(tester.takeException(), isNull);
      await tester.pumpWidget(const SizedBox.shrink());
    },
  );

  test('AgentSnapshot.apply live-syncs contextUsage and falls back to latestInputTokens', () {
    final initial = AgentSnapshot(
      {'id': 'conv-1', 'title': '同步测试'},
      const <Map<String, dynamic>>[
        {
          'id': 'task-1',
          'conversationId': 'conv-1',
          'goal': '测试',
          'goalRevision': 1,
          'status': 'running',
        },
        {
          'id': 'task-2',
          'conversationId': 'conv-1',
          'goal': '继续',
          'goalRevision': 1,
          'status': 'running',
        },
      ],
      1,
      contextUsage: const {
        'usedTokens': 2000,
        'meterMaxTokens': 1000000,
        'hardWindowTokens': 1000000,
        'triggerTokens': 160000,
        'estimationMode': 'estimated',
      },
    );

    final withPayloadUsage = initial.apply(
      AgentEvent('conv-1', 'task-1', 2, 'result', {
        'task': {
          'id': 'task-1',
          'conversationId': 'conv-1',
          'goal': '测试',
          'goalRevision': 1,
          'status': 'completed',
        },
        'contextUsage': {
          'usedTokens': 14500,
          'meterMaxTokens': 1000000,
          'hardWindowTokens': 1000000,
          'triggerTokens': 160000,
          'estimationMode': 'exact',
        },
      }),
    );
    expect(withPayloadUsage.contextUsage?['usedTokens'], 14500);
    expect(withPayloadUsage.contextUsage?['estimationMode'], 'exact');

    final withLatestInputTokens = withPayloadUsage.apply(
      AgentEvent('conv-1', 'task-2', 3, 'activity', {
        'task': {
          'id': 'task-2',
          'conversationId': 'conv-1',
          'goal': '继续',
          'goalRevision': 1,
          'status': 'running',
          'executionUsage': {'latestInputTokens': 28900},
        },
      }),
    );
    expect(withLatestInputTokens.contextUsage?['usedTokens'], 28900);
    expect(withLatestInputTokens.contextUsage?['estimationMode'], 'exact');
  });

  testWidgets(
    'CapturesScreen on 360x800 shows single + 随手记 FAB without duplicate create entries or overflow in 随便看看',
    (tester) async {
      tester.view.physicalSize = const Size(360, 800);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      final api = _OverhaulMockApi();
      await tester.pumpWidget(
        _wrapViewport(
          CapturesScreen(api: api, onOpenDocument: (_) {}, onOpenAgent: (_) {}),
        ),
      );
      await tester.pumpAndSettle();

      // Single create entry: FAB only (no inline quick bar, no topbar "+ 收集").
      expect(
        find.byKey(const ValueKey('mobile-quick-capture-fab')),
        findsOneWidget,
      );
      expect(find.text('+ 收集'), findsNothing);
      expect(find.text('粘贴链接、留下摘录，或写下一个念头…'), findsNothing);
      expect(find.text('瀑布流'), findsNothing);
      expect(tester.takeException(), isNull);

      // Switch to 随便看看 via horizontal chip strip — must show 换一批 with zero overflow.
      await tester.tap(find.text('随便看看'));
      await tester.pumpAndSettle();
      expect(find.text('换一批'), findsOneWidget);
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets(
    'LoginScreen, SettingsRow, KbBanner, DocumentSearchDialog, DocumentHistoryDialog, BlogTagManager, and HtmlEditorDialog render with zero overflow at 360x800',
    (tester) async {
      tester.view.physicalSize = const Size(360, 800);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      final api = _OverhaulMockApi();

      // 1. LoginScreen
      final session = SessionController(
        origin: Uri.parse('https://example.test'),
        store: _NullSessionStore(),
      );
      addTearDown(session.dispose);
      await tester.pumpWidget(_wrapViewport(LoginScreen(session: session)));
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);

      // 2. SettingsRow + KbBanner compact stacking
      await tester.pumpWidget(
        _wrapViewport(
          SingleChildScrollView(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                KbBanner(
                  message: '同步遇到临时网络异常，稍后会自动重试并保留当前未提交草稿。',
                  tone: KbStatusTone.warning,
                  trailing: ShadButton.outline(
                    size: ShadButtonSize.sm,
                    onPressed: () {},
                    child: const Text('立即重试同步'),
                  ),
                ),
                const SizedBox(height: 12),
                SettingsGroup(
                  title: '账户与导出',
                  children: [
                    SettingsRow(
                      title: '工作区数据导出',
                      description: '打包导出全部文档与附件归档文件以便本地长期留存。',
                      trailing: ShadButton.outline(
                        size: ShadButtonSize.sm,
                        onPressed: () {},
                        child: const Text('选择导出范围'),
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      // Trailing button stacks below title on compact width (< 420px).
      expect(
        tester.getTopLeft(find.text('选择导出范围')).dy,
        greaterThan(tester.getBottomLeft(find.text('工作区数据导出')).dy),
      );
      expect(
        tester.getTopLeft(find.text('立即重试同步')).dy,
        greaterThan(tester.getTopLeft(find.textContaining('同步遇到临时网络异常')).dy),
      );
      expect(tester.takeException(), isNull);

      // 3. DocumentSearchDialog compact layout
      await tester.pumpWidget(_wrapViewport(DocumentSearchDialog(api: api)));
      await tester.pumpAndSettle();
      expect(find.text('Esc'), findsNothing);
      expect(tester.takeException(), isNull);

      // 4. DocumentHistoryDialog two-step mobile navigation (list -> diff -> back)
      await tester.pumpWidget(
        _wrapViewport(
          DocumentHistoryDialog(
            api: api,
            documentId: 'doc-1',
            currentTitle: '当前标题',
            currentContent: const {'type': 'doc', 'content': <Object>[]},
            onRestore: (_) {},
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.textContaining('文档修订 2'), findsOneWidget);
      await tester.tap(find.textContaining('文档修订 2'));
      await tester.pumpAndSettle();
      final backBtn = find.byKey(const ValueKey('history-back-to-list'));
      expect(backBtn, findsOneWidget);
      await tester.tap(backBtn);
      await tester.pumpAndSettle();
      expect(find.textContaining('文档修订 1'), findsOneWidget);
      expect(tester.takeException(), isNull);

      // 5. AgentUserInputCard multi-question ASK card at 360x800 (no overflow, desktop 1..9 keycaps hidden)
      final askController = AgentController(api);
      addTearDown(askController.dispose);
      final askProposal = <String, dynamic>{
        'id': 'prop-ask-1',
        'conversationId': 'conv-1',
        'taskId': 'task-1',
        'kind': 'user_input',
        'status': 'pending',
        'summary': '需要你确认两个关键移动端排版取舍',
      };
      final askDetail = <String, dynamic>{
        'proposal': askProposal,
        'userInput': {
          'title': '需要你的决定',
          'questions': [
            {
              'id': 'q1',
              'header': '导航顺序',
              'question': '底部导航希望采用哪种排序？',
              'options': [
                {
                  'label': '首页优先',
                  'description': '与桌面端侧边栏一致',
                  'recommended': true,
                },
                {'label': '收集箱优先', 'description': '强调随手记'},
              ],
            },
            {
              'id': 'q2',
              'header': '输入框高度',
              'question': '默认单行还是两行高度？',
              'options': [
                {'label': '紧凑单行', 'description': '给对话留出最大阅读空间'},
              ],
            },
          ],
        },
      };
      await tester.pumpWidget(
        _wrapViewport(
          SingleChildScrollView(
            padding: const EdgeInsets.all(12),
            child: AgentUserInputCard(
              controller: askController,
              proposal: askProposal,
              initialDetail: askDetail,
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('第 1 / 2 题'), findsOneWidget);
      expect(tester.takeException(), isNull);

      // 6. BlogTagManager compact popup menu + wrapping batch footer
      await tester.pumpWidget(
        _wrapViewport(
          BlogTagManager(
            api: BlogApi(api),
            blocked: false,
            onBusyChanged: (_) {},
            onNeedsRefreshChanged: (_) {},
            onChanged: () async {},
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(
        find.byKey(const ValueKey('blog-tag-menu-flutter')),
        findsOneWidget,
      );
      await tester.tap(find.byKey(const ValueKey('blog-tag-flutter')));
      await tester.pumpAndSettle();
      expect(find.text('移动端排版实践'), findsOneWidget);
      expect(tester.takeException(), isNull);

      // 6. HtmlEditorDialog fullscreen on compact mobile
      await tester.pumpWidget(
        _wrapViewport(HtmlEditorDialog(assets: AssetService(api))),
      );
      await tester.pumpAndSettle();
      expect(find.byType(Dialog), findsOneWidget);
      expect(find.text('添加 HTML'), findsOneWidget);
      expect(tester.takeException(), isNull);
    },
  );
}
