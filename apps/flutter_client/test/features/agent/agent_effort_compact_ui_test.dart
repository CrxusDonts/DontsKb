import 'dart:async';
import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:dontskb_client/app/workspace_theme.dart';
import 'package:dontskb_client/data/api_client.dart';
import 'package:dontskb_client/features/agent/agent_composer_model.dart';
import 'package:dontskb_client/features/agent/agent_controller.dart';
import 'package:dontskb_client/features/agent/agent_location.dart';
import 'package:dontskb_client/features/agent/agent_model_editor.dart';
import 'package:dontskb_client/features/agent/agent_protocol.dart';
import 'package:dontskb_client/features/agent/agent_screen.dart';
import 'package:dontskb_client/ui/core/ui_core.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

class _EffortCompactApi extends ApiClient {
  _EffortCompactApi({
    this.initialEffort,
    this.initialProfileId = 'p-gemini',
    this.skillsFail = false,
    List<Map<String, dynamic>>? tasks,
    Map<String, dynamic>? contextUsage,
  }) : tasks = tasks ?? <Map<String, dynamic>>[],
       contextUsage =
           contextUsage ??
           <String, dynamic>{
             'usedTokens': 42000,
             'meterMaxTokens': 200000,
             'hardWindowTokens': 1000000,
             'triggerTokens': 160000,
             'reservedOutputTokens': 16384,
             'windowSource': 'inferred',
             'estimationMode': 'exact',
             'modelName': 'gemini-4-neon',
             'historyTurns': 4,
             'historyOmitted': 0,
             'compactableTurns': 4,
             'canCompact': true,
             'compactDisabledReason': null,
             'breakdown': {
               'systemAndTools': 2000,
               'compactionSummary': 0,
               'history': 36000,
               'workingSet': 4000,
               'currentTask': 0,
             },
             'lastCompaction': null,
           },
       super(origin: Uri.parse('http://localhost'));

  String? initialEffort;
  String initialProfileId;
  bool skillsFail;
  final List<Map<String, dynamic>> tasks;
  Map<String, dynamic> contextUsage;

  final StreamController<List<int>> events =
      StreamController<List<int>>.broadcast();
  final List<Map<String, dynamic>> effortPuts = <Map<String, dynamic>>[];
  final List<Map<String, dynamic>> modelPuts = <Map<String, dynamic>>[];
  final List<Map<String, dynamic>> createPosts = <Map<String, dynamic>>[];
  final List<Map<String, dynamic>> messagePosts = <Map<String, dynamic>>[];
  final List<Map<String, dynamic>> compactionPosts = <Map<String, dynamic>>[];
  final List<Map<String, dynamic>> modelProfilePosts = <Map<String, dynamic>>[];
  Completer<void>? effortPutGate;
  ApiException? nextEffortError;
  int modelSelectionRevision = 1;
  int sequence = 1;

  List<Map<String, dynamic>> get providers => [
    {
      'id': 'prov-google',
      'name': 'Google',
      'baseUrl': 'https://generativelanguage.googleapis.com',
      'apiStyle': 'gemini',
      'revision': 1,
      'archived': false,
      'useProxy': false,
      'hasApiKey': true,
    },
    {
      'id': 'prov-openai',
      'name': 'OpenAI',
      'baseUrl': 'https://api.openai.com/v1',
      'apiStyle': 'responses',
      'revision': 1,
      'archived': false,
      'useProxy': false,
      'hasApiKey': true,
    },
  ];

  List<Map<String, dynamic>> get profiles => [
    {
      'id': 'p-gemini',
      'name': 'Gemini 4 Neon',
      'modelName': 'gemini-4-neon',
      'providerId': 'prov-google',
      'enabled': true,
      'archived': false,
      'configurationVersionId': 'v-gem',
      'revision': 1,
      'reasoningSummary': true,
      'options': {
        'reasoningEffort': 'medium',
        'maxOutputTokens': 16384,
        'requestTimeoutSeconds': 180,
      },
      'supportedEfforts': const <String>[],
      'effectiveSupportedEfforts': const <String>['low', 'medium', 'high'],
      'supportedEffortsSource': 'inferred',
      'supportsVision': true,
    },
    {
      'id': 'p-gpt54',
      'name': 'GPT-5.4',
      'modelName': 'gpt-5.4',
      'providerId': 'prov-openai',
      'enabled': true,
      'archived': false,
      'configurationVersionId': 'v-gpt54',
      'revision': 1,
      'reasoningSummary': true,
      'options': {
        'reasoningEffort': null,
        'maxOutputTokens': 16384,
        'requestTimeoutSeconds': 180,
      },
      'supportedEfforts': const <String>[],
      'effectiveSupportedEfforts': const <String>[
        'low',
        'medium',
        'high',
        'xhigh',
      ],
      'supportedEffortsSource': 'inferred',
      'supportsVision': true,
    },
    {
      'id': 'p-gpt4o',
      'name': 'GPT-4o',
      'modelName': 'gpt-4o',
      'providerId': 'prov-openai',
      'enabled': true,
      'archived': false,
      'configurationVersionId': 'v-4o',
      'revision': 1,
      'reasoningSummary': false,
      'options': {'maxOutputTokens': 8192, 'requestTimeoutSeconds': 120},
      'supportedEfforts': const <String>[],
      'effectiveSupportedEfforts': const <String>[],
      'supportedEffortsSource': 'none',
      'supportsVision': true,
    },
  ];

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
          'title': '思考强度测试会话',
          'updatedAt': '2026-12-05T10:00:00Z',
          'approvalMode': 'default',
          'reasoningEffort': initialEffort,
        },
      ];
    }
    if (path == '/api/v1/agent/approval-settings') {
      return {'defaultMode': 'default'};
    }
    if (path == '/api/v1/agent/conversations/conv-1/snapshot' ||
        path == '/api/v1/agent/conversations/conv-new/snapshot') {
      final convId = path.contains('conv-new') ? 'conv-new' : 'conv-1';
      return {
        'conversation': {
          'id': convId,
          'title': '思考强度测试会话',
          'approvalMode': 'default',
          'reasoningEffort': initialEffort,
        },
        'sequence': sequence,
        'tasks': tasks,
        'messages': const [],
        'references': const [],
        'contextUsage': contextUsage,
      };
    }
    if (path.endsWith('/schedules')) return const [];
    if (path.endsWith('/model-providers')) {
      return {'revision': 1, 'items': providers};
    }
    if (path == '/api/v1/agent/model-profiles') {
      return {
        'revision': 1,
        'defaultSource': 'personal',
        'defaultProfileId': initialProfileId,
        'items': profiles,
      };
    }
    if (path.endsWith('/model')) {
      return {
        'revision': modelSelectionRevision,
        'selection': {'source': 'personal', 'profileId': initialProfileId},
      };
    }
    if (path == '/api/v1/agent/skills') {
      if (skillsFail) {
        throw const ApiException(message: '技能服务不可用', statusCode: 503);
      }
      return [
        {'id': 'skill-1', 'name': 'technical-writing', 'description': '技术文档润色'},
      ];
    }
    return const [];
  }

  @override
  Future<Object?> put(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    final body = Map<String, dynamic>.from(data as Map);
    if (path.endsWith('/reasoning-effort')) {
      effortPuts.add(body);
      if (effortPutGate case final gate?) {
        await gate.future;
      }
      if (nextEffortError case final err?) {
        nextEffortError = null;
        throw err;
      }
      initialEffort = body['reasoningEffort'] as String?;
      return {
        'id': 'conv-1',
        'title': '思考强度测试会话',
        'approvalMode': 'default',
        'reasoningEffort': initialEffort,
      };
    }
    if (path.endsWith('/model')) {
      modelPuts.add(body);
      final selection = Map<String, dynamic>.from(body['selection'] as Map);
      initialProfileId = selection['profileId'] as String;
      modelSelectionRevision++;
      return {
        'revision': modelSelectionRevision,
        'selection': {'source': 'personal', 'profileId': initialProfileId},
      };
    }
    return const <String, dynamic>{};
  }

  @override
  Future<Object?> post(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    final body = Map<String, dynamic>.from(data as Map);
    if (path == '/api/v1/agent/conversations') {
      createPosts.add(body);
      initialEffort = body['initialReasoningEffort'] as String?;
      return {
        'id': 'conv-new',
        'title': '新对话',
        'approvalMode': 'default',
        'reasoningEffort': initialEffort,
      };
    }
    if (path.endsWith('/messages')) {
      messagePosts.add(body);
      return {
        'userMessage': {
          'id': 'msg-1',
          'operationId': body['operationId'],
          'conversationId': 'conv-new',
          'role': 'user',
          'kind': 'user_input',
          'content': body['content'],
        },
      };
    }
    if (path.endsWith('/compactions')) {
      compactionPosts.add(body);
      return {
        'id': 'cmp-1',
        'conversationId': 'conv-1',
        'messageId': 'msg-cmp-1',
        'compactedTurns': 3,
        'sourceChars': 5000,
        'summaryChars': 400,
        'instruction': body['instruction'],
        'summary': '已整理阶段摘要',
        'createdAt': '2026-12-05T10:05:00Z',
        'sequence': ++sequence,
      };
    }
    if (path == '/api/v1/agent/model-profiles') {
      modelProfilePosts.add(body);
      return {'id': 'new-prof', ...body};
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

void main() {
  group('protocol & controller reasoning effort sync', () {
    test('AgentEvent & AgentSnapshot handle reasoning_effort_changed including missing-key reset to null', () {
      final initial = AgentSnapshot(
        {'id': 'conv-1', 'title': '会话', 'reasoningEffort': 'high'},
        const [],
        2,
      );
      expect(initial.reasoningEffort, 'high');

      // Missing reasoningEffort key (Jackson NON_NULL) MUST reset to null.
      final resetEvent = AgentEvent.fromJson({
        'schemaVersion': 2,
        'eventId': 'e-3',
        'conversationId': 'conv-1',
        'taskId': null,
        'sequence': 3,
        'kind': 'reasoning_effort_changed',
        'payload': <String, dynamic>{},
      }, 'conv-1');
      final afterReset = initial.apply(resetEvent);
      expect(afterReset.reasoningEffort, isNull);
      expect(afterReset.sequence, 3);

      // Explicit string value updates reasoningEffort.
      final setEvent = AgentEvent.fromJson({
        'schemaVersion': 2,
        'eventId': 'e-4',
        'conversationId': 'conv-1',
        'taskId': null,
        'sequence': 4,
        'kind': 'reasoning_effort_changed',
        'payload': {'reasoningEffort': 'xhigh'},
      }, 'conv-1');
      final afterSet = afterReset.apply(setEvent);
      expect(afterSet.reasoningEffort, 'xhigh');
      expect(afterSet.sequence, 4);
    });

    test('AgentController.setReasoningEffort & model switch reconciliation keep effort valid', () async {
      final api = _EffortCompactApi(initialProfileId: 'p-gpt54');
      addTearDown(api.events.close);
      final controller = AgentController(api);
      addTearDown(controller.dispose);

      await controller.select('conv-1');
      await controller.loadModels();

      expect(await controller.setReasoningEffort('xhigh'), isTrue);
      expect(api.effortPuts.last, {'reasoningEffort': 'xhigh'});
      expect(controller.reasoningEffort, 'xhigh');

      // Switching to p-gemini (does NOT support xhigh) clears reasoningEffort to null.
      await controller.chooseModel('p-gemini');
      expect(controller.reasoningEffort, isNull);

      // Set effort to high on p-gemini, then switch to p-gpt54 (supports high) -> retains high.
      expect(await controller.setReasoningEffort('high'), isTrue);
      await controller.chooseModel('p-gpt54');
      expect(controller.reasoningEffort, 'high');

      // Explicitly reset to null sends {'reasoningEffort': null}.
      expect(await controller.setReasoningEffort(null), isTrue);
      expect(api.effortPuts.last.containsKey('reasoningEffort'), isTrue);
      expect(api.effortPuts.last['reasoningEffort'], isNull);
      expect(controller.reasoningEffort, isNull);
    });
  });

  group(
    'unified AgentModelPicker (wide popover, mobile sheet, narrow widths)',
    () {
      testWidgets(
        'desktop popover uses blur-free KbGlassPanel.reading, TextAlign.start, silent Tooltip while open, amber override suffix, and stays open across model + effort switches',
        (tester) async {
          KbMotion.disableContinuousAnimations = true;
          addTearDown(() => KbMotion.disableContinuousAnimations = false);
          tester.view.devicePixelRatio = 1;
          tester.view.physicalSize = const Size(1280, 900);
          addTearDown(tester.view.resetDevicePixelRatio);
          addTearDown(tester.view.resetPhysicalSize);

          final api = _EffortCompactApi(
            initialProfileId: 'p-gemini',
            initialEffort: null,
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

          final kb = tester.element(find.byType(AgentModelPicker)).kb;
          final pickerFinder = find.byKey(const ValueKey('agent-model-picker'));
          final suffixFinder = find.byKey(
            const ValueKey('agent-model-effort-suffix'),
          );

          // Following model default ('medium'): muted kb.ink2 suffix `· 中`.
          expect(
            find.descendant(
              of: pickerFinder,
              matching: find.text('Gemini 4 Neon'),
            ),
            findsOneWidget,
          );
          expect(tester.widget<Text>(suffixFinder).data, '· 中');
          expect(tester.widget<Text>(suffixFinder).style?.color, kb.ink2);

          // Trigger Tooltip is active while closed.
          final tooltipFinder = find.ancestor(
            of: pickerFinder,
            matching: find.byType(Tooltip),
          );
          expect(tester.widget<Tooltip>(tooltipFinder).message, isNotEmpty);

          // Open desktop popover.
          await tester.tap(pickerFinder);
          await tester.pumpAndSettle();

          // Trigger Tooltip is silenced while open.
          expect(tester.widget<Tooltip>(tooltipFinder).message, isEmpty);

          // Blur-free KbGlassPanel.reading with ZERO BackdropFilter inside popover (#87).
          final surface = find.byKey(
            const ValueKey('agent-model-popover-surface'),
          );
          expect(surface, findsOneWidget);
          expect(tester.widget<KbGlassPanel>(surface).enableBlur, isFalse);
          expect(
            find.descendant(of: surface, matching: find.byType(BackdropFilter)),
            findsNothing,
          );

          // DefaultTextStyle inside popover is TextAlign.start.
          final footerHeader = find.text('思考强度');
          expect(footerHeader, findsOneWidget);
          expect(
            DefaultTextStyle.of(tester.element(footerHeader)).textAlign,
            TextAlign.start,
          );
          expect(find.text('跟随默认 (中)'), findsOneWidget);
          expect(
            find.byKey(const ValueKey('agent-effort-segmented')),
            findsOneWidget,
          );

          // Failure keeps popover open and shows inline error.
          api.nextEffortError = const ApiException(
            message: '档位切换暂不可用',
            statusCode: 500,
          );
          await tester.tap(
            find.byKey(const ValueKey('agent-effort-option-high')),
          );
          await tester.pumpAndSettle();
          expect(surface, findsOneWidget);
          expect(find.text('档位切换暂不可用'), findsOneWidget);

          // Pending spinner while in-flight, then amber override suffix when settled, popover stays open.
          final gate = Completer<void>();
          api.effortPutGate = gate;
          await tester.tap(
            find.byKey(const ValueKey('agent-effort-option-high')),
          );
          await tester.pump();
          expect(
            find.descendant(
              of: find.byKey(const ValueKey('agent-effort-footer')),
              matching: find.byType(KbSpinner),
            ),
            findsOneWidget,
          );
          expect(surface, findsOneWidget);

          gate.complete();
          api.effortPutGate = null;
          await tester.pumpAndSettle();
          expect(surface, findsOneWidget);
          expect(find.text('深度分析与复杂任务'), findsOneWidget);
          expect(tester.widget<Text>(suffixFinder).data, '· 高');
          expect(tester.widget<Text>(suffixFinder).style?.color, kb.amber);

          // Switching to GPT-5.4 keeps popover open and refreshes footer efforts to include 极高.
          await tester.tap(find.text('GPT-5.4').last);
          await tester.pumpAndSettle();
          expect(surface, findsOneWidget);
          expect(
            find.byKey(const ValueKey('agent-effort-option-xhigh')),
            findsOneWidget,
          );

          // Switching to non-reasoning GPT-4o keeps popover open, hides footer, and shows pure model name.
          await tester.tap(find.text('GPT-4o').last);
          await tester.pumpAndSettle();
          expect(surface, findsOneWidget);
          expect(
            find.byKey(const ValueKey('agent-effort-footer')),
            findsNothing,
          );
          expect(suffixFinder, findsNothing);

          await tester.pumpWidget(const SizedBox.shrink());
          await tester.pump(const Duration(seconds: 1));
        },
      );

      testWidgets(
        'compact viewport opens adaptive sheet titled 模型与思考强度 with pinned KbSegmentedControl and keeps sheet open on switches',
        (tester) async {
          KbMotion.disableContinuousAnimations = true;
          addTearDown(() => KbMotion.disableContinuousAnimations = false);
          tester.view.devicePixelRatio = 1;
          tester.view.physicalSize = const Size(393, 852);
          addTearDown(tester.view.resetDevicePixelRatio);
          addTearDown(tester.view.resetPhysicalSize);

          final api = _EffortCompactApi(initialProfileId: 'p-gemini');
          addTearDown(api.events.close);

          await tester.pumpWidget(
            _wrapApp(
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

          await tester.tap(
            find.byKey(const ValueKey('agent-mobile-composer-plus')),
          );
          await tester.pumpAndSettle();
          await tester.tap(
            find.byKey(const ValueKey('agent-composer-sheet-model')),
          );
          await tester.pumpAndSettle();

          expect(find.text('模型与思考强度'), findsOneWidget);
          expect(
            find.byKey(const ValueKey('agent-effort-segmented')),
            findsOneWidget,
          );

          await tester.tap(
            find.byKey(const ValueKey('agent-effort-option-high')),
          );
          await tester.pumpAndSettle();
          expect(find.text('模型与思考强度'), findsOneWidget);
          expect(api.effortPuts.last, {'reasoningEffort': 'high'});

          await tester.tap(find.text('GPT-5.4').last);
          await tester.pumpAndSettle();
          expect(find.text('模型与思考强度'), findsOneWidget);
          expect(
            find.byKey(const ValueKey('agent-effort-option-xhigh')),
            findsOneWidget,
          );

          await tester.pumpWidget(const SizedBox.shrink());
          await tester.pump(const Duration(seconds: 1));
        },
      );

      testWidgets(
        'narrow widths keep · shortEffort at 340px, hide suffix below 320px, and avoid widthless center Container (#115)',
        (tester) async {
          KbMotion.disableContinuousAnimations = true;
          addTearDown(() => KbMotion.disableContinuousAnimations = false);

          final api = _EffortCompactApi(
            initialProfileId: 'p-gemini',
            initialEffort: 'high',
          );
          addTearDown(api.events.close);
          final controller = AgentController(api);
          addTearDown(controller.dispose);
          final composerModel = AgentComposerModel(controller);
          addTearDown(composerModel.dispose);
          await composerModel.loadHeroCatalog();
          composerModel.selectHeroReasoningEffort('high');

          // 340px companion width: suffix visible, zero overflow.
          await tester.pumpWidget(
            _wrapApp(
              Center(
                child: SizedBox(
                  width: 340,
                  child: AgentComposerLayoutScope(
                    composerWidth: 340,
                    hasSupplementButton: false,
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Flexible(child: AgentModelPicker(model: composerModel)),
                      ],
                    ),
                  ),
                ),
              ),
            ),
          );
          await tester.pumpAndSettle();
          expect(
            find.byKey(const ValueKey('agent-model-effort-suffix')),
            findsOneWidget,
          );
          expect(tester.takeException(), isNull);

          // #115 guard: no widthless Container(alignment: Alignment.center) inside trigger.
          final triggerFinder = find.byKey(
            const ValueKey('agent-model-picker'),
          );
          final badContainers = find.descendant(
            of: triggerFinder,
            matching: find.byWidgetPredicate(
              (w) => w is Container && w.alignment == Alignment.center,
            ),
          );
          expect(badContainers, findsNothing);

          // < 320px ultra-narrow width: hides suffix cleanly while Semantics retains full info.
          await tester.pumpWidget(
            _wrapApp(
              Center(
                child: SizedBox(
                  width: 310,
                  child: AgentComposerLayoutScope(
                    composerWidth: 310,
                    hasSupplementButton: false,
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Flexible(child: AgentModelPicker(model: composerModel)),
                      ],
                    ),
                  ),
                ),
              ),
            ),
          );
          await tester.pumpAndSettle();
          expect(
            find.byKey(const ValueKey('agent-model-effort-suffix')),
            findsNothing,
          );
          expect(
            find.bySemanticsLabel('Gemini 4 Neon · 思考强度：高'),
            findsOneWidget,
          );
          expect(tester.takeException(), isNull);
        },
      );

      testWidgets(
        'hero pre-conversation submits initialReasoningEffort and clears it on new conversation',
        (tester) async {
          KbMotion.disableContinuousAnimations = true;
          addTearDown(() => KbMotion.disableContinuousAnimations = false);
          tester.view.devicePixelRatio = 1;
          tester.view.physicalSize = const Size(1280, 900);
          addTearDown(tester.view.resetDevicePixelRatio);
          addTearDown(tester.view.resetPhysicalSize);

          final api = _EffortCompactApi(initialProfileId: 'p-gemini');
          addTearDown(api.events.close);

          await tester.pumpWidget(_wrapApp(AgentScreen(api: api)));
          await tester.pumpAndSettle();

          // Select 'high' in pre-conversation picker.
          await tester.tap(find.byKey(const ValueKey('agent-model-picker')));
          await tester.pumpAndSettle();
          await tester.tap(
            find.byKey(const ValueKey('agent-effort-option-high')),
          );
          await tester.pumpAndSettle();

          final composer = find.byWidgetPredicate(
            (w) =>
                w is TextField &&
                (w.decoration?.hintText?.startsWith('向 Agent 提问') ?? false),
          );
          await tester.enterText(composer, '首条带思考强度的消息');
          await tester.tap(find.byTooltip('发送'));
          await tester.pumpAndSettle();

          expect(api.createPosts, hasLength(1));
          expect(api.createPosts.single['initialReasoningEffort'], 'high');
          expect(api.messagePosts, hasLength(1));

          await tester.pumpWidget(const SizedBox.shrink());
          await tester.pump(const Duration(seconds: 1));
        },
      );
    },
  );

  group(
    '/compact unified slash menu, draft guard, and submit interception',
    () {
      testWidgets(
        'pins /compact at start-of-input even when skill fetch fails, omits mid-sentence, completes /compact , and guards non-empty draft on context meter shortcut',
        (tester) async {
          KbMotion.disableContinuousAnimations = true;
          addTearDown(() => KbMotion.disableContinuousAnimations = false);
          tester.view.devicePixelRatio = 1;
          tester.view.physicalSize = const Size(1280, 900);
          addTearDown(tester.view.resetDevicePixelRatio);
          addTearDown(tester.view.resetPhysicalSize);

          final api = _EffortCompactApi(skillsFail: true);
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

          final composer = find.byWidgetPredicate(
            (w) =>
                w is TextField &&
                (w.decoration?.hintText?.startsWith('向 Agent 提问') ?? false),
          );
          // Updated placeholder text.
          expect(
            tester.widget<TextField>(composer).decoration?.hintText,
            '向 Agent 提问…（@ 引用页面或收集，/ 命令与技能）',
          );

          // Non-empty draft guard when tapping context meter ghost footer.
          await tester.enterText(composer, '我的未发草稿');
          await tester.pumpAndSettle();
          await tester.tap(
            find.byKey(const ValueKey('agent-context-meter-button')),
          );
          await tester.pumpAndSettle();
          await tester.tap(
            find.byKey(const ValueKey('agent-context-meter-compact-shortcut')),
          );
          await tester.pumpAndSettle();
          expect(find.text('输入框已有未发送草稿，清空后输入 /compact 即可压缩'), findsOneWidget);
          expect(tester.widget<TextField>(composer).controller!.text, '我的未发草稿');

          // Mid-sentence `/` MUST NOT show /compact.
          await tester.tap(composer);
          await tester.enterText(composer, '帮我用 /com');
          tester.widget<TextField>(composer).controller!.selection =
              const TextSelection.collapsed(offset: 8);
          await tester.pump(const Duration(milliseconds: 160));
          await tester.pumpAndSettle();
          expect(
            find.byKey(const ValueKey('agent-quick-command-compact')),
            findsNothing,
          );

          // Start-of-input `/压缩` MUST show pinned 命令 section with /compact even though skills failed!
          await tester.enterText(composer, '/压缩');
          tester.widget<TextField>(composer).controller!.selection =
              const TextSelection.collapsed(offset: 3);
          await tester.pump(const Duration(milliseconds: 160));
          await tester.pumpAndSettle();
          expect(find.text('命令'), findsOneWidget);
          expect(find.text('可选：保留重点'), findsOneWidget);
          final compactRow = find.byKey(
            const ValueKey('agent-quick-command-compact'),
          );
          expect(compactRow, findsOneWidget);
          expect(
            find.descendant(
              of: compactRow,
              matching: find.byIcon(LucideIcons.minimize2),
            ),
            findsOneWidget,
          );

          // Selecting /compact inserts `/compact `, closes menu, and shows inline command bar.
          await tester.tap(compactRow);
          await tester.pumpAndSettle();
          expect(
            tester.widget<TextField>(composer).controller!.text,
            '/compact ',
          );
          expect(compactRow, findsNothing);
          expect(
            find.byKey(const ValueKey('agent-compact-command-bar')),
            findsOneWidget,
          );
          expect(find.text('压缩上下文 · Enter 立即执行'), findsOneWidget);

          await tester.pumpWidget(const SizedBox.shrink());
          await tester.pump(const Duration(seconds: 1));
        },
      );

      testWidgets(
        'intercepts /compact in running task (hiding onSupplement) and pre-conversation __new__ without ever calling POST /messages',
        (tester) async {
          KbMotion.disableContinuousAnimations = true;
          addTearDown(() => KbMotion.disableContinuousAnimations = false);
          tester.view.devicePixelRatio = 1;
          tester.view.physicalSize = const Size(1280, 900);
          addTearDown(tester.view.resetDevicePixelRatio);
          addTearDown(tester.view.resetPhysicalSize);

          // 1. Running task: hides `补充到当前任务`, intercepts Enter/Send, zero POST /messages.
          final runningApi = _EffortCompactApi(
            tasks: [
              {
                'id': 'task-run',
                'conversationId': 'conv-1',
                'goal': '运行中任务',
                'goalRevision': 1,
                'status': 'running',
              },
            ],
            contextUsage: {
              'usedTokens': 50000,
              'meterMaxTokens': 200000,
              'hardWindowTokens': 1000000,
              'triggerTokens': 160000,
              'reservedOutputTokens': 16384,
              'windowSource': 'inferred',
              'estimationMode': 'exact',
              'modelName': 'gemini-4-neon',
              'historyTurns': 4,
              'historyOmitted': 0,
              'compactableTurns': 4,
              'canCompact': false,
              'compactDisabledReason': '当前有任务运行、排队或等待确认，完成后可压缩上下文',
              'breakdown': {
                'systemAndTools': 2000,
                'compactionSummary': 0,
                'history': 44000,
                'workingSet': 4000,
                'currentTask': 0,
              },
              'lastCompaction': null,
            },
          );
          addTearDown(runningApi.events.close);

          await tester.pumpWidget(
            _wrapApp(
              AgentScreen(
                api: runningApi,
                location: agentLocation(
                  AgentView.conversation,
                  conversation: 'conv-1',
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

          // Normal text shows `补充到当前任务`.
          await tester.enterText(composer, '普通补充内容');
          await tester.pumpAndSettle();
          expect(find.text('补充到当前任务'), findsOneWidget);

          // Typing `/compact` hides `补充到当前任务`, shows disabled reason, and blocks POST /messages.
          await tester.enterText(composer, '/compact 保留关键决策');
          await tester.pumpAndSettle();
          expect(find.text('补充到当前任务'), findsNothing);
          expect(find.text('当前有任务运行、排队或等待确认，完成后可压缩上下文'), findsOneWidget);
          await tester.tap(find.byTooltip('排队发送'));
          await tester.pumpAndSettle();
          expect(runningApi.messagePosts, isEmpty);
          expect(runningApi.compactionPosts, isEmpty);

          // 2. Pre-conversation (__new__): intercepts /compact without creating conversation or sending message.
          final newApi = _EffortCompactApi();
          addTearDown(newApi.events.close);
          await tester.pumpWidget(
            _wrapApp(
              AgentScreen(key: const ValueKey('agent-screen-new'), api: newApi),
            ),
          );
          await tester.pumpAndSettle();

          final newComposer = find.byWidgetPredicate(
            (w) =>
                w is TextField &&
                (w.decoration?.hintText?.startsWith('向 Agent 提问') ?? false),
          );
          await tester.enterText(newComposer, '/compact');
          await tester.pumpAndSettle();
          expect(
            find.descendant(
              of: find.byKey(const ValueKey('agent-compact-command-bar')),
              matching: find.text('开始对话后可压缩上下文'),
            ),
            findsOneWidget,
          );
          await tester.tap(find.byTooltip('发送'));
          await tester.pumpAndSettle();
          expect(newApi.createPosts, isEmpty);
          expect(newApi.messagePosts, isEmpty);
          expect(newApi.compactionPosts, isEmpty);

          await tester.pumpWidget(const SizedBox.shrink());
          await tester.pump(const Duration(seconds: 1));
        },
      );
    },
  );

  group('AgentModelEditor Gemini unlock and preset Chips', () {
    testWidgets(
      'supports Gemini thinking auto-inference, preset Chips, canonical chip toggles, and saves with supportedEfforts=[] + default effort',
      (tester) async {
        KbMotion.disableContinuousAnimations = true;
        addTearDown(() => KbMotion.disableContinuousAnimations = false);
        tester.view.devicePixelRatio = 1;
        tester.view.physicalSize = const Size(1200, 1050);
        addTearDown(tester.view.resetDevicePixelRatio);
        addTearDown(tester.view.resetPhysicalSize);

        final api = _EffortCompactApi();
        addTearDown(api.events.close);
        final geminiProvider = api.providers.first;

        await tester.pumpWidget(
          _wrapApp(AgentModelEditor(api: api, provider: geminiProvider)),
        );
        await tester.pumpAndSettle();

        Finder field(String label) => find.byWidgetPredicate(
          (w) => w is TextField && w.decoration?.labelText == label,
        );

        await tester.enterText(field('名称'), 'Gemini Flash 2.5');
        await tester.enterText(field('模型标识'), 'gemini-2.5-flash');
        await tester.tap(find.text('高级设置'));
        await tester.pumpAndSettle();

        // Auto-inferred preview for gemini-2.5-flash.
        expect(find.text('自动识别：无 / 低 / 中 / 高'), findsOneWidget);

        // reasoningSummary defaults to ON for new Gemini thinking-capable models.
        final summarySwitch = find.byKey(
          const ValueKey('agent-model-reasoning-summary-switch'),
        );
        await tester.ensureVisible(summarySwitch);
        expect(tester.widget<ShadSwitch>(summarySwitch).enabled, isTrue);
        expect(tester.widget<ShadSwitch>(summarySwitch).value, isTrue);

        // Click preset `低 / 中 / 高` -> enters custom mode.
        await tester.ensureVisible(
          find.byKey(const ValueKey('agent-effort-preset-lmh')),
        );
        await tester.tap(find.byKey(const ValueKey('agent-effort-preset-lmh')));
        await tester.pumpAndSettle();
        expect(find.text('已自定义：低 / 中 / 高'), findsOneWidget);

        // Select default effort `高`, then toggle off `高` -> default effort resets to Auto.
        final defaultSelect = find.byKey(
          const ValueKey('agent-model-default-effort'),
        );
        await tester.ensureVisible(defaultSelect);
        await tester.tap(defaultSelect);
        await tester.pumpAndSettle();
        await tester.tap(find.text('高').last);
        await tester.pumpAndSettle();

        await tester.ensureVisible(
          find.byKey(const ValueKey('agent-effort-chip-high')),
        );
        await tester.tap(find.byKey(const ValueKey('agent-effort-chip-high')));
        await tester.pumpAndSettle();
        expect(find.text('已自定义：低 / 中'), findsOneWidget);
        expect(find.text('自动（由模型决定）'), findsOneWidget);

        // Click `恢复自动` -> returns to auto mode (`supportedEfforts: []`) and select default `高`.
        await tester.ensureVisible(
          find.byKey(const ValueKey('agent-effort-preset-auto')),
        );
        await tester.tap(
          find.byKey(const ValueKey('agent-effort-preset-auto')),
        );
        await tester.pumpAndSettle();
        expect(find.text('自动识别：无 / 低 / 中 / 高'), findsOneWidget);

        await tester.ensureVisible(defaultSelect);
        await tester.tap(defaultSelect);
        await tester.pumpAndSettle();
        await tester.tap(find.text('高').last);
        await tester.pumpAndSettle();

        // Save model profile: verifies supportedEfforts=[], reasoningEffort='high', reasoningSummary=true.
        await tester.tap(find.text('保存模型'));
        await tester.pumpAndSettle();
        expect(api.modelProfilePosts, hasLength(1));
        expect(api.modelProfilePosts.single['supportedEfforts'], isEmpty);
        expect(api.modelProfilePosts.single['reasoningEffort'], 'high');
        expect(api.modelProfilePosts.single['reasoningSummary'], isTrue);
      },
    );
  });
}
