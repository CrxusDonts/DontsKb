import '../../support/agent_chart_delivery.dart';

import 'dart:async';
import 'dart:convert';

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
import 'package:dontskb_client/features/agent/agent_draft_start.dart';
import 'package:dontskb_client/features/agent/agent_thread_view.dart';
import 'package:dontskb_client/features/agent/agent_screen.dart';
import 'package:dontskb_client/features/agent/agent_location.dart';
import 'package:dontskb_client/features/agent/agent_submission_store.dart';
import 'package:dontskb_client/features/agent/agent_run_turn.dart';
import 'package:dontskb_client/features/agent/agent_waiting_queue.dart';
import 'package:dontskb_client/ui/core/ui_core.dart';

class _GatedSubmissionStore implements AgentSubmissionStore {
  final writeGate = Completer<void>();
  Map<String, dynamic>? record;

  @override
  Future<void> write(
    String origin,
    String owner,
    String conversation,
    Map<String, dynamic> body,
  ) async {
    await writeGate.future;
    record = Map.of(body);
  }

  @override
  Future<List<Map<String, dynamic>>> list(
    String origin,
    String owner,
    String conversation,
  ) async => const [];

  @override
  Future<void> remove(
    String origin,
    String owner,
    String conversation,
    String operationId,
  ) async {}
}

class _HeroRedesignApi extends ApiClient {
  _HeroRedesignApi({
    this.conversations = const [],
    this.tasks = const [],
    this.messages = const [],
    this.references = const [],
    this.modelProviders,
    this.modelProfiles,
  }) : super(origin: Uri.parse('http://localhost'));

  final List<Map<String, dynamic>> conversations;
  final List<Map<String, dynamic>> tasks;
  final List<Map<String, dynamic>> messages;
  final List<Map<String, dynamic>> references;
  final List<Map<String, dynamic>>? modelProviders;
  final List<Map<String, dynamic>>? modelProfiles;
  final StreamController<List<int>> events =
      StreamController<List<int>>.broadcast();
  String? lastAssetPath;
  int createCount = 0;
  Map<String, dynamic>? createBody;
  Completer<void>? messageGate;
  Completer<void>? createGate;
  Completer<void>? snapshotGate;
  Completer<void>? modelGate;
  Completer<void>? modelPutGate;
  final List<Map<String, dynamic>> modelPuts = <Map<String, dynamic>>[];
  final List<Map<String, dynamic>> submittedMessages = <Map<String, dynamic>>[];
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
    if (path.endsWith('/model-providers')) {
      if (modelGate case final gate?) await gate.future;
      return {
        'revision': 5,
        'items':
            modelProviders ??
            [
              {'id': 'service', 'name': '示例服务商'},
            ],
      };
    }
    if (path == '/api/v1/agent/model-profiles') {
      return {
        'revision': 5,
        'defaultSource': 'personal',
        'defaultProfileId': 'p1',
        'items':
            modelProfiles ??
            [
              {
                'id': 'p1',
                'name': '默认模型 A',
                'providerId': 'service',
                'enabled': true,
                'archived': false,
                'configurationVersionId': 'v1',
                'revision': 1,
              },
              {
                'id': 'p2',
                'name': '深度推理模型 B',
                'providerId': 'service',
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
    if (path.endsWith('/workspace')) {
      final taskId = path.split('/')[5];
      final matchedTask =
          tasks.where((t) => t['id'] == taskId).firstOrNull ??
          (tasks.isNotEmpty ? tasks.first : null);
      return {
        'taskId': matchedTask?['id'] ?? taskId,
        'goalRevision': matchedTask?['goalRevision'] ?? 1,
        'outputs': matchedTask?['workspaceOutputs'] ?? const <Object>[],
        'inputAssets': matchedTask?['inputAssets'] ?? const <Object>[],
        'files': const <Object>[],
        'commands': matchedTask?['sandboxCommands'] ?? const <Object>[],
      };
    }
    if (path.endsWith('/snapshot')) {
      if (snapshotGate case final gate?) await gate.future;
      final id = path.split('/')[5];
      return {
        'conversation': {'id': id, 'title': '新会话'},
        'messages': messages,
        'references': references,
        'sequence': 1,
        'tasks': tasks,
      };
    }
    return const <Object>[];
  }

  @override
  Future<Uint8List> getBytesBounded(
    String path,
    int maxBytes, {
    CancelToken? cancelToken,
  }) async {
    lastAssetPath = path;
    return Uint8List.fromList(utf8.encode('# 示例产物正文'));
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
      createBody = Map<String, dynamic>.from(data as Map);
      if (createBody?['initialModelSelection'] is Map) {
        selectedProfileId =
            (createBody!['initialModelSelection'] as Map)['profileId']
                as String?;
      }
      if (createGate case final gate?) {
        await gate.future;
      }
      return {'id': 'hero-conv-$createCount', 'title': '新会话'};
    }
    if (path.endsWith('/messages')) {
      final body = Map<String, dynamic>.from(data as Map);
      submittedMessages.add(body);
      if (messageGate case final gate?) await gate.future;
      final taskId = 'task-${submittedMessages.length}';
      return {
        'resolution': body['action'] == 'resume'
            ? 'task_resumed'
            : 'task_created',
        'userMessage': {
          'id': 'u-${submittedMessages.length}',
          'conversationId': path.split('/')[5],
          'role': 'user',
          'kind': 'user_input',
          'content': body['content'] ?? '继续执行',
          'linkedTaskId': taskId,
          'references': const [],
          'createdAt': '2026-11-24T10:00:00Z',
        },
        'assistantMessage': null,
        'task': {
          'id': taskId,
          'conversationId': path.split('/')[5],
          'goal': body['content'] ?? '继续执行',
          'goalRevision': 1,
          'status': 'queued',
          'createdAt': '2026-11-24T10:00:00Z',
        },
        'sequence': submittedMessages.length + 1,
      };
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
      if (modelPutGate case final gate?) await gate.future;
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
  testWidgets(
    'conversation prioritizes an applied article and groups ten versioned files',
    (tester) async {
      tester.view.devicePixelRatio = 1;
      tester.view.physicalSize = const Size(390, 844);
      addTearDown(tester.view.reset);
      final opened = <String>[];
      final api = _HeroRedesignApi(
        conversations: [
          {'id': 'c', 'title': '合成交付'},
        ],
        references: [
          {'ref': deliveryArticleRef, 'title': '理解索引结构'},
        ],
        tasks: [chartDeliveryTask('t', includeOther: true)],
      );
      await tester.pumpWidget(
        MaterialApp(
          theme: workspaceTheme(Brightness.dark),
          home: Scaffold(
            body: AgentScreen(api: api, onOpenDocument: opened.add),
          ),
        ),
      );
      await tester.pumpAndSettle();
      if (find.text('合成交付').evaluate().isEmpty) {
        final back = find.byKey(const ValueKey('agent-mobile-back-home'));
        if (back.evaluate().isNotEmpty) {
          await tester.tap(back);
          await tester.pumpAndSettle();
        } else {
          await tester.tap(find.byTooltip('会话历史'));
          await tester.pumpAndSettle();
        }
      }
      await tester.tap(find.text('合成交付'));
      await tester.pumpAndSettle();
      expect(find.text('理解索引结构'), findsOneWidget);
      expect(find.text('本次写入'), findsNothing);
      expect(find.text('独立操作'), findsOneWidget);
      final files = find.text('工作区文件 (10)');
      expect(files, findsOneWidget);
      expect(find.text('任务文件（10）'), findsNothing);
      expect(find.text('5 PNG · 5 HTML'), findsNothing);
      expect(find.text('fig1.png'), findsNothing);
      await tester.ensureVisible(find.text('理解索引结构'));
      await tester.tap(find.text('理解索引结构'));
      expect(opened, ['doc']);
      await tester.ensureVisible(files);
      await tester.tap(files);
      await tester.pumpAndSettle();
      for (final ext in ['png', 'html']) {
        for (var i = 1; i <= 5; i++) {
          expect(find.text('fig$i.$ext'), findsOneWidget);
        }
      }
      expect(find.text('草稿'), findsNothing);
      await Scrollable.ensureVisible(
        tester.element(find.text('fig5.html')),
        alignment: .5,
      );
      await tester.pumpAndSettle();
      await tester.tap(find.text('fig5.html').hitTestable());
      await tester.pumpAndSettle();
      expect(find.text('fig5.html').hitTestable(), findsWidgets);
      expect(find.text('v1').hitTestable(), findsWidgets);
      expect(api.lastAssetPath, '/api/v1/assets/html-5/content');
      await tester.pumpWidget(const SizedBox.shrink());
      await api.events.close();
    },
  );

  for (final platform in [TargetPlatform.macOS, TargetPlatform.android]) {
    testWidgets('home opens a single restorable input on ${platform.name}', (
      tester,
    ) async {
      final api = _HeroRedesignApi();
      final location = ValueNotifier(agentLocation(AgentView.home));
      addTearDown(location.dispose);
      await tester.pumpWidget(
        MaterialApp(
          theme: workspaceTheme(Brightness.light).copyWith(platform: platform),
          home: Scaffold(
            body: ValueListenableBuilder(
              valueListenable: location,
              builder: (_, value, _) => AgentScreen(
                api: api,
                location: value,
                onLocationChanged: (v) => location.value = v,
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      final composer = find.descendant(
        of: find.byType(AgentComposerCard),
        matching: find.byType(TextField),
      );
      final field = tester.widget<TextField>(composer);
      expect(field.focusNode?.hasFocus, platform == TargetPlatform.macOS);
      await tester.enterText(composer, '首页草稿');
      location.value = agentLocation(AgentView.draft);
      await tester.pumpAndSettle();
      expect(tester.widget<TextField>(composer).controller?.text, '首页草稿');
      expect(api.createCount, 0);
      await tester.pumpWidget(const SizedBox.shrink());
      await api.events.close();
      await tester.pump(const Duration(seconds: 31));
    });
  }

  setUp(() => KbMotion.disableContinuousAnimations = true);
  tearDown(() => KbMotion.disableContinuousAnimations = false);

  testWidgets('a saved conversation exposes a rename action', (tester) async {
    await tester.binding.setSurfaceSize(const Size(1200, 860));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    final api = _HeroRedesignApi(
      conversations: [
        {
          'id': 'c1',
          'title': '隔离会话',
          'updatedAt': DateTime.now().toIso8601String(),
        },
      ],
    );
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
    expect(find.byTooltip('重命名对话'), findsNothing);
    await tester.tap(find.text('隔离会话'));
    await tester.pumpAndSettle();
    await tester.tap(find.byTooltip('重命名对话'));
    await tester.pumpAndSettle();
    expect(
      find.byKey(const ValueKey('agent-conversation-title-input')),
      findsOneWidget,
    );
    await tester.pumpWidget(const SizedBox.shrink());
    await api.events.close();
  });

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
      expect(find.byType(AgentDraftStart), findsOneWidget);
      expect(find.text('起草笔记'), findsOneWidget);
      expect(find.text('整理收集箱'), findsOneWidget);
      expect(find.text('检索知识库'), findsOneWidget);

      // Clicking a suggestion fills draft without auto-sending.
      await tester.tap(find.text('起草笔记'));
      await tester.pumpAndSettle();
      expect(api.createCount, 0);
      expect(api.submittedMessages, isEmpty);
      final composerField = find.byWidgetPredicate(
        (w) =>
            w is TextField &&
            (w.decoration?.hintText?.startsWith('向 Agent 提问') ?? false),
      );
      expect(
        tester.widget<TextField>(composerField).controller!.text,
        contains('主题笔记'),
      );

      // Choose another model right from Hero composer.
      await tester.tap(find.byKey(const ValueKey('agent-model-picker')));
      await tester.pumpAndSettle();
      await tester.tap(find.text('深度推理模型 B').last);
      await tester.pumpAndSettle();

      // Send auto-creates conversation, applies selected model, and submits message.
      await tester.tap(find.byTooltip('发送'));
      await tester.pumpAndSettle();
      expect(api.createCount, 1);
      expect(api.modelPuts, isEmpty);
      expect(
        (api.createBody!['initialModelSelection'] as Map)['profileId'],
        'p2',
      );
      expect(api.submittedMessages, hasLength(1));
      expect(api.submittedMessages.single['content'], contains('主题笔记'));
      expect(api.submittedMessages.single['action'], 'auto');

      await tester.pumpWidget(const SizedBox.shrink());
      await api.events.close();
      await tester.pump(const Duration(seconds: 31));
    },
  );

  testWidgets('pending send shows message and allows writing the next draft', (
    tester,
  ) async {
    await tester.binding.setSurfaceSize(const Size(1200, 860));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    final api = _HeroRedesignApi();
    final gate = Completer<void>();
    api.messageGate = gate;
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
    final composer = find.byWidgetPredicate(
      (w) =>
          w is TextField &&
          (w.decoration?.hintText?.startsWith('向 Agent 提问') ?? false),
    );
    await tester.enterText(composer, '先发这一条');
    await tester.tap(find.byTooltip('发送'));
    await tester.pumpAndSettle();
    expect(find.text('先发这一条'), findsOneWidget);
    expect(tester.widget<TextField>(composer).controller!.text, isEmpty);
    expect(tester.widget<TextField>(composer).readOnly, isFalse);
    await tester.enterText(composer, '继续写草稿');
    await tester.pump();
    await tester.tap(find.byTooltip('发送'));
    await tester.pump();
    expect(find.text('继续写草稿'), findsOneWidget);
    expect(find.text('等待发送'), findsNothing);
    expect(find.byTooltip('等待发送'), findsOneWidget);
    expect(api.submittedMessages, hasLength(1));
    gate.complete();
    await tester.pumpAndSettle();
    expect(api.submittedMessages, hasLength(2));
    expect(api.submittedMessages.map((item) => item['content']), [
      '先发这一条',
      '继续写草稿',
    ]);
    expect(tester.widget<TextField>(composer).controller!.text, isEmpty);
    expect(find.text('先发这一条'), findsOneWidget);
    await tester.pumpWidget(const SizedBox.shrink());
    await api.events.close();
    await tester.pump(const Duration(seconds: 31));
  });

  testWidgets(
    'editing during pre-send coordination does not change the submitted message',
    (tester) async {
      await tester.binding.setSurfaceSize(const Size(1200, 860));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      final api = _HeroRedesignApi();
      final gate = Completer<bool>();
      await tester.pumpWidget(
        buildWorkspaceShadApp(
          themeMode: ThemeMode.light,
          appBuilder: (context) => MaterialApp(
            theme: workspaceTheme(Brightness.light),
            home: Scaffold(
              body: AgentScreen(api: api, beforeSend: () => gate.future),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      final composer = find.byWidgetPredicate(
        (w) =>
            w is TextField &&
            (w.decoration?.hintText?.startsWith('向 Agent 提问') ?? false),
      );
      await tester.enterText(composer, '原来的消息');
      await tester.tap(find.byTooltip('发送'));
      await tester.pump();
      await tester.enterText(composer, '新草稿');
      gate.complete(true);
      await tester.pumpAndSettle();
      expect(api.submittedMessages.single['content'], '原来的消息');
      expect(tester.widget<TextField>(composer).controller!.text, '新草稿');
      await tester.pumpWidget(const SizedBox.shrink());
      await api.events.close();
      await tester.pump(const Duration(seconds: 31));
    },
  );

  testWidgets('a rejected retry restores the submitted draft', (tester) async {
    await tester.binding.setSurfaceSize(const Size(1200, 860));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    final api = _HeroRedesignApi();
    final first = Completer<void>();
    api.messageGate = first;
    await tester.pumpWidget(
      buildWorkspaceShadApp(
        themeMode: ThemeMode.light,
        appBuilder: (_) => MaterialApp(
          theme: workspaceTheme(Brightness.light),
          home: Scaffold(body: AgentScreen(api: api)),
        ),
      ),
    );
    await tester.pumpAndSettle();
    final composer = find.byWidgetPredicate(
      (w) =>
          w is TextField &&
          (w.decoration?.hintText?.startsWith('向 Agent 提问') ?? false),
    );
    await tester.enterText(composer, '可以重新编辑的内容');
    await tester.tap(find.byTooltip('发送'));
    await tester.pumpAndSettle();
    first.completeError(const ApiException(message: 'offline'));
    await tester.pumpAndSettle();
    expect(tester.widget<TextField>(composer).controller!.text, isEmpty);
    expect(find.textContaining('发送未确认'), findsOneWidget);

    final retry = Completer<void>();
    api.messageGate = retry;
    await tester.tap(find.text('重试'));
    await tester.pumpAndSettle();
    expect(api.submittedMessages, hasLength(2));
    expect(api.submittedMessages.last, api.submittedMessages.first);
    retry.completeError(
      const ApiException(message: 'rejected', statusCode: 400),
    );
    await tester.pumpAndSettle();
    expect(find.textContaining('发送失败'), findsOneWidget);
    expect(tester.widget<TextField>(composer).controller!.text, isEmpty);
    await tester.tap(find.text('编辑重发'));
    await tester.pumpAndSettle();
    expect(tester.widget<TextField>(composer).controller!.text, '可以重新编辑的内容');
    await tester.pumpWidget(const SizedBox.shrink());
    await api.events.close();
    await tester.pump(const Duration(seconds: 31));
  });

  testWidgets('sending while model change is pending waits for its receipt', (
    tester,
  ) async {
    await tester.binding.setSurfaceSize(const Size(1200, 860));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    final api = _HeroRedesignApi(
      conversations: [
        {
          'id': 'c',
          'title': '已有会话',
          'updatedAt': DateTime.now().toUtc().toIso8601String(),
        },
      ],
    );
    final gate = Completer<void>();
    api.modelPutGate = gate;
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
    await tester.tap(find.text('已有会话'));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('agent-model-picker')));
    await tester.pumpAndSettle();
    await tester.tap(find.text('深度推理模型 B').last);
    await tester.pump();
    final composer = find.byWidgetPredicate(
      (w) =>
          w is TextField &&
          (w.decoration?.hintText?.startsWith('向 Agent 提问') ?? false),
    );
    await tester.enterText(composer, '使用新模型');
    await tester.tap(find.byTooltip('发送'));
    await tester.pump();
    expect(api.submittedMessages, isEmpty);
    gate.complete();
    await tester.pumpAndSettle();
    expect(api.submittedMessages, hasLength(1));
    expect(api.submittedMessages.single['expectedSelectionRevision'], 2);
    await tester.pumpWidget(const SizedBox.shrink());
    await api.events.close();
    await tester.pump(const Duration(seconds: 31));
  });

  testWidgets(
    'model picker groups providers and disambiguates only duplicate names',
    (tester) async {
      await tester.binding.setSurfaceSize(const Size(1200, 860));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      Map<String, dynamic> model(
        String id,
        String name,
        String provider,
        String modelName,
      ) => {
        'id': id,
        'name': name,
        'providerId': provider,
        'modelName': modelName,
        'enabled': true,
        'archived': false,
        'configurationVersionId': 'v-$id',
        'revision': 1,
      };
      final api = _HeroRedesignApi(
        modelProviders: [
          {'id': 'one', 'name': '服务甲', 'baseUrl': 'https://private.example/v1'},
          {'id': 'two', 'name': '服务甲', 'baseUrl': 'https://other.example/v1'},
        ],
        modelProfiles: [
          model('p1', '当前模型', 'one', 'current-technical'),
          model('p4', '重复', 'one', 'id-b'),
          model('p3', '重复', 'one', 'id-a'),
          model('p2', '同名', 'two', 'unique-technical'),
          model('p5', '同名', 'one', 'one-technical'),
          model(
            'abcdef11-0000-0000-0000-000000000001',
            '完全相同',
            'two',
            'same-id',
          ),
          model(
            'abcdef22-0000-0000-0000-000000000002',
            '完全相同',
            'two',
            'same-id',
          ),
        ],
      );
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
      expect(
        find.descendant(
          of: find.byKey(const ValueKey('agent-model-picker')),
          matching: find.text('当前模型'),
        ),
        findsOneWidget,
      );
      await tester.tap(find.byKey(const ValueKey('agent-model-picker')));
      await tester.pumpAndSettle();
      expect(find.text('服务甲 · https://private.example/v1'), findsOneWidget);
      expect(find.text('服务甲 · https://other.example/v1'), findsOneWidget);
      expect(find.text('完全相同 · same-id · abcdef1'), findsOneWidget);
      expect(find.text('完全相同 · same-id · abcdef2'), findsOneWidget);
      expect(
        tester.getTopLeft(find.text('服务甲 · https://other.example/v1')).dy,
        lessThan(
          tester.getTopLeft(find.text('服务甲 · https://private.example/v1')).dy,
        ),
      );
      expect(find.text('重复 · id-a'), findsOneWidget);
      expect(find.text('重复 · id-b'), findsOneWidget);
      expect(find.text('同名'), findsNWidgets(2));
      expect(find.textContaining('unique-technical'), findsNothing);
      expect(find.textContaining('current-technical'), findsNothing);
      expect(
        tester.getTopLeft(find.text('重复 · id-a')).dy,
        lessThan(tester.getTopLeft(find.text('重复 · id-b')).dy),
      );
      await tester.tap(find.text('重复 · id-a'));
      await tester.pumpAndSettle();
      expect(
        find.descendant(
          of: find.byKey(const ValueKey('agent-model-picker')),
          matching: find.text('重复'),
        ),
        findsOneWidget,
      );
      await tester.pumpWidget(const SizedBox.shrink());
      await api.events.close();
      await tester.pump(const Duration(seconds: 31));
    },
  );

  testWidgets('model picker handles a loading and empty catalog', (
    tester,
  ) async {
    await tester.binding.setSurfaceSize(const Size(1200, 860));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    final api = _HeroRedesignApi(modelProviders: [], modelProfiles: []);
    final gate = Completer<void>();
    api.modelGate = gate;
    await tester.pumpWidget(
      buildWorkspaceShadApp(
        themeMode: ThemeMode.light,
        appBuilder: (context) => MaterialApp(
          theme: workspaceTheme(Brightness.light),
          home: Scaffold(body: AgentScreen(api: api)),
        ),
      ),
    );
    await tester.pump();
    expect(
      find.descendant(
        of: find.byKey(const ValueKey('agent-model-picker')),
        matching: find.text('默认模型'),
      ),
      findsOneWidget,
    );
    gate.complete();
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('agent-model-picker')));
    await tester.pumpAndSettle();
    expect(find.text('默认模型'), findsOneWidget);
    expect(find.text('未知服务商'), findsNothing);
    await tester.pumpWidget(const SizedBox.shrink());
    await api.events.close();
    await tester.pump(const Duration(seconds: 31));
  });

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

      expect(find.byType(AgentThreadView), findsOneWidget);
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
    'new chat stays local until sending and keeps drafts when switching',
    (tester) async {
      await tester.binding.setSurfaceSize(const Size(1200, 860));
      addTearDown(() => tester.binding.setSurfaceSize(null));

      final createGate = Completer<void>();
      final api = _HeroRedesignApi(
        conversations: [
          {
            'id': 'existing',
            'title': '之前的对话',
            'updatedAt': DateTime.now().toUtc().toIso8601String(),
          },
        ],
        messages: const [
          {'id': 'previous', 'role': 'assistant', 'content': '之前的回答'},
        ],
      )..createGate = createGate;
      await tester.pumpWidget(
        MaterialApp(
          theme: workspaceTheme(Brightness.light),
          home: Scaffold(body: AgentScreen(api: api)),
        ),
      );
      await tester.pumpAndSettle();

      final composer = find.byWidgetPredicate(
        (w) =>
            w is TextField &&
            (w.decoration?.hintText?.startsWith('向 Agent 提问') ?? false),
      );
      await tester.tap(find.text('之前的对话'));
      await tester.pumpAndSettle();
      final newChatButton = find.descendant(
        of: find.byKey(const ValueKey('agent-sidebar-context')),
        matching: find.text('新对话'),
      );
      await tester.enterText(composer, '旧会话草稿');
      await tester.tap(newChatButton);
      await tester.pumpAndSettle();

      expect(api.createCount, 0);
      expect(tester.widget<TextField>(composer).controller!.text, isEmpty);
      await tester.enterText(composer, '尚未发送的新会话草稿');
      await tester.tap(newChatButton);
      await tester.pumpAndSettle();
      expect(api.createCount, 0);

      await tester.tap(find.text('之前的对话'));
      await tester.pumpAndSettle();
      expect(tester.widget<TextField>(composer).controller!.text, '旧会话草稿');
      await tester.tap(newChatButton);
      await tester.pumpAndSettle();
      expect(tester.widget<TextField>(composer).controller!.text, '尚未发送的新会话草稿');
      expect(api.createCount, 0);

      await tester.tap(find.byTooltip('发送'));
      await tester.pump();
      expect(api.createCount, 1);
      expect(api.submittedMessages, isEmpty);
      createGate.complete();
      await tester.pumpAndSettle();
      expect(api.submittedMessages.single['content'], '尚未发送的新会话草稿');
      await tester.tap(newChatButton);
      await tester.pumpAndSettle();
      expect(api.createCount, 1);
      expect(tester.widget<TextField>(composer).controller!.text, isEmpty);

      await tester.pumpWidget(const SizedBox.shrink());
      await api.events.close();
      await tester.pump(const Duration(seconds: 31));
    },
  );

  for (final companion in [false, true]) {
    testWidgets(
      'phone history uses the viewport and closes when choosing a conversation (companion: $companion)',
      (tester) async {
        tester.view.devicePixelRatio = 1;
        tester.view.physicalSize = const Size(390, 720);
        addTearDown(tester.view.resetDevicePixelRatio);
        addTearDown(tester.view.resetPhysicalSize);

        final yesterday = DateTime.now()
            .subtract(const Duration(days: 1))
            .toUtc()
            .toIso8601String();
        final api = _HeroRedesignApi(
          conversations: [
            for (var i = 0; i < 32; i++)
              {'id': 'chat-$i', 'title': '历史会话 $i', 'updatedAt': yesterday},
          ],
          messages: const [
            {'id': 'existing', 'role': 'assistant', 'content': '历史回答正文'},
          ],
        );
        await tester.pumpWidget(
          buildWorkspaceShadApp(
            themeMode: ThemeMode.light,
            appBuilder: (_) => MaterialApp(
              theme: workspaceTheme(Brightness.light),
              home: Scaffold(
                body: AgentScreen(api: api, onClose: companion ? () {} : null),
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();
        Future<void> openHistory() async {
          if (companion) {
            await tester.tap(find.byTooltip('会话历史'));
            await tester.pumpAndSettle();
            return;
          }
          final titleTrigger = find.byKey(
            const ValueKey('agent-mobile-title-trigger'),
          );
          if (titleTrigger.evaluate().isNotEmpty) {
            await tester.tap(titleTrigger);
            await tester.pumpAndSettle();
            await tester.tap(
              find.byKey(const ValueKey('agent-mobile-sheet-switch')),
            );
            await tester.pumpAndSettle();
            return;
          }
          await tester.tap(
            find.byKey(const ValueKey('agent-mobile-back-home')),
          );
          await tester.pumpAndSettle();
          await tester.tap(find.byKey(const ValueKey('agent-home-view-all')));
          await tester.pumpAndSettle();
        }

        await openHistory();

        final list = find.descendant(
          of: find.byType(AgentConversationList),
          matching: find.byType(ListView),
        );
        expect(tester.getSize(list).height, greaterThan(480));
        await tester.scrollUntilVisible(
          find.text('历史会话 30'),
          300,
          scrollable: find.descendant(
            of: list,
            matching: find.byType(Scrollable),
          ),
        );
        await tester.tap(find.text('历史会话 30'));
        await tester.pumpAndSettle();
        expect(find.byType(AgentConversationList), findsNothing);
        expect(find.text('历史回答正文'), findsOneWidget);

        await openHistory();
        await tester.binding.handlePopRoute();
        await tester.pumpAndSettle();
        expect(find.text('历史回答正文'), findsOneWidget);
        expect(find.byType(AgentConversationList), findsNothing);

        await openHistory();
        await tester.tap(find.text('新对话'));
        await tester.pumpAndSettle();
        expect(find.byType(AgentConversationList), findsNothing);
        expect(api.createCount, 0);

        final composer = find.byWidgetPredicate(
          (w) =>
              w is TextField &&
              (w.decoration?.hintText?.startsWith('向 Agent 提问') ?? false),
        );
        await tester.enterText(composer, '手机上的首条消息');
        if (companion) {
          await tester.tap(find.byTooltip('新对话'));
        } else {
          final newChatBtn = find.byKey(
            const ValueKey('agent-mobile-header-new-chat'),
          );
          if (newChatBtn.evaluate().isNotEmpty) {
            await tester.tap(newChatBtn);
          } else {
            await tester.tap(find.byKey(const ValueKey('agent-home-view-all')));
            await tester.pumpAndSettle();
            await tester.tap(find.text('新对话'));
          }
        }
        await tester.pumpAndSettle();
        expect(api.createCount, 0);
        expect(tester.widget<TextField>(composer).controller!.text, '手机上的首条消息');
        await tester.tap(find.byTooltip('发送'));
        await tester.pumpAndSettle();
        expect(api.createCount, 1);
        expect(api.submittedMessages.single['content'], '手机上的首条消息');

        await tester.pumpWidget(const SizedBox.shrink());
        await api.events.close();
        await tester.pump(const Duration(seconds: 31));
      },
    );
  }

  testWidgets(
    'Warm Editorial markdown theme, visible skeleton containers, and truncated settings description',
    (tester) async {
      final kb = KbTokens.light;
      final markdownTheme = kbGptMarkdownTheme(kb);
      expect(markdownTheme.h1?.fontSize, 19);
      expect(markdownTheme.autoAddDividerLineAfterH1, isFalse);
      expect(markdownTheme.linkColor, kb.accent);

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

  testWidgets(
    'topbar hides canvas toggle for pure Q&A and renders semantic 产物/审阅/文件 pills when content exists',
    (tester) async {
      await tester.binding.setSurfaceSize(const Size(1280, 820));
      addTearDown(() => tester.binding.setSurfaceSize(null));

      final now = DateTime.now().toUtc().toIso8601String();

      // 1. Pure Q&A conversation -> NO side-pane toggle pill, zero "工作台".
      final qaApi = _HeroRedesignApi(
        conversations: [
          {'id': 'c-qa', 'title': '纯问答', 'updatedAt': now},
        ],
        tasks: [
          {
            'id': 't-qa',
            'goal': '什么是 Warm Editorial',
            'goalRevision': 1,
            'status': 'completed',
            'answer': '一种温润纸感与赤陶墨的设计体系。',
          },
        ],
      );
      await tester.pumpWidget(
        buildWorkspaceShadApp(
          themeMode: ThemeMode.light,
          appBuilder: (_) => MaterialApp(
            theme: workspaceTheme(Brightness.light),
            home: Scaffold(body: AgentScreen(api: qaApi)),
          ),
        ),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.text('纯问答'));
      await tester.pumpAndSettle();
      expect(
        find.byKey(const ValueKey('agent-overview-trigger')),
        findsNothing,
      );
      expect(
        find.byKey(const ValueKey('agent-docked-overview-rail')),
        findsOneWidget,
      );
      expect(find.textContaining('工作台'), findsNothing);
      await tester.pumpWidget(const SizedBox.shrink());
      await qaApi.events.close();
      await tester.pump(const Duration(seconds: 31));

      // 2. Deliverables conversation -> Overview popover shows `2 项产物` and opens 2-level split canvas.
      final artifactApi = _HeroRedesignApi(
        conversations: [
          {'id': 'c-art', 'title': '产物会话', 'updatedAt': now},
        ],
        tasks: [
          {
            'id': 't-art',
            'goal': '生成两份文档',
            'goalRevision': 1,
            'status': 'completed',
            'answer': '已生成。',
            'workspaceOutputs': [
              {
                'id': 'o1',
                'relativePath': 'outputs/one.md',
                'workspacePath': 'outputs/one.md',
                'fileName': 'one.md',
                'role': 'output',
                'sourceKind': 'explicit',
                'assetId': 'asset-1',
                'contentType': 'text/markdown',
                'size': utf8.encode('# 示例产物正文').length,
              },
              {
                'id': 'o2',
                'relativePath': 'outputs/two.md',
                'workspacePath': 'outputs/two.md',
                'fileName': 'two.md',
                'role': 'output',
                'sourceKind': 'explicit',
                'assetId': 'asset-2',
                'contentType': 'text/markdown',
                'size': utf8.encode('# 示例产物正文').length,
              },
            ],
          },
        ],
      );
      await tester.pumpWidget(
        buildWorkspaceShadApp(
          themeMode: ThemeMode.light,
          appBuilder: (_) => MaterialApp(
            theme: workspaceTheme(Brightness.light),
            home: Scaffold(body: AgentScreen(api: artifactApi)),
          ),
        ),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.text('产物会话'));
      await tester.pumpAndSettle();
      expect(
        find.byKey(const ValueKey('agent-overview-trigger')),
        findsNothing,
      );
      expect(find.byKey(const ValueKey('agent-workspace-pane')), findsNothing);
      // On 1280px desktop, the floating overview card already surfaces `2 项产物`
      // without duplicating the topbar trigger or requiring a popover click.
      expect(
        find.byKey(const ValueKey('agent-docked-overview-rail')),
        findsOneWidget,
      );
      expect(find.text('2 项产物'), findsOneWidget);
      await tester.tap(
        find.byKey(const ValueKey('agent-overview-row-outputs')),
      );
      await tester.pumpAndSettle();
      expect(
        find.byKey(const ValueKey('agent-workspace-pane')),
        findsOneWidget,
      );
      expect(find.byTooltip('关闭预览'), findsOneWidget);
      expect(find.textContaining('工作台'), findsNothing);
      await tester.pumpWidget(const SizedBox.shrink());
      await artifactApi.events.close();
      await tester.pump(const Duration(seconds: 31));

      // 3. Pending proposal -> trigger shows `概览 · 1` attention badge.
      final reviewApi = _HeroRedesignApi(
        conversations: [
          {'id': 'c-rev', 'title': '审阅会话', 'updatedAt': now},
        ],
        tasks: [
          {
            'id': 't-rev',
            'goal': '修订文章',
            'goalRevision': 1,
            'status': 'waiting_confirmation',
            'proposals': [
              {
                'id': 'p1',
                'taskId': 't-rev',
                'goalRevision': 1,
                'kind': 'document_edit',
                'status': 'pending',
                'summary': '更新引言',
                'digest': 'd1',
              },
            ],
          },
        ],
      );
      await tester.pumpWidget(
        buildWorkspaceShadApp(
          themeMode: ThemeMode.light,
          appBuilder: (_) => MaterialApp(
            theme: workspaceTheme(Brightness.light),
            home: Scaffold(body: AgentScreen(api: reviewApi)),
          ),
        ),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.text('审阅会话'));
      await tester.pumpAndSettle();
      expect(find.text('1 待确认'), findsWidgets);
      await tester.tap(
        find.byKey(const ValueKey('agent-overview-rail-collapse')),
      );
      await tester.pumpAndSettle();
      expect(find.text('概览 · 1'), findsOneWidget);
      await tester.pumpWidget(const SizedBox.shrink());
      await reviewApi.events.close();
      await tester.pump(const Duration(seconds: 31));

      // 4. Sandbox commands only -> Overview popover shows `1 条命令` on Terminal row.
      final fileApi = _HeroRedesignApi(
        conversations: [
          {'id': 'c-file', 'title': '沙箱会话', 'updatedAt': now},
        ],
        tasks: [
          {
            'id': 't-file',
            'goal': '跑脚本',
            'goalRevision': 1,
            'status': 'completed',
            'sandboxCommands': [
              {'callId': 'cmd1', 'state': 'completed', 'command': 'ls'},
            ],
          },
        ],
      );
      await tester.pumpWidget(
        buildWorkspaceShadApp(
          themeMode: ThemeMode.light,
          appBuilder: (_) => MaterialApp(
            theme: workspaceTheme(Brightness.light),
            home: Scaffold(body: AgentScreen(api: fileApi)),
          ),
        ),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.text('沙箱会话'));
      await tester.pumpAndSettle();
      expect(
        find.byKey(const ValueKey('agent-docked-overview-rail')),
        findsOneWidget,
      );
      expect(find.text('1 条命令'), findsOneWidget);
      await tester.pumpWidget(const SizedBox.shrink());
      await fileApi.events.close();
      await tester.pump(const Duration(seconds: 31));
    },
  );

  testWidgets(
    'running composer defaults to queueing and offers one-shot text supplement',
    (tester) async {
      await tester.binding.setSurfaceSize(const Size(1100, 800));
      addTearDown(() => tester.binding.setSurfaceSize(null));

      final now = DateTime.now().toUtc().toIso8601String();

      // 1. Measure idle docked composer height vs running docked composer height -> zero jump.
      final api = _HeroRedesignApi(
        conversations: [
          {'id': 'c-idle', 'title': '空闲会话', 'updatedAt': now},
          {'id': 'c-run', 'title': '运行中会话', 'updatedAt': now},
        ],
        tasks: [
          {
            'id': 't-run',
            'goal': '分析年度笔记',
            'goalRevision': 2,
            'status': 'completed',
            'answer': '已完成。',
          },
        ],
      );

      await tester.pumpWidget(
        buildWorkspaceShadApp(
          themeMode: ThemeMode.dark,
          appBuilder: (_) => MaterialApp(
            theme: workspaceTheme(Brightness.dark),
            home: Scaffold(body: AgentScreen(api: api)),
          ),
        ),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.text('空闲会话'));
      await tester.pumpAndSettle();

      expect(find.byKey(const ValueKey('agent-send-mode-bar')), findsNothing);
      final idleHeight = tester.getSize(find.byType(AgentComposerCard)).height;

      // Switch to running task via SSE event on the same conversation.
      api.events.add(
        utf8.encode(
          'event: task\ndata: ${jsonEncode({
            'schemaVersion': 2,
            'sequence': 2,
            'eventId': 'ev-run',
            'kind': 'task',
            'conversationId': 'c-idle',
            'taskId': 't-run',
            'payload': {
              'task': {'id': 't-run', 'conversationId': 'c-idle', 'goal': '分析年度笔记', 'goalRevision': 2, 'status': 'running'},
            },
          })}\n\n',
        ),
      );
      await tester.pumpAndSettle();

      expect(find.byKey(const ValueKey('agent-send-mode-bar')), findsNothing);
      expect(find.byTooltip('停止当前任务'), findsOneWidget);
      expect(find.byTooltip('排队发送'), findsNothing);
      expect(tester.getSize(find.byType(AgentComposerCard)).height, idleHeight);

      final composer = find.descendant(
        of: find.byType(AgentComposerCard),
        matching: find.byType(TextField),
      );
      await tester.enterText(composer, '独立任务');
      await tester.pump();
      expect(find.text('补充到当前任务'), findsOneWidget);
      expect(find.byTooltip('排队发送'), findsOneWidget);
      expect(find.byTooltip('停止当前任务'), findsNothing);
      await tester.sendKeyEvent(LogicalKeyboardKey.enter);
      await tester.pumpAndSettle();
      expect(api.submittedMessages.single['action'], 'auto');
      expect(api.submittedMessages.single['content'], '独立任务');

      api.events.add(
        utf8.encode(
          'event: task\ndata: ${jsonEncode({
            'schemaVersion': 2,
            'sequence': 3,
            'eventId': 'ev-stop',
            'kind': 'task',
            'conversationId': 'c-idle',
            'taskId': 't-run',
            'payload': {
              'task': {'id': 't-run', 'conversationId': 'c-idle', 'goal': '分析年度笔记', 'goalRevision': 2, 'status': 'stopping'},
            },
          })}\n\n',
        ),
      );
      await tester.pumpAndSettle();
      await tester.enterText(composer, '停止中也可以排队');
      await tester.pump();
      expect(find.text('补充到当前任务'), findsNothing);
      expect(find.byTooltip('排队发送'), findsOneWidget);

      api.events.add(
        utf8.encode(
          'event: task\ndata: ${jsonEncode({
            'schemaVersion': 2,
            'sequence': 4,
            'eventId': 'ev-wait',
            'kind': 'task',
            'conversationId': 'c-idle',
            'taskId': 't-run',
            'payload': {
              'task': {'id': 't-run', 'conversationId': 'c-idle', 'goal': '分析年度笔记', 'goalRevision': 2, 'status': 'waiting_confirmation'},
            },
          })}\n\n',
        ),
      );
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('agent-send-mode-bar')), findsNothing);
      expect(find.text('补充到当前任务'), findsNothing);
      expect(find.byTooltip('排队发送'), findsOneWidget);
      expect(find.byTooltip('停止当前任务'), findsNothing);

      await tester.enterText(composer, '');
      await tester.pump();
      expect(find.byTooltip('排队发送'), findsNothing);
      expect(find.byTooltip('停止当前任务').hitTestable(), findsOneWidget);

      api.events.add(
        utf8.encode(
          'event: task\ndata: ${jsonEncode({
            'schemaVersion': 2,
            'sequence': 5,
            'eventId': 'ev-launch',
            'kind': 'task',
            'conversationId': 'c-idle',
            'taskId': 't-run',
            'payload': {
              'task': {'id': 't-run', 'conversationId': 'c-idle', 'goal': '分析年度笔记', 'goalRevision': 2, 'status': 'queued', 'canManageQueuedTask': true},
            },
          })}\n\n',
        ),
      );
      await tester.pumpAndSettle();
      expect(find.byTooltip('撤销排队').hitTestable(), findsOneWidget);
      expect(find.byTooltip('停止当前任务'), findsNothing);
      expect(tester.takeException(), isNull);

      await tester.pumpWidget(const SizedBox.shrink());
      await api.events.close();
      await tester.pump(const Duration(seconds: 31));
    },
  );

  testWidgets(
    'hero first send shows only the stored message through all network stages',
    (tester) async {
      await tester.binding.setSurfaceSize(const Size(360, 780));
      addTearDown(() => tester.binding.setSurfaceSize(null));

      const zoneChannel = MethodChannel('dontskb/device_time');
      final messenger =
          TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
      var deviceZone = 'Asia/Shanghai';
      messenger.setMockMethodCallHandler(zoneChannel, (call) async {
        expect(call.method, 'timeZone');
        return deviceZone;
      });
      addTearDown(() => messenger.setMockMethodCallHandler(zoneChannel, null));
      final outbox = _GatedSubmissionStore();
      final createGate = Completer<void>();
      final snapshotGate = Completer<void>();
      final messageGate = Completer<void>();
      final api = _HeroRedesignApi()
        ..createGate = createGate
        ..snapshotGate = snapshotGate
        ..messageGate = messageGate;
      await tester.pumpWidget(
        buildWorkspaceShadApp(
          themeMode: ThemeMode.light,
          appBuilder: (_) => MaterialApp(
            theme: workspaceTheme(Brightness.light),
            home: Scaffold(
              body: AgentScreen(
                api: api,
                authenticatedScope: () => 'alice',
                submissionStore: outbox,
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      final composer = find.byWidgetPredicate(
        (w) =>
            w is TextField &&
            (w.decoration?.hintText?.startsWith('向 Agent 提问') ?? false),
      );
      await tester.enterText(composer, '首条待发送消息');
      await tester.pump();
      final initialPosition = tester.getTopLeft(composer);
      final initialFocus = tester.widget<TextField>(composer).focusNode;
      await tester.tap(find.byTooltip('发送'));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 200));

      expect(outbox.record, isNull);
      expect(api.createCount, 0);
      expect(find.byType(AgentThreadView), findsNothing);
      expect(tester.widget<TextField>(composer).controller!.text, '首条待发送消息');

      outbox.writeGate.complete();
      await tester.pump();
      expect(outbox.record!['executionInputs'], {'timeZone': 'Asia/Shanghai'});
      deviceZone = 'America/New_York';
      final operation = outbox.record!['operationId'];
      final stream = find.byType(AgentThreadView);
      final pending = tester
          .widget<AgentThreadView>(stream)
          .snapshot
          .messages
          .single;
      expect(pending['id'], 'pending:$operation');
      expect(pending['createdAt'], outbox.record!['_localCreatedAt']);
      expect(find.byType(AgentThreadView), findsOneWidget);
      expect(find.text('首条待发送消息'), findsOneWidget);
      expect(tester.widget<TextField>(composer).controller!.text, isEmpty);
      expect(tester.getTopLeft(composer), initialPosition);
      expect(tester.widget<TextField>(composer).focusNode, same(initialFocus));
      expect(initialFocus?.hasFocus, isTrue);
      expect(find.byTooltip('排队发送'), findsNothing);
      expect(tester.takeException(), isNull);

      await tester.enterText(composer, '新草稿仍可输入');
      await tester.sendKeyEvent(LogicalKeyboardKey.enter);
      await tester.pump();
      expect(api.createCount, 1);
      expect(api.submittedMessages, isEmpty);
      createGate.complete();
      await tester.pump();
      expect(tester.getTopLeft(composer), initialPosition);
      expect(tester.widget<TextField>(composer).controller!.text, '新草稿仍可输入');
      expect(api.submittedMessages, isEmpty);
      snapshotGate.complete();
      await tester.pump();
      expect(
        tester.widget<AgentThreadView>(stream).snapshot.messages.single['id'],
        'pending:$operation',
      );
      expect(api.submittedMessages.single['executionInputs'], {
        'timeZone': 'Asia/Shanghai',
      });
      expect(api.submittedMessages.single['operationId'], operation);
      expect(api.submittedMessages.single['content'], '首条待发送消息');
      expect(find.byTooltip('排队发送'), findsNothing);
      expect(find.byTooltip('停止当前任务'), findsNothing);
      messageGate.complete();
      await tester.pumpAndSettle();
      expect(find.byType(AgentThreadView), findsOneWidget);
      expect(find.text('首条待发送消息'), findsOneWidget);
      expect(tester.widget<TextField>(composer).controller!.text, '新草稿仍可输入');
      expect(tester.getTopLeft(composer), initialPosition);
      expect(tester.takeException(), isNull);

      await tester.pumpWidget(const SizedBox.shrink());
      await api.events.close();
      await tester.pump(const Duration(seconds: 31));

      // The narrow companion composer keeps the stop action visible.
      await tester.binding.setSurfaceSize(const Size(390, 760));
      final companionApi = _HeroRedesignApi(
        conversations: [
          {
            'id': 'c-comp',
            'title': '窄侧栏运行会话',
            'updatedAt': DateTime.now().toUtc().toIso8601String(),
          },
        ],
        tasks: [
          {
            'id': 't-comp',
            'goal': '润色段落',
            'goalRevision': 1,
            'status': 'running',
          },
          for (var index = 0; index < 15; index++)
            {
              'id': 'queued-$index',
              'goal': '等待执行的长任务 $index',
              'goalRevision': 1,
              'status': 'queued',
              'canManageQueuedTask': true,
              'canApplyQueuedText': true,
            },
        ],
      );
      await tester.pumpWidget(
        buildWorkspaceShadApp(
          themeMode: ThemeMode.light,
          appBuilder: (_) => MaterialApp(
            theme: workspaceTheme(Brightness.light),
            home: Scaffold(
              body: SizedBox(
                width: 390,
                child: AgentScreen(api: companionApi, onClose: () {}),
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      await tester.tap(
        find.byKey(const ValueKey('agent-companion-conversation-trigger')),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.text('窄侧栏运行会话'));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('agent-send-mode-bar')), findsNothing);
      expect(find.byTooltip('排队发送'), findsNothing);
      expect(find.byTooltip('停止当前任务').hitTestable(), findsOneWidget);
      await tester.binding.setSurfaceSize(const Size(390, 340));
      await tester.pumpAndSettle();
      final waitingQueue = find.byType(AgentWaitingQueue);
      final dockedComposer = find.byType(AgentComposerCard);
      final queueBounds = tester.getRect(waitingQueue);
      final composerBounds = tester.getRect(dockedComposer);
      expect(queueBounds.height, lessThan(128));
      expect(queueBounds.bottom, lessThanOrEqualTo(composerBounds.top));
      expect(composerBounds.bottom, lessThanOrEqualTo(340));

      final field = find.descendant(
        of: dockedComposer,
        matching: find.byType(TextField),
      );
      await tester.enterText(field, '键盘弹出后仍能发送新任务');
      await tester.pump();
      expect(find.byTooltip('排队发送').hitTestable(), findsOneWidget);
      expect(find.text('补充到当前任务').hitTestable(), findsOneWidget);
      expect(find.byTooltip('停止当前任务'), findsNothing);
      expect(tester.takeException(), isNull);

      await tester.pumpWidget(const SizedBox.shrink());
      await companionApi.events.close();
      await tester.pump(const Duration(seconds: 31));
    },
  );

  testWidgets(
    'sidebar renders calm single-row status for single attention item and expands disambiguation rows only for multiple distinct items',
    (tester) async {
      final now = DateTime.now().toUtc().toIso8601String();
      final located = <(String, String)>[];
      final searchController = TextEditingController();
      addTearDown(searchController.dispose);

      await tester.pumpWidget(
        buildWorkspaceShadApp(
          themeMode: ThemeMode.light,
          appBuilder: (_) => MaterialApp(
            theme: workspaceTheme(Brightness.light),
            home: Scaffold(
              body: SizedBox(
                width: 240,
                height: 600,
                child: AgentConversationList(
                  conversations: [
                    {
                      'id': 'c-single-run',
                      'title': '单任务运行中',
                      'updatedAt': now,
                      'attention': [
                        {
                          'kind': 'task',
                          'status': 'running',
                          'taskId': 't1',
                          'title': '整理材料',
                        },
                      ],
                    },
                    {
                      'id': 'c-single-ask',
                      'title': '单任务待确认',
                      'updatedAt': now,
                      'attention': [
                        {
                          'kind': 'approval',
                          'taskId': 't2',
                          'proposalId': 'p2',
                          'title': '修改大纲',
                        },
                      ],
                    },
                    {
                      'id': 'c-multi',
                      'title': '多任务并发',
                      'updatedAt': now,
                      'attention': [
                        {
                          'kind': 'approval',
                          'taskId': 't3',
                          'proposalId': 'p3',
                          'title': '确认结论',
                        },
                        {
                          'kind': 'task',
                          'status': 'running',
                          'taskId': 't4',
                          'title': '生成图表',
                        },
                      ],
                    },
                  ],
                  selectedId: 'c-single-run',
                  searchController: searchController,
                  expandedGroups: const {'今天'},
                  collapsedSearchGroups: const {},
                  onCreateConversation: () {},
                  onSelectConversation: (_) {},
                  onLocateAttention: (cid, target) =>
                      located.add((cid, '${target['taskId']}')),
                  onSearchChanged: (_) {},
                  onToggleGroup: (_) {},
                ),
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      // Single attention items stay single-row without stacked sub-cards.
      expect(find.text('整理材料'), findsNothing);
      expect(find.text('修改大纲'), findsNothing);
      expect(find.text('待确认'), findsOneWidget);

      // Clicking single-row approval pill still locates its attention target.
      await tester.tap(find.text('待确认'));
      await tester.pumpAndSettle();
      expect(located, [('c-single-ask', 't2')]);

      // Multiple distinct items render compact disambiguation rows.
      expect(find.text('待你确认 · 确认结论'), findsOneWidget);
      expect(find.text('处理中 · 生成图表'), findsOneWidget);
      await tester.tap(find.text('处理中 · 生成图表'));
      await tester.pumpAndSettle();
      expect(located.last, ('c-multi', 't4'));
    },
  );

  testWidgets(
    'companion side panel header provides conversation dropdown, expand-to-full-page, new chat, and close in Dark mode',
    (tester) async {
      await tester.binding.setSurfaceSize(const Size(420, 820));
      addTearDown(() => tester.binding.setSurfaceSize(null));

      var closed = false;
      var expanded = false;
      final now = DateTime.now().toUtc().toIso8601String();
      final api = _HeroRedesignApi(
        conversations: [
          {'id': 'c1', 'title': '文章润色会话', 'updatedAt': now},
        ],
      );

      await tester.pumpWidget(
        buildWorkspaceShadApp(
          themeMode: ThemeMode.dark,
          appBuilder: (_) => MaterialApp(
            theme: workspaceTheme(Brightness.dark),
            home: Scaffold(
              body: SizedBox(
                width: 360,
                child: AgentScreen(
                  api: api,
                  onClose: () => closed = true,
                  onOpenFullPage: () => expanded = true,
                ),
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(
        find.byKey(const ValueKey('agent-companion-conversation-trigger')),
        findsOneWidget,
      );
      await tester.tap(
        find.byKey(const ValueKey('agent-companion-conversation-trigger')),
      );
      await tester.pumpAndSettle();
      expect(find.text('文章润色会话'), findsOneWidget);
      await tester.tap(find.text('文章润色会话'));
      await tester.pumpAndSettle();

      await tester.tap(find.byTooltip('展开为完整页'));
      await tester.pumpAndSettle();
      expect(expanded, isTrue);

      await tester.tap(find.byTooltip('关闭 Agent'));
      await tester.pumpAndSettle();
      expect(closed, isTrue);
      expect(tester.takeException(), isNull);

      await tester.pumpWidget(const SizedBox.shrink());
      await api.events.close();
      await tester.pump(const Duration(seconds: 31));
    },
  );

  testWidgets(
    'standalone status reply exits hero empty state and renders without creating AgentRunView',
    (tester) async {
      await tester.binding.setSurfaceSize(const Size(1180, 820));
      addTearDown(() => tester.binding.setSurfaceSize(null));

      final now = DateTime.now().toUtc().toIso8601String();
      final api = _HeroRedesignApi(
        conversations: [
          {'id': 'c-status', 'title': '状态问答会话', 'updatedAt': now},
        ],
        references: [
          {
            'ref': {
              'refType': 'document',
              'documentId': 'doc-ref-1',
              'revision': 3,
            },
            'title': '项目背景笔记',
            'versionLabel': 'r3',
            'goalRevision': 0,
          },
        ],
        messages: [
          {
            'id': 'm-u1',
            'conversationId': 'c-status',
            'role': 'user',
            'kind': 'user_input',
            'content': '到哪了？',
            'linkedTaskId': null,
            'references': const [],
            'createdAt': '2026-11-24T10:00:00Z',
          },
          {
            'id': 'm-a1',
            'conversationId': 'c-status',
            'role': 'assistant',
            'kind': 'status_reply',
            'content': '当前会话还没有正在执行的任务，直接告诉我需要处理的事项即可开始。',
            'linkedTaskId': null,
            'references': [
              {'refType': 'document', 'documentId': 'doc-ref-1', 'revision': 3},
            ],
            'createdAt': '2026-11-24T10:00:00Z',
          },
        ],
      );

      String? openedDocId;
      await tester.pumpWidget(
        buildWorkspaceShadApp(
          themeMode: ThemeMode.light,
          appBuilder: (_) => MaterialApp(
            theme: workspaceTheme(Brightness.light),
            home: Scaffold(
              body: AgentScreen(
                api: api,
                onOpenDocument: (id) => openedDocId = id,
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.text('状态问答会话'));
      await tester.pumpAndSettle();

      expect(find.byType(AgentDraftStart), findsNothing);
      expect(find.byType(AgentThreadView), findsOneWidget);
      expect(find.byType(AgentRunView), findsNothing);
      expect(find.text('到哪了？'), findsOneWidget);
      expect(
        find.textContaining('当前会话还没有正在执行的任务', findRichText: true),
        findsOneWidget,
      );
      expect(find.bySemanticsLabel('《项目背景笔记》r3'), findsOneWidget);
      await tester.tap(find.bySemanticsLabel('《项目背景笔记》r3'));
      await tester.pumpAndSettle();
      expect(openedDocId, 'doc-ref-1');
      expect(find.textContaining('工作台'), findsNothing);

      await tester.pumpWidget(const SizedBox.shrink());
      await api.events.close();
      await tester.pump(const Duration(seconds: 31));
    },
  );

  testWidgets(
    'partial delivery renders openable versioned artifacts before Chinese gap banner with resume CTA',
    (tester) async {
      await tester.binding.setSurfaceSize(const Size(1220, 860));
      addTearDown(() => tester.binding.setSurfaceSize(null));

      final now = DateTime.now().toUtc().toIso8601String();
      final api = _HeroRedesignApi(
        conversations: [
          {'id': 'c-part', 'title': '部分交付会话', 'updatedAt': now},
        ],
        tasks: [
          {
            'id': 't-part',
            'goal': '整理访谈并生成汇总表',
            'goalRevision': 2,
            'status': 'blocked',
            'blocker': 'partial_delivery',
            'canResume': true,
            'answer': '已整理好访谈文字摘要，表格因运行环境中断尚未导出。',
            'workspaceOutputs': [
              {
                'id': 'o-delivered',
                'relativePath': 'outputs/interview.md',
                'workspacePath': 'outputs/interview.md',
                'fileName': 'interview.md',
                'role': 'output',
                'sourceKind': 'explicit',
                'version': 2,
                'assetId': 'asset-1',
                'contentType': 'text/markdown',
                'size': utf8.encode('# 示例产物正文').length,
              },
              {
                'id': 'o-draft',
                'relativePath': 'outputs/table_draft.csv',
                'workspacePath': 'outputs/table_draft.csv',
                'fileName': 'table_draft.csv',
                'role': 'output',
                'sourceKind': 'auto_scan',
                'version': 1,
                'assetId': 'asset-2',
                'contentType': 'text/csv',
                'size': utf8.encode('# 示例产物正文').length,
              },
            ],
            'deliveries': [
              {
                'deliveryId': 'd-ans',
                'kind': 'answer',
                'label': '访谈总结',
                'required': true,
                'status': 'delivered',
              },
              {
                'deliveryId': 'd-md',
                'kind': 'output',
                'label': 'interview.md',
                'required': true,
                'status': 'delivered',
                'ref': {
                  'refType': 'output',
                  'sourceTaskId': 't-part',
                  'outputId': 'o-delivered',
                  'version': 2,
                },
              },
              {
                'deliveryId': 'd-csv',
                'kind': 'output',
                'label': 'table_draft.csv',
                'required': false,
                'status': 'draft',
                'ref': {
                  'refType': 'output',
                  'sourceTaskId': 't-part',
                  'outputId': 'o-draft',
                  'version': 1,
                },
              },
              {
                'deliveryId': 'd-gap',
                'kind': 'output',
                'label': '汇总表格导出',
                'required': true,
                'status': 'incomplete',
                'reason': 'sandbox_lost',
                'nextAction': 'resume',
              },
            ],
          },
        ],
      );

      await tester.pumpWidget(
        buildWorkspaceShadApp(
          themeMode: ThemeMode.light,
          appBuilder: (_) => MaterialApp(
            theme: workspaceTheme(Brightness.light),
            home: Scaffold(body: AgentScreen(api: api)),
          ),
        ),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.text('部分交付会话'));
      await tester.pumpAndSettle();

      final artifactFinder = find.byKey(
        const ValueKey('agent-artifact-card-o-delivered'),
      );
      final bannerFinder = find.byKey(
        const ValueKey('agent-task-gap-banner-t-part'),
      );
      expect(artifactFinder, findsOneWidget);
      expect(bannerFinder, findsOneWidget);
      // Openable deliverable renders ABOVE the gap/blocker banner.
      expect(
        tester.getTopLeft(artifactFinder).dy,
        lessThan(tester.getTopLeft(bannerFinder).dy),
      );
      // Primary artifact cards omit ledger noise (v2 / 已交付); draft output stays visible as a card.
      expect(find.text('v2'), findsNothing);
      expect(find.text('已交付'), findsNothing);
      expect(find.text('任务文件（1）'), findsNothing);
      expect(find.text('Markdown 文档'), findsOneWidget);
      expect(find.text('数据表格 · 草稿'), findsOneWidget);
      expect(find.textContaining('partial_delivery'), findsNothing);
      expect(find.textContaining('sandbox_lost'), findsNothing);
      expect(find.textContaining('已完成部分交付'), findsOneWidget);
      expect(find.textContaining('汇总表格导出（未完成）'), findsOneWidget);
      expect(find.textContaining('下一步'), findsNothing);

      // Resume CTA sends unified POST /messages with action: resume.
      await tester.tap(find.text('继续'));
      await tester.pumpAndSettle();
      expect(api.submittedMessages, hasLength(1));
      expect(api.submittedMessages.single['action'], 'resume');
      expect(api.submittedMessages.single['targetTaskId'], 't-part');
      expect(api.submittedMessages.single['expectedGoalRevision'], 2);

      await tester.pumpWidget(const SizedBox.shrink());
      await api.events.close();
      await tester.pump(const Duration(seconds: 31));
    },
  );

  testWidgets(
    'retry with an applied proposal does not render stale delivery warnings',
    (tester) async {
      await tester.binding.setSurfaceSize(const Size(1220, 860));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      final api = _HeroRedesignApi(
        conversations: [
          {
            'id': 'c-retry',
            'title': '重试中的会话',
            'updatedAt': DateTime.now().toIso8601String(),
          },
        ],
        tasks: [
          {
            'id': 't-retry',
            'goal': '继续完成访谈纪要',
            'goalRevision': 2,
            'status': 'running',
            'blocker': 'model_output_incomplete',
            'proposals': [
              {
                'id': 'p-applied',
                'kind': 'document_create',
                'status': 'applied',
                'summary': '访谈纪要已确认',
              },
            ],
            'deliveries': [
              {
                'deliveryId': 'd-answer',
                'kind': 'answer',
                'label': '回答用户问题',
                'required': true,
                'status': 'incomplete',
                'reason': 'model_output_incomplete',
                'nextAction': 'provide_final_answer',
              },
            ],
          },
        ],
      );
      await tester.pumpWidget(
        buildWorkspaceShadApp(
          themeMode: ThemeMode.light,
          appBuilder: (_) => MaterialApp(
            theme: workspaceTheme(Brightness.light),
            home: Scaffold(body: AgentScreen(api: api)),
          ),
        ),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.text('重试中的会话'));
      await tester.pumpAndSettle();

      expect(find.text('访谈纪要已确认'), findsOneWidget);
      expect(
        find.byKey(const ValueKey('agent-task-gap-banner-t-retry')),
        findsNothing,
      );
      expect(find.textContaining('provide_final_answer'), findsNothing);

      await tester.pumpWidget(const SizedBox.shrink());
      await api.events.close();
      await tester.pump(const Duration(seconds: 31));
    },
  );

  testWidgets(
    'sourceRef badge renders 正在修改/基于 pills, opens referenced output, and supports selecting an output as targetRef',
    (tester) async {
      await tester.binding.setSurfaceSize(const Size(1240, 860));
      addTearDown(() => tester.binding.setSurfaceSize(null));

      final now = DateTime.now().toUtc().toIso8601String();
      final api = _HeroRedesignApi(
        conversations: [
          {'id': 'c-ver', 'title': '版本迭代会话', 'updatedAt': now},
        ],
        tasks: [
          {
            'id': 't1',
            'goal': '整理三份访谈',
            'goalRevision': 1,
            'status': 'completed',
            'answer': '已完成初版整理。',
            'createdAt': '2026-11-24T10:00:00Z',
            'workspaceOutputs': [
              {
                'id': 'o1',
                'relativePath': 'outputs/interview.md',
                'workspacePath': 'outputs/interview.md',
                'fileName': 'interview.md',
                'role': 'output',
                'sourceKind': 'explicit',
                'version': 2,
                'assetId': 'asset-1',
                'contentType': 'text/markdown',
                'size': utf8.encode('# 示例产物正文').length,
              },
            ],
          },
          {
            'id': 't2',
            'goal': '去掉第三份访谈',
            'goalRevision': 1,
            'status': 'running',
            'parentTaskId': 't1',
            'createdAt': '2026-11-24T10:05:00Z',
            'sourceRef': {
              'ref': {
                'refType': 'output',
                'sourceTaskId': 't1',
                'outputId': 'o1',
                'version': 2,
              },
              'title': 'interview.md',
              'versionLabel': 'v2',
              'sourceTaskId': 't1',
              'goalRevision': 1,
            },
          },
        ],
      );

      await tester.pumpWidget(
        buildWorkspaceShadApp(
          themeMode: ThemeMode.light,
          appBuilder: (_) => MaterialApp(
            theme: workspaceTheme(Brightness.light),
            home: Scaffold(body: AgentScreen(api: api)),
          ),
        ),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.text('版本迭代会话'));
      await tester.pumpAndSettle();

      // Active linked task displays clickable `正在修改《interview.md》v2` pill.
      final badge = find.byKey(const ValueKey('agent-source-ref-badge-t2'));
      expect(badge, findsOneWidget);
      expect(find.text('正在修改《interview.md》v2'), findsOneWidget);

      // Tapping badge opens the referenced output in the Canvas pane.
      await tester.tap(badge);
      await tester.pumpAndSettle();
      expect(
        find.byKey(const ValueKey('agent-workspace-pane')),
        findsOneWidget,
      );

      // Artifact cards no longer carry a per-card PopupMenuButton; modify action lives in the previewer menu.
      expect(
        find.byKey(const ValueKey('agent-artifact-modify-o1')),
        findsNothing,
      );
      final outputMenu = find.byTooltip('更多产物操作');
      expect(outputMenu, findsOneWidget);
      await tester.tap(outputMenu);
      await tester.pumpAndSettle();
      await tester.tap(find.text('基于此版本继续修改'));
      await tester.pumpAndSettle();
      expect(find.text('修改《interview.md》v2'), findsOneWidget);

      // Enter modification instruction and submit -> sends targetRef to /messages.
      final composerField = find.byWidgetPredicate(
        (w) => w is TextField && (w.decoration?.hintText == '描述你想如何修改这份内容…'),
      );
      await tester.enterText(composerField, '精简第二段');
      await tester.pump();
      await tester.tap(find.byTooltip('排队发送'));
      await tester.pumpAndSettle();
      expect(api.submittedMessages, hasLength(1));
      expect(api.submittedMessages.single['content'], '精简第二段');
      expect(api.submittedMessages.single['targetRef'], {
        'refType': 'output',
        'sourceTaskId': 't1',
        'outputId': 'o1',
        'version': 2,
        'relativePath': 'outputs/interview.md',
      });

      await tester.pumpWidget(const SizedBox.shrink());
      await api.events.close();
      await tester.pump(const Duration(seconds: 31));
    },
  );

  testWidgets(
    'Agent renders user messages, fixed composer, artifact cards, and active conversation selection',
    (tester) async {
      await tester.binding.setSurfaceSize(const Size(1240, 860));
      addTearDown(() => tester.binding.setSurfaceSize(null));

      final now = DateTime.now().toUtc().toIso8601String();
      final api = _HeroRedesignApi(
        conversations: [
          {'id': 'c-s2', 'title': 'Scheme 2 验证会话', 'updatedAt': now},
        ],
        messages: [
          {
            'id': 's2-goal',
            'role': 'user',
            'content': '无边框气泡验证',
            'linkedTaskId': 't-s2',
          },
        ],
        tasks: [
          {
            'id': 't-s2',
            'goal': '无边框气泡验证',
            'goalRevision': 1,
            'status': 'completed',
            'toolCalls': 3,
            'activeMillis': 2000,
            'answer': '已完成重构。',
            'workspaceOutputs': [
              {
                'id': 'o-s2',
                'relativePath': 'outputs/spec.md',
                'workspacePath': 'outputs/spec.md',
                'fileName': 'spec.md',
                'role': 'output',
                'sourceKind': 'explicit',
                'version': 3,
                'assetId': 'asset-s2',
                'contentType': 'text/markdown',
                'size': utf8.encode('# 示例产物正文').length,
              },
            ],
          },
        ],
      );

      await tester.pumpWidget(
        buildWorkspaceShadApp(
          themeMode: ThemeMode.light,
          appBuilder: (_) => MaterialApp(
            theme: workspaceTheme(Brightness.light),
            home: Scaffold(body: AgentScreen(api: api)),
          ),
        ),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.text('Scheme 2 验证会话'));
      await tester.pumpAndSettle();

      const kb = KbTokens.light;

      // The user bubble uses Native soft well fill with 24px tile radius.
      final bubbleContainer = tester.widget<Container>(
        find
            .ancestor(
              of: find.text('无边框气泡验证'),
              matching: find.byType(Container),
            )
            .first,
      );
      final bubbleDeco = bubbleContainer.decoration! as BoxDecoration;
      expect(bubbleDeco.color, kb.well);
      expect(bubbleDeco.border, isNull);
      expect(bubbleDeco.borderRadius, kb.borderRadiusTile);

      // 2. Collapsed execution status and duration.
      expect(find.text('已生成回答 · 2 秒'), findsOneWidget);

      final output = find.byKey(const ValueKey('agent-artifact-card-o-s2'));
      expect(tester.widget<InkWell>(output).onTap, isNotNull);
      expect(find.text('任务文件（1）'), findsNothing);

      // The prompt input keeps a visible hairline outline on its reading surface.
      final composerCard = tester.widget<AnimatedContainer>(
        find.descendant(
          of: find.byType(AgentComposerCard),
          matching: find.byWidgetPredicate(
            (w) =>
                w is AnimatedContainer &&
                w.decoration is BoxDecoration &&
                (w.decoration! as BoxDecoration).borderRadius ==
                    BorderRadius.circular(kb.radiusHeroPanel),
          ),
        ),
      );
      final composerDeco = composerCard.decoration! as BoxDecoration;
      expect(composerDeco.color, kb.readingSurface);
      expect(composerDeco.border, isA<Border>());
      expect(composerDeco.boxShadow, isNotEmpty);

      // 5. Borderless kb.subtle active sidebar tile.
      final activeTileContainer = tester.widget<Container>(
        find
            .ancestor(
              of: find.descendant(
                of: find.byType(AgentConversationList),
                matching: find.text('Scheme 2 验证会话'),
              ),
              matching: find.byWidgetPredicate(
                (w) =>
                    w is Container &&
                    w.decoration is BoxDecoration &&
                    (w.decoration! as BoxDecoration).color == kb.subtle,
              ),
            )
            .first,
      );
      final tileDeco = activeTileContainer.decoration! as BoxDecoration;
      expect(tileDeco.border, isNull);

      await tester.pumpWidget(const SizedBox.shrink());
      await api.events.close();
      await tester.pump(const Duration(seconds: 31));
    },
  );
}
