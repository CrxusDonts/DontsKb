import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:desktop_drop/desktop_drop.dart';
import 'package:dio/dio.dart';
import 'package:dontskb_client/app/workspace_shell.dart';
import 'package:dontskb_client/app/workspace_theme.dart';
import 'package:dontskb_client/data/api_client.dart';
import 'package:dontskb_client/features/agent/agent_controller.dart';
import 'package:dontskb_client/features/agent/agent_conversation_draft.dart';
import 'package:dontskb_client/features/agent/agent_execution_detail_view.dart';
import 'package:dontskb_client/features/agent/agent_execution_details.dart';
import 'package:dontskb_client/features/agent/agent_home.dart';
import 'package:dontskb_client/features/agent/agent_input_files.dart';
import 'package:dontskb_client/features/agent/agent_input_uploads.dart';
import 'package:dontskb_client/features/agent/agent_location.dart';
import 'package:dontskb_client/features/agent/agent_proposal_review.dart';
import 'package:dontskb_client/features/agent/agent_protocol.dart';
import 'package:dontskb_client/features/agent/agent_screen.dart';
import 'package:dontskb_client/features/agent/agent_task_deliveries.dart';
import 'package:dontskb_client/features/agent/agent_ui_kit.dart';
import 'package:dontskb_client/ui/core/ui_core.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';

class _MemoryPreferences extends Fake implements SharedPreferencesAsync {
  final Map<String, String> values = <String, String>{};

  @override
  Future<String?> getString(String key) async => values[key];

  @override
  Future<void> setString(String key, String value) async {
    values[key] = value;
  }

  @override
  Future<void> remove(String key) async {
    values.remove(key);
  }
}

class _Wave3bTestApi extends ApiClient {
  _Wave3bTestApi({
    this.fatalStreamStatusCode,
    List<Map<String, dynamic>>? initialTasks,
    this.proposalDetail,
  }) : tasks = initialTasks ?? [],
       super(origin: Uri.parse('https://kb.example.com'));

  final int? fatalStreamStatusCode;
  final List<Map<String, dynamic>> tasks;
  final Map<String, dynamic>? proposalDetail;
  final StreamController<List<int>> events =
      StreamController<List<int>>.broadcast();
  Completer<Map<String, dynamic>>? postGate;
  int streamAttempts = 0;
  int snapshotRequests = 0;

  void emitEvent(AgentEvent event) {
    final frame =
        'event: ${event.kind}\n'
        'data: ${jsonEncode({'schemaVersion': 2, 'eventId': 'evt-${event.sequence}', 'conversationId': event.conversationId, 'taskId': event.taskId, 'sequence': event.sequence, 'kind': event.kind, 'payload': event.payload})}\n\n';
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
        {'id': 'conv-1', 'title': '测试会话', 'updatedAt': '2026-12-04T10:00:00Z'},
      ];
    }
    if (path == '/api/v1/agent/approval-settings') {
      return {'defaultMode': 'default'};
    }
    if (path == '/api/v1/agent/conversations/conv-1/snapshot') {
      snapshotRequests++;
      return {
        'conversation': {
          'id': 'conv-1',
          'title': '测试会话',
          'approvalMode': 'default',
        },
        'sequence': 1,
        'tasks': tasks,
        'messages': const [],
        'references': const [],
      };
    }
    if (path == '/api/v1/agent/conversations/conv-1/schedules') {
      return const [];
    }
    if (path == '/api/v1/documents') {
      return [
        {'id': 'doc-1', 'title': '架构说明'},
      ];
    }
    if (path == '/api/v1/captures') {
      return {'items': const [], 'nextCursor': null};
    }
    if (path == '/api/v1/agent/skills') {
      return [
        {
          'id': 'skill-1',
          'name': 'review-code',
          'description': '代码审查',
          'enabled': true,
        },
      ];
    }
    if (path.endsWith('/model-providers')) {
      return {'revision': 1, 'items': const []};
    }
    if (path == '/api/v1/agent/model-profiles') {
      return {
        'revision': 1,
        'defaultSource': 'personal',
        'defaultProfileId': null,
        'items': const [],
      };
    }
    if (path.endsWith('/model')) {
      return {
        'revision': 1,
        'selection': {'source': 'personal', 'profileId': null},
      };
    }
    if (path.endsWith('/workspace')) {
      return {
        'taskId': tasks.isNotEmpty ? tasks.first['id'] : 'task-1',
        'goalRevision': 1,
        'outputs': tasks.isNotEmpty
            ? (tasks.first['workspaceOutputs'] ?? const [])
            : const [],
        'inputAssets': const [],
        'files': const [],
        'commands': const [],
      };
    }
    if (path.startsWith('/api/v1/agent/proposals/') && proposalDetail != null) {
      return proposalDetail;
    }
    return const [];
  }

  @override
  Future<Object?> post(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    if (postGate case final gate?) {
      return gate.future;
    }
    return const <String, dynamic>{};
  }

  @override
  Stream<List<int>> stream(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) {
    streamAttempts++;
    if (fatalStreamStatusCode case final code?) {
      return Stream<List<int>>.error(
        ApiException(statusCode: code, message: 'HTTP $code'),
      );
    }
    return events.stream;
  }
}

Widget _wrapApp(Widget child) => buildWorkspaceShadApp(
  themeMode: ThemeMode.light,
  appBuilder: (_) => MaterialApp(
    theme: workspaceTheme(Brightness.light),
    home: Scaffold(body: child),
  ),
);

void main() {
  group('SSE protocol upgrades', () {
    test('lightweight activity event updates currentAction in-place and empty string clears to null without ResyncRequired', () {
      final initial = AgentSnapshot.fromJson({
        'conversation': {'id': 'conv-1', 'title': '会话'},
        'sequence': 1,
        'tasks': [
          {
            'id': 'task-1',
            'conversationId': 'conv-1',
            'goalRevision': 1,
            'status': 'running',
            'currentAction': null,
          },
        ],
        'messages': const [],
        'references': const [],
      });

      final setAction = AgentEvent.fromJson({
        'schemaVersion': 2,
        'eventId': 'e2',
        'conversationId': 'conv-1',
        'taskId': 'task-1',
        'sequence': 2,
        'kind': 'activity',
        'payload': {'currentAction': 'search_knowledge'},
      }, 'conv-1');

      final updated = initial.apply(setAction);
      expect(updated.sequence, 2);
      expect(updated.tasks.single['currentAction'], 'search_knowledge');

      final clearAction = AgentEvent.fromJson({
        'schemaVersion': 2,
        'eventId': 'e3',
        'conversationId': 'conv-1',
        'taskId': 'task-1',
        'sequence': 3,
        'kind': 'activity',
        'payload': {'currentAction': ''},
      }, 'conv-1');

      final cleared = updated.apply(clearAction);
      expect(cleared.sequence, 3);
      expect(cleared.tasks.single['currentAction'], isNull);
    });

    test(
      'SSE event carrying contextUsage updates snapshot.contextUsage in-place',
      () {
        final initial = AgentSnapshot.fromJson({
          'conversation': {'id': 'conv-1', 'title': '会话'},
          'sequence': 5,
          'tasks': const [],
          'messages': const [],
          'references': const [],
          'contextUsage': {'usedTokens': 120000, 'meterMaxTokens': 200000},
        });

        final compactionMsg = AgentEvent.fromJson({
          'schemaVersion': 2,
          'eventId': 'e6',
          'conversationId': 'conv-1',
          'taskId': null,
          'sequence': 6,
          'kind': 'message',
          'payload': {
            'message': {
              'id': 'cmp-msg-1',
              'conversationId': 'conv-1',
              'role': 'system',
              'kind': 'compaction_summary',
              'content': '已压缩摘要',
            },
            'contextUsage': {
              'usedTokens': 24000,
              'meterMaxTokens': 200000,
              'canCompact': false,
            },
          },
        }, 'conv-1');

        final next = initial.apply(compactionMsg);
        expect(next.sequence, 6);
        expect(next.contextUsage?['usedTokens'], 24000);
        expect(next.contextUsage?['canCompact'], isFalse);
      },
    );

    test('unknown future SSE event kind advances sequence cleanly without throwing ResyncRequired', () {
      final initial = AgentSnapshot.fromJson({
        'conversation': {'id': 'conv-1', 'title': '会话'},
        'sequence': 10,
        'tasks': const [],
        'messages': const [],
        'references': const [],
      });

      final futureEvent = AgentEvent.fromJson({
        'schemaVersion': 2,
        'eventId': 'e11',
        'conversationId': 'conv-1',
        'taskId': null,
        'sequence': 11,
        'kind': 'future_telemetry_ping',
        'payload': {'extra': true},
      }, 'conv-1');

      expect(futureEvent.isKnown, isFalse);
      final next = initial.apply(futureEvent);
      expect(next.sequence, 11);
      expect(next.conversation['sequence'], 11);
    });
  });

  group('Server-authoritative semantic fields & fallbacks', () {
    test('execution items prefer displayLabel, category, batchable, and workspacePath before fallbacks', () {
      final serverItem = <String, dynamic>{
        'id': 'item-1',
        'kind': 'tool',
        'name': 'custom_future_tool',
        'status': 'completed',
        'displayLabel': '服务端自定义标签',
        'category': 'search',
        'batchable': true,
        'workspacePath': 'work/report.md',
      };
      final secondServerItem = <String, dynamic>{...serverItem, 'id': 'item-2'};
      final nonBatchableOverride = <String, dynamic>{
        'id': 'item-3',
        'kind': 'tool',
        'name': 'read_file',
        'status': 'completed',
        'batchable': false,
      };

      expect(agentExecutionItemLabel(serverItem), '服务端自定义标签');
      expect(agentExecutionCategory(serverItem), 'search');
      expect(agentExecutionFilePath(serverItem), 'work/report.md');
      expect(agentExecutionToolLabel('manage_schedule'), '管理定时计划');

      // Authoritative 21 Harness v3 tools cover label + category + batchable sets cleanly.
      const expectedTools = <String, String>{
        'read_doc': 'read',
        'write_doc': 'write',
        'edit_doc': 'write',
        'render_diagram': 'read',
        'read_file': 'read',
        'write_file': 'write',
        'edit_file': 'write',
        'execute': 'terminal',
        'publish_output': 'write',
        'search': 'search',
        'read_ref': 'read',
        'create_capture': 'write',
        'web_search': 'search',
        'web_fetch': 'read',
        'ask_user': 'other',
        'delegate_tasks': 'delegation',
        'manage_schedule': 'schedule',
        'load_skill': 'other',
        'memory': 'memory',
        'mcp_discover': 'mcp',
        'mcp_call': 'mcp',
      };
      for (final entry in expectedTools.entries) {
        expect(
          agentExecutionToolLabel(entry.key),
          isNot(entry.key),
          reason: 'Missing Chinese label for ${entry.key}',
        );
        expect(
          agentExecutionCategory({'kind': 'tool', 'name': entry.key}),
          entry.value,
          reason: 'Unexpected category for ${entry.key}',
        );
      }
      expect(agentBatchableReadTools, {
        'read_doc',
        'read_file',
        'search',
        'read_ref',
        'web_search',
        'web_fetch',
        'mcp_discover',
      });
      for (final legacy in const [
        'prepare_document_create',
        'tavily_search',
        'read_execution_result',
        'load_skill_through_path',
        'get_document_capabilities',
      ]) {
        expect(agentExecutionToolLabel(legacy), legacy);
        expect(agentExecutionCategory({'kind': 'tool', 'name': legacy}), 'other');
        expect(agentBatchableReadTools.contains(legacy), isFalse);
      }
      expect(
        agentExecutionFilePath({'name': 'publish_output', 'preview': 'outputs/chart.png'}),
        'outputs/chart.png',
      );
      expect(
        agentExecutionFilePath({'name': 'publish_workspace_output', 'preview': 'outputs/chart.png'}),
        isNull,
      );

      final grouped = groupAgentExecutionItems([
        serverItem,
        secondServerItem,
        nonBatchableOverride,
        {...nonBatchableOverride, 'id': 'item-4'},
      ]);
      expect(grouped, hasLength(3));
      expect(grouped[0], isA<AgentExecutionBatchEntry>());
      expect((grouped[0] as AgentExecutionBatchEntry).items, hasLength(2));
      expect(grouped[1], isA<AgentExecutionSingleEntry>());
      expect(grouped[2], isA<AgentExecutionSingleEntry>());
    });

    test('task blocker prefers server blockerMessage and covers all synced blocker codes in fallback', () {
      final serverTask = <String, dynamic>{
        'status': 'blocked',
        'blocker': 'custom_future_blocker',
        'blockerMessage': '服务端权威阻塞提示。',
      };
      expect(agentTaskBlockerMessage(serverTask), '服务端权威阻塞提示。');
      expect(AgentTaskDeliveries.fromTask(serverTask).gapMessage, '服务端权威阻塞提示。');

      // Verify synced missing blocker codes in fallback map.
      for (final code in const [
        'agent_sandbox_unavailable',
        'sandbox_owner_busy',
        'sandbox_command_unknown',
        'sandbox_creation_unknown',
        'sandbox_start_unconfirmed',
        'sandbox_deadline',
        'sandbox_not_running',
        'sandbox_cleanup_pending',
        'workspace_checkpoint_expired',
        'workspace_checkpoint_unavailable',
        'workspace_checkpoint_failed',
        'workspace_restore_failed',
        'budget_exhausted_before_dispatch',
        'agent_budget_exhausted',
        'payload_too_large',
        'tavily_not_configured',
        'agent_model_unavailable',
        'diagram_preview_unavailable',
        'diagram_visual_review_failed',
      ]) {
        expect(
          agentKnownBlockerLabel(code),
          isNotNull,
          reason: 'Missing fallback blocker code: $code',
        );
      }
      for (final removed in const [
        'tavily_research_pending',
        'tavily_research_unknown',
        'tavily_research_failed',
        'document_candidate_pending',
      ]) {
        expect(
          agentKnownBlockerLabel(removed),
          isNull,
          reason: 'Removed legacy blocker code should not remain mapped: $removed',
        );
      }
    });

    testWidgets(
      'AgentExecutionDetailView prefers server exitCode and renders semantic view first with raw accordion folded',
      (tester) async {
        await tester.pumpWidget(
          _wrapApp(
            SingleChildScrollView(
              child: AgentExecutionDetailView(
                tool: 'execute',
                failed: true,
                exitCode: 127,
                detail: const {
                  'input': '{"command":"missing_cmd"}',
                  'output': '{"stdout":"out","stderr":"not found"}',
                },
                workspacePath: null,
                onOpenFile: (_) {},
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();

        expect(find.text('missing_cmd'), findsOneWidget);
        expect(find.text('退出码 127'), findsOneWidget);
        expect(find.text('原始参数与返回'), findsOneWidget);
        expect(find.text('参数'), findsNothing);

        await tester.tap(find.text('原始参数与返回'));
        await tester.pumpAndSettle();
        expect(find.text('参数'), findsOneWidget);
      },
    );

    testWidgets(
      'AgentProposalReview prefers structured detail.mcpAction over legacy markdown fields',
      (tester) async {
        final api = _Wave3bTestApi(
          proposalDetail: {
            'proposal': {
              'id': 'prop-mcp-1',
              'kind': 'mcp_action',
              'status': 'pending',
              'summary': '创建 GitHub Issue',
              'digest': 'd1',
            },
            'beforeTitle': '旧标题不应优先显示',
            'beforeMarkdown': '旧风险文案',
            'afterMarkdown': '旧参数文本',
            'mcpAction': {
              'connectionName': 'GitHub 连接',
              'tool': 'create_issue',
              'risk': 'write',
              'arguments': {'repo': 'dontskb', 'title': 'Wave 3B'},
            },
          },
        );
        final controller = AgentController(api);
        addTearDown(controller.dispose);
        addTearDown(api.events.close);

        await tester.pumpWidget(
          _wrapApp(
            AgentProposalReview(
              controller: controller,
              isScopeCurrent: () => true,
              onClose: () {},
              proposal: const {
                'id': 'prop-mcp-1',
                'kind': 'mcp_action',
                'status': 'pending',
                'summary': '创建 GitHub Issue',
                'digest': 'd1',
              },
              embedded: true,
            ),
          ),
        );
        await tester.pumpAndSettle();

        expect(find.text('执行操作 · GitHub 连接 · create_issue'), findsOneWidget);
        expect(find.text('写入操作'), findsOneWidget);
        expect(find.textContaining('"repo": "dontskb"'), findsOneWidget);
        expect(find.text('旧标题不应优先显示'), findsNothing);
      },
    );
  });

  group('Queued local file attachment fix', () {
    test('attaching local files succeeds while a task is running and canQueueSubmission is true', () async {
      final postGate = Completer<Map<String, dynamic>>();
      final api = _Wave3bTestApi(
        initialTasks: [
          {
            'id': 'running-task',
            'conversationId': 'conv-1',
            'goal': '正在运行的任务',
            'goalRevision': 1,
            'status': 'running',
          },
        ],
      )..postGate = postGate;
      final controller = AgentController(api);
      addTearDown(() {
        if (!postGate.isCompleted) {
          postGate.complete(const <String, dynamic>{});
        }
      });
      addTearDown(controller.dispose);
      addTearDown(api.events.close);

      await controller.select('conv-1');
      // Start an in-flight submission so busy & hasUnresolvedSubmission & canQueueSubmission are all true.
      unawaited(controller.submit('正在提交的排队消息'));
      await Future<void>.delayed(const Duration(milliseconds: 10));
      expect(controller.busy, isTrue);
      expect(controller.hasUnresolvedSubmission, isTrue);
      expect(controller.canQueueSubmission, isTrue);

      final uploadedNames = <String>[];
      final uploads = AgentInputUploads(
        upload:
            ({
              required filename,
              required mimeType,
              required bytes,
              required operationId,
            }) async {
              uploadedNames.add(filename);
              return {'id': 'asset-1', 'filename': filename};
            },
      );
      addTearDown(uploads.dispose);

      final notices = <String>[];
      final inputFiles = AgentInputFiles(
        controller: controller,
        uploads: uploads,
        account: () => 'user-1',
        canAttach: () => true,
        onNotice: notices.add,
      );
      addTearDown(inputFiles.dispose);

      final dropped = DropItemFile.fromData(
        Uint8List.fromList(utf8.encode('hello queued attachment')),
        path: 'queued.txt',
        name: 'queued.txt',
      );
      await inputFiles.receive([dropped]);

      expect(notices, isEmpty);
      expect(uploads.entries, hasLength(1));
      expect(uploads.entries.single.filename, 'queued.txt');
      expect(uploadedNames, ['queued.txt']);
    });
  });

  group('AgentConversationDraft persistence', () {
    test('persists drafts scoped by origin+owner+conversation and restores across restart', () async {
      final prefs = _MemoryPreferences();
      final draft1 = AgentConversationDraft(
        accountScoped: true,
        owner: 'user-a',
        preferences: prefs,
        origin: 'https://kb.example.com',
        persistDebounce: const Duration(milliseconds: 20),
      );
      draft1.restore('conv-42', 'user-a');
      draft1.input.text = '重启后仍然保留的草稿';
      draft1.documents['doc-1'] = '架构笔记';
      draft1.schedulePersist();
      await Future<void>.delayed(const Duration(milliseconds: 50));
      await draft1.flushPersist();
      draft1.dispose();

      final key = AgentConversationDraft.storageKey(
        origin: 'https://kb.example.com',
        owner: 'user-a',
        conversation: 'conv-42',
        accountScoped: true,
      );
      expect(prefs.values[key], isNotNull);

      var restoredCallbackCount = 0;
      final draft2 = AgentConversationDraft(
        accountScoped: true,
        owner: 'user-a',
        preferences: prefs,
        origin: 'https://kb.example.com',
        onRestored: () => restoredCallbackCount++,
      );
      draft2.restore('conv-42', 'user-a');
      await Future<void>.delayed(const Duration(milliseconds: 10));

      expect(restoredCallbackCount, 1);
      expect(draft2.input.text, '重启后仍然保留的草稿');
      expect(draft2.documents, {'doc-1': '架构笔记'});

      // Different account must NOT read user-a's persisted draft.
      final otherUserDraft = AgentConversationDraft(
        accountScoped: true,
        owner: 'user-b',
        preferences: prefs,
        origin: 'https://kb.example.com',
      );
      otherUserDraft.restore('conv-42', 'user-b');
      await Future<void>.delayed(const Duration(milliseconds: 10));
      expect(otherUserDraft.input.text, isEmpty);

      // Consuming clears persisted storage for that conversation.
      final sent = draft2.snapshot('conv-42', 'user-a');
      draft2.consume(sent);
      await Future<void>.delayed(const Duration(milliseconds: 10));
      expect(prefs.values.containsKey(key), isFalse);

      draft2.dispose();
      otherUserDraft.dispose();
    });
  });

  group('PopScope Android back priority & UI parity', () {
    testWidgets(
      'PopScope closes quick menu -> workspace overlay -> mobile drawer -> allows route pop',
      (tester) async {
        KbMotion.disableContinuousAnimations = true;
        addTearDown(() => KbMotion.disableContinuousAnimations = false);
        tester.view.devicePixelRatio = 1;
        tester.view.physicalSize = const Size(390, 844);
        addTearDown(tester.view.resetDevicePixelRatio);
        addTearDown(tester.view.resetPhysicalSize);

        final api = _Wave3bTestApi(
          initialTasks: [
            {
              'id': 'task-1',
              'conversationId': 'conv-1',
              'goal': '生成产物',
              'goalRevision': 1,
              'status': 'completed',
              'answer': '已完成。',
              'createdAt': '2026-12-04T10:00:00Z',
              'workspaceOutputs': [
                {
                  'id': 'out-1',
                  'role': 'output',
                  'fileName': 'summary.md',
                  'relativePath': 'outputs/summary.md',
                  'version': 1,
                  'contentType': 'text/markdown',
                },
              ],
            },
          ],
        );

        var drawerOpen = true;
        late StateSetter setHostState;
        final navigatorKey = GlobalKey<NavigatorState>();

        await tester.pumpWidget(
          buildWorkspaceShadApp(
            themeMode: ThemeMode.light,
            appBuilder: (_) => MaterialApp(
              navigatorKey: navigatorKey,
              theme: workspaceTheme(Brightness.light),
              home: Scaffold(
                body: Center(
                  child: ElevatedButton(
                    onPressed: () {
                      navigatorKey.currentState!.push<void>(
                        MaterialPageRoute<void>(
                          builder: (_) => StatefulBuilder(
                            builder: (context, setState) {
                              setHostState = setState;
                              return Scaffold(
                                body: WorkspaceMobileDrawerScope(
                                  isCompact: true,
                                  hasDrawer: true,
                                  isDrawerOpen: drawerOpen,
                                  openDrawer: () =>
                                      setState(() => drawerOpen = true),
                                  closeDrawer: () =>
                                      setState(() => drawerOpen = false),
                                  child: AgentScreen(
                                    api: api,
                                    location: agentLocation(
                                      AgentView.conversation,
                                      conversation: 'conv-1',
                                    ),
                                  ),
                                ),
                              );
                            },
                          ),
                        ),
                      );
                    },
                    child: const Text('打开 Agent'),
                  ),
                ),
              ),
            ),
          ),
        );

        await tester.tap(find.text('打开 Agent'));
        await tester.pumpAndSettle();
        expect(find.byType(AgentScreen), findsOneWidget);

        // Priority 1: Open quick menu while drawer is open -> Back closes quick menu first.
        final composer = find.byWidgetPredicate(
          (w) =>
              w is TextField &&
              (w.decoration?.hintText?.startsWith('向 Agent 提问') ?? false),
        );
        await tester.enterText(composer, '/');
        await tester.pumpAndSettle();
        expect(find.text('review-code'), findsOneWidget);
        expect(drawerOpen, isTrue);

        await tester.binding.handlePopRoute();
        await tester.pumpAndSettle();
        expect(find.text('review-code'), findsNothing);
        expect(drawerOpen, isTrue);
        expect(find.byType(AgentScreen), findsOneWidget);

        // Priority 2: Open workspace overlay while drawer is open -> Back closes workspace overlay first.
        await tester.tap(find.byKey(const ValueKey('agent-overview-trigger')));
        await tester.pumpAndSettle();
        await tester.tap(
          find.byKey(const ValueKey('agent-overview-row-outputs')),
        );
        await tester.pumpAndSettle();
        expect(
          find.byKey(const ValueKey('agent-workspace-pane')),
          findsOneWidget,
        );
        await tester.binding.handlePopRoute();
        await tester.pumpAndSettle();
        expect(
          find.byKey(const ValueKey('agent-workspace-pane')),
          findsNothing,
        );
        expect(drawerOpen, isTrue);
        expect(find.byType(AgentScreen), findsOneWidget);

        // Priority 3: Back closes mobile drawer while route stays mounted.
        await tester.binding.handlePopRoute();
        await tester.pumpAndSettle();
        expect(drawerOpen, isFalse);
        expect(find.byType(AgentScreen), findsOneWidget);

        // Priority 4: No overlays open -> Back pops the route normally!
        setHostState(() {});
        await tester.pumpAndSettle();
        await tester.binding.handlePopRoute();
        await tester.pumpAndSettle();
        expect(find.byType(AgentScreen), findsNothing);
        expect(find.text('打开 Agent'), findsOneWidget);
        await tester.pumpWidget(const SizedBox.shrink());
        await api.events.close();
        await tester.pump(const Duration(seconds: 31));
      },
    );

    testWidgets(
      'Workspace theme preserves distinct fgFaint token and renders Markdown tables with copy button',
      (tester) async {
        KbTokens? captured;
        await tester.pumpWidget(
          _wrapApp(
            Builder(
              builder: (context) {
                captured = context.kb;
                return const SingleChildScrollView(
                  child: AgentMarkdownView(
                    data: '| 列甲 | 列乙 |\n| --- | ---: |\n| 数值 | 42 |',
                  ),
                );
              },
            ),
          ),
        );
        await tester.pumpAndSettle();

        expect(captured, isNotNull);
        expect(captured!.fgFaint, isNot(equals(captured!.fgMuted)));
        expect(
          find.byKey(const ValueKey('agent-markdown-table-copy')),
          findsOneWidget,
        );
        expect(find.text('列甲'), findsOneWidget);
        expect(find.text('42'), findsOneWidget);
      },
    );

    testWidgets('AgentHome mobile header exposes Agent 设置 action', (
      tester,
    ) async {
      tester.view.devicePixelRatio = 1;
      tester.view.physicalSize = const Size(390, 844);
      addTearDown(tester.view.resetDevicePixelRatio);
      addTearDown(tester.view.resetPhysicalSize);

      var settingsTapped = false;
      await tester.pumpWidget(
        _wrapApp(
          AgentHome(
            conversations: const [],
            onSchedules: () {},
            onSettings: () => settingsTapped = true,
            onHistory: () {},
            onConversation: (_) {},
          ),
        ),
      );
      await tester.pumpAndSettle();

      await tester.tap(find.byTooltip('Agent 设置'));
      await tester.pump();
      expect(settingsTapped, isTrue);
    });

    test('AgentConversationObserver stops retrying on fatal 401/403/404 and does not bump workspaceVersion on streaming deltas', () async {
      final fatalApi = _Wave3bTestApi(fatalStreamStatusCode: 403);
      final fatalController = AgentController(fatalApi);
      addTearDown(fatalController.dispose);
      addTearDown(fatalApi.events.close);

      await fatalController.select('conv-1');
      await Future<void>.delayed(const Duration(milliseconds: 30));
      expect(fatalApi.streamAttempts, 1);
      expect(fatalController.error, contains('无权访问'));

      final streamApi = _Wave3bTestApi(
        initialTasks: [
          {
            'id': 'task-1',
            'conversationId': 'conv-1',
            'goal': '流式测试',
            'goalRevision': 1,
            'status': 'running',
          },
        ],
      );
      final streamController = AgentController(streamApi);
      addTearDown(streamController.dispose);
      addTearDown(streamApi.events.close);

      await streamController.select('conv-1');
      await Future<void>.delayed(const Duration(milliseconds: 20));
      final versionAfterSelect = streamController.workspaceVersion;
      final listenable = streamController.taskStreamListenable('task-1');
      var streamNotifications = 0;
      listenable.addListener(() => streamNotifications++);

      streamApi.emitEvent(
        AgentEvent('conv-1', 'task-1', 2, 'message_delta', {
          'messageId': 'm1',
          'text': '你',
        }),
      );
      streamApi.emitEvent(
        AgentEvent('conv-1', 'task-1', 3, 'message_delta', {
          'messageId': 'm1',
          'text': '好',
        }),
      );
      streamApi.emitEvent(
        AgentEvent('conv-1', 'task-1', 4, 'message_delta', {
          'messageId': 'm1',
          'text': '世界',
        }),
      );
      await Future<void>.delayed(const Duration(milliseconds: 60));

      expect(streamController.workspaceVersion, versionAfterSelect);
      expect(listenable.value.currentText, '你好世界');
      expect(streamNotifications, greaterThan(0));
    });
  });
}
