import 'dart:async';

import 'package:dio/dio.dart';
// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:gpt_markdown/gpt_markdown.dart';
import 'package:skeletonizer/skeletonizer.dart';

import 'package:dontskb_client/app/workspace_shell.dart';
import 'package:dontskb_client/app/workspace_theme.dart';
import 'package:dontskb_client/data/api_client.dart';
import 'package:dontskb_client/features/agent/agent_composer_card.dart';
import 'package:dontskb_client/features/agent/agent_conversation_list.dart';
import 'package:dontskb_client/features/agent/agent_message_stream.dart';
import 'package:dontskb_client/features/agent/agent_screen.dart';
import 'package:dontskb_client/ui/core/ui_core.dart';

class _HeroRedesignApi extends ApiClient {
  _HeroRedesignApi({this.conversations = const [], this.tasks = const []})
    : super(origin: Uri.parse('http://localhost'));

  final List<Map<String, dynamic>> conversations;
  final List<Map<String, dynamic>> tasks;
  final StreamController<List<int>> events =
      StreamController<List<int>>.broadcast();
  int createCount = 0;
  Completer<void>? createGate;
  final List<Map<String, dynamic>> modelPuts = <Map<String, dynamic>>[];
  final List<Map<String, dynamic>> submittedTasks = <Map<String, dynamic>>[];
  String? selectedProfileId = 'p1';

  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    if (path == '/api/v1/agent/conversations') {
      return conversations;
    }
    if (path == '/api/v1/agent/model-profiles') {
      return {
        'revision': 5,
        'defaultProfileId': 'p1',
        'items': [
          {
            'id': 'p1',
            'name': '默认模型 A',
            'enabled': true,
            'archived': false,
            'configurationVersionId': 'v1',
            'revision': 1,
          },
          {
            'id': 'p2',
            'name': '深度推理模型 B',
            'enabled': true,
            'archived': false,
            'configurationVersionId': 'v2',
            'revision': 2,
          },
        ],
      };
    }
    if (path.endsWith('/model')) {
      return {
        'revision': 1,
        'selection': {'source': 'personal', 'profileId': selectedProfileId},
      };
    }
    if (path.endsWith('/snapshot')) {
      final id = path.split('/')[4];
      return {
        'conversation': {'id': id, 'title': '新会话'},
        'sequence': 1,
        'tasks': tasks,
      };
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
    if (path == '/api/v1/agent/conversations') {
      createCount++;
      if (createGate case final gate?) {
        await gate.future;
      }
      return {'id': 'hero-conv-$createCount', 'title': '新会话'};
    }
    if (path.endsWith('/tasks')) {
      final body = Map<String, dynamic>.from(data as Map);
      submittedTasks.add(body);
      return {'id': 'task-${submittedTasks.length}'};
    }
    return const <String, Object?>{};
  }

  @override
  Future<Object?> put(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    if (path.endsWith('/model')) {
      final body = Map<String, dynamic>.from(data as Map);
      modelPuts.add(body);
      final selection = Map<String, dynamic>.from(body['selection'] as Map);
      selectedProfileId = selection['profileId'] as String?;
      return {'revision': 2, 'selection': selection};
    }
    return const <String, Object?>{};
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
    'Hero empty state fills suggestions without auto-sending and auto-creates conversation on first send',
    (tester) async {
      await tester.binding.setSurfaceSize(const Size(1200, 860));
      addTearDown(() => tester.binding.setSurfaceSize(null));

      final api = _HeroRedesignApi();
      await tester.pumpWidget(
        buildWorkspaceShadApp(
          themeMode: ThemeMode.light,
          appBuilder: (context) => MaterialApp(
            theme: workspaceTheme(Brightness.light),
            home: Scaffold(body: AgentScreen(api: api)),
          ),
        ),
      );
      await tester.pumpAndSettle();

      // Hero heading & 3 suggestion cards visible.
      expect(find.text('今天想完成什么？'), findsOneWidget);
      expect(find.byType(AgentHeroEmptyState), findsOneWidget);
      expect(find.text('梳理一篇主题笔记'), findsOneWidget);
      expect(find.text('整理最近收集'), findsOneWidget);
      expect(find.text('调研并形成草稿'), findsOneWidget);

      // Clicking a suggestion fills draft without auto-sending.
      await tester.tap(find.text('梳理一篇主题笔记'));
      await tester.pumpAndSettle();
      expect(api.createCount, 0);
      expect(api.submittedTasks, isEmpty);
      final composerField = find.byWidgetPredicate(
        (w) =>
            w is TextField &&
            (w.decoration?.hintText?.startsWith('向 Agent 提问') ?? false),
      );
      expect(
        tester.widget<TextField>(composerField).controller!.text,
        contains('主题笔记大纲'),
      );

      // Choose another model right from Hero composer.
      await tester.tap(find.byKey(const ValueKey('agent-model-picker')));
      await tester.pumpAndSettle();
      await tester.tap(find.text('深度推理模型 B').last);
      await tester.pumpAndSettle();

      // Send auto-creates conversation, applies selected model, and submits task.
      await tester.tap(find.byTooltip('发送'));
      await tester.pumpAndSettle();
      expect(api.createCount, 1);
      expect(api.modelPuts, hasLength(1));
      expect((api.modelPuts.single['selection'] as Map)['profileId'], 'p2');
      expect(api.submittedTasks, hasLength(1));
      expect(api.submittedTasks.single['goal'], contains('主题笔记大纲'));

      await tester.pumpWidget(const SizedBox.shrink());
      await api.events.close();
      await tester.pump(const Duration(seconds: 31));
    },
  );

  testWidgets(
    'AgentScreen adopts WorkspaceSidebarFrame with sidebarHeader and restores sidebar when hideSidebar flips back to false',
    (tester) async {
      await tester.binding.setSurfaceSize(const Size(1100, 800));
      addTearDown(() => tester.binding.setSurfaceSize(null));

      final api = _HeroRedesignApi();
      Widget buildHost({required bool hideSidebar}) => MaterialApp(
        theme: workspaceTheme(Brightness.light),
        home: Scaffold(
          body: AgentScreen(
            api: api,
            hideSidebar: hideSidebar,
            sidebarHeader: const Text('自定义顶部插槽'),
            sidebarFooter: const Text('自定义底部插槽'),
          ),
        ),
      );

      await tester.pumpWidget(buildHost(hideSidebar: false));
      await tester.pumpAndSettle();
      expect(find.byType(WorkspaceSidebarFrame), findsOneWidget);
      expect(find.byType(AgentConversationList), findsOneWidget);
      expect(find.text('自定义顶部插槽'), findsOneWidget);
      expect(find.text('自定义底部插槽'), findsOneWidget);
      expect(find.byTooltip('隐藏会话'), findsNothing);

      // Hide sidebar -> sidebar collapses.
      await tester.pumpWidget(buildHost(hideSidebar: true));
      await tester.pumpAndSettle();
      expect(find.byType(AgentConversationList), findsNothing);
      expect(find.byTooltip('隐藏会话'), findsNothing);
      expect(find.byTooltip('显示会话'), findsNothing);

      // Flip hideSidebar back to false -> sidebar restores cleanly.
      await tester.pumpWidget(buildHost(hideSidebar: false));
      await tester.pumpAndSettle();
      expect(find.byType(WorkspaceSidebarFrame), findsOneWidget);
      expect(find.byType(AgentConversationList), findsOneWidget);
      expect(find.text('自定义顶部插槽'), findsOneWidget);

      await tester.pumpWidget(const SizedBox.shrink());
      await api.events.close();
      await tester.pump(const Duration(seconds: 31));
    },
  );

  testWidgets(
    'native stream renders GptMarkdown code block with copy button and shows jump-to-latest pill when scrolled up',
    (tester) async {
      await tester.binding.setSurfaceSize(const Size(1100, 760));
      addTearDown(() => tester.binding.setSurfaceSize(null));

      final copied = <String>[];
      tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(
        SystemChannels.platform,
        (call) async {
          if (call.method == 'Clipboard.setData') {
            copied.add('${(call.arguments as Map)['text']}');
          }
          return null;
        },
      );
      addTearDown(
        () => tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(
          SystemChannels.platform,
          null,
        ),
      );

      final longAnswer = [
        '# 架构梳理',
        '',
        '```dart',
        'void hello() => print("hi");',
        '```',
        '',
        for (var i = 0; i < 36; i++) '第 $i 段详细分析说明，用于拉长滚动流以验证吸底与回到最新浮标。',
      ].join('\n');

      final api = _HeroRedesignApi(
        conversations: [
          {
            'id': 'c1',
            'title': '长文会话',
            'updatedAt': DateTime.now().toUtc().toIso8601String(),
          },
        ],
        tasks: [
          {
            'id': 't1',
            'goal': '帮我梳理架构并给出代码示例',
            'goalRevision': 1,
            'status': 'completed',
            'answer': longAnswer,
          },
        ],
      );

      await tester.pumpWidget(
        MaterialApp(
          theme: workspaceTheme(Brightness.light),
          home: Scaffold(body: AgentScreen(api: api)),
        ),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.text('长文会话'));
      await tester.pumpAndSettle();

      expect(find.byType(AgentMessageStream), findsOneWidget);
      expect(find.byType(SelectionArea), findsOneWidget);
      expect(find.byType(GptMarkdown), findsOneWidget);

      // Scroll up to the top so the dark-header code block & jump-to-latest pill appear.
      final list = find.byKey(const ValueKey('agent-message-stream'));
      await tester.drag(list, const Offset(0, 1200));
      await tester.pumpAndSettle();
      expect(
        find.byKey(const ValueKey('agent-jump-to-latest')),
        findsOneWidget,
      );
      expect(find.text('回到最新'), findsOneWidget);

      // Scroll further up to see the code block and tap copy.
      await tester.drag(list, const Offset(0, 1200));
      await tester.pumpAndSettle();
      expect(find.text('dart'), findsOneWidget);
      await tester.tap(find.text('复制'));
      await tester.pump();
      expect(copied, contains(contains('void hello()')));

      // Tap jump-to-latest pill -> scrolls back to bottom and hides pill.
      await tester.tap(find.byKey(const ValueKey('agent-jump-to-latest')));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('agent-jump-to-latest')), findsNothing);

      await tester.pumpWidget(const SizedBox.shrink());
      await api.events.close();
      await tester.pump(const Duration(seconds: 31));
    },
  );

  testWidgets(
    'typing into hero composer while 新对话 creation is in flight preserves the draft',
    (tester) async {
      await tester.binding.setSurfaceSize(const Size(1200, 860));
      addTearDown(() => tester.binding.setSurfaceSize(null));

      final createGate = Completer<void>();
      final api = _HeroRedesignApi()..createGate = createGate;
      await tester.pumpWidget(
        MaterialApp(
          theme: workspaceTheme(Brightness.light),
          home: Scaffold(body: AgentScreen(api: api)),
        ),
      );
      await tester.pumpAndSettle();

      // Click 新对话 and type immediately before POST /conversations returns.
      await tester.tap(find.byTooltip('新对话'));
      await tester.pump();
      expect(api.createCount, 1);

      final composer = find.byWidgetPredicate(
        (w) =>
            w is TextField &&
            (w.decoration?.hintText?.startsWith('向 Agent 提问') ?? false),
      );
      await tester.enterText(composer, '切换设置后保留的输入');
      await tester.pump();

      // Complete conversation creation and verify the typed draft is not wiped.
      createGate.complete();
      await tester.pumpAndSettle();
      expect(tester.widget<TextField>(composer).controller!.text, '切换设置后保留的输入');

      await tester.pumpWidget(const SizedBox.shrink());
      await api.events.close();
      await tester.pump(const Duration(seconds: 31));
    },
  );

  testWidgets(
    'Warm Editorial markdown theme, visible skeleton containers, and truncated settings description',
    (tester) async {
      final kb = KbTokens.light;
      final markdownTheme = kbGptMarkdownTheme(kb);
      expect(markdownTheme.h1?.fontSize, 19);
      expect(markdownTheme.autoAddDividerLineAfterH1, isFalse);
      expect(markdownTheme.linkColor, kb.primary);

      const longDescription =
          '这是一段非常长的技能描述文本，用来验证在设置页列表行中会自动限制为两行并以省略号截断，避免整张卡片被长说明撑开影响排版均衡。';

      await tester.pumpWidget(
        MaterialApp(
          theme: workspaceTheme(Brightness.light),
          home: Scaffold(
            body: Column(
              children: const <Widget>[
                KbSkeleton(
                  enabled: true,
                  child: SizedBox(width: 120, height: 12),
                ),
                SettingsRow(
                  title: 'diagram-design',
                  description: longDescription,
                ),
              ],
            ),
          ),
        ),
      );

      final skeleton = tester.widget<Skeletonizer>(
        find.byWidgetPredicate((widget) => widget is Skeletonizer),
      );
      expect(skeleton.containersColor, isNull);

      final descriptionText = tester.widget<Text>(find.text(longDescription));
      expect(descriptionText.maxLines, 2);
      expect(descriptionText.overflow, TextOverflow.ellipsis);
    },
  );
}
