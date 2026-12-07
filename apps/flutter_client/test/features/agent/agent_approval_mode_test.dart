import 'dart:async';
import 'dart:convert';

import 'package:dio/dio.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import 'package:dontskb_client/data/api_client.dart';
import 'package:dontskb_client/features/agent/agent_approval_mode_picker.dart';
import 'package:dontskb_client/features/agent/agent_checkpoint.dart';
import 'package:dontskb_client/features/agent/agent_controller.dart';
import 'package:dontskb_client/features/agent/agent_protocol.dart';
import 'package:dontskb_client/features/agent/agent_run_turn.dart';
import 'package:dontskb_client/features/agent/agent_settings.dart';
import 'package:dontskb_client/features/agent/agent_task_proposal_summary.dart';

class _ApprovalTestApi extends ApiClient {
  _ApprovalTestApi() : super(origin: Uri.parse('http://localhost'));

  String accountDefaultMode = 'default';
  int settingsRevision = 1;
  String conversationApprovalMode = 'default';
  int sequence = 1;
  bool conflictOnSettingsPut = false;
  bool conflictOnMessagePost = false;
  bool conflictOnRestore = false;
  final List<Map<String, dynamic>> putRequests = [];
  final List<Map<String, dynamic>> postRequests = [];
  final StreamController<List<int>> events =
      StreamController<List<int>>.broadcast();
  List<Map<String, dynamic>> initialTasks = [];

  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    if (path == '/api/v1/agent/approval-settings') {
      return {
        'defaultMode': accountDefaultMode,
        'revision': settingsRevision,
        'updatedAt': '2026-12-04T02:00:00Z',
      };
    }
    if (path == '/api/v1/agent/conversations') {
      return [
        {
          'id': 'c1',
          'title': '测试对话',
          'approvalMode': conversationApprovalMode,
          'sequence': sequence,
          'attention': const [],
        },
      ];
    }
    if (path == '/api/v1/agent/conversations/c1/snapshot') {
      return {
        'conversation': {
          'id': 'c1',
          'title': '测试对话',
          'approvalMode': conversationApprovalMode,
          'sequence': sequence,
        },
        'messages': const [],
        'tasks': initialTasks,
        'references': const [],
        'sequence': sequence,
      };
    }
    if (path == '/api/v1/agent/conversations/c1/schedules') {
      return <Object>[];
    }
    if (path == '/api/v1/agent/conversations/c1/model') {
      return {
        'revision': 1,
        'selection': {'source': 'personal', 'profileId': 'p1'},
      };
    }
    if (path == '/api/v1/agent/model-providers') {
      return {
        'revision': 1,
        'items': [
          {'id': 'prov', 'name': 'Provider'},
        ],
      };
    }
    if (path == '/api/v1/agent/model-profiles') {
      return {
        'revision': 1,
        'defaultProfileId': 'p1',
        'items': [
          {
            'id': 'p1',
            'name': 'Model',
            'providerId': 'prov',
            'enabled': true,
            'archived': false,
            'revision': 1,
            'configurationVersionId': '1',
          },
        ],
      };
    }
    if (path.startsWith('/api/v1/agent/proposals/')) {
      final id = path.split('/').last;
      return {
        'proposal': {'id': id, 'status': 'applied', 'digest': 'd-$id'},
        'beforeTitle': '审批前的文章',
        'afterTitle': '自动编辑后的文章',
        'beforeMarkdown': '旧内容',
        'afterMarkdown': '新内容',
      };
    }
    if (path.endsWith('/execution-items')) {
      return {'items': const []};
    }
    return <String, dynamic>{};
  }

  @override
  Future<Object?> put(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    final body = Map<String, dynamic>.from(data as Map);
    putRequests.add({'path': path, ...body});
    if (path == '/api/v1/agent/approval-settings') {
      if (conflictOnSettingsPut) {
        conflictOnSettingsPut = false;
        accountDefaultMode = 'bypass';
        settingsRevision++;
        throw const ApiException(
          message: 'conflict',
          statusCode: 409,
          code: 'revision_conflict',
        );
      }
      accountDefaultMode = '${body['defaultMode']}';
      settingsRevision++;
      return {
        'defaultMode': accountDefaultMode,
        'revision': settingsRevision,
        'updatedAt': '2026-12-04T02:01:00Z',
      };
    }
    if (path == '/api/v1/agent/conversations/c1/approval-mode') {
      conversationApprovalMode = '${body['approvalMode']}';
      sequence++;
      return {
        'id': 'c1',
        'title': '测试对话',
        'approvalMode': conversationApprovalMode,
        'sequence': sequence,
      };
    }
    return <String, dynamic>{};
  }

  @override
  Future<Object?> post(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    final body = Map<String, dynamic>.from(data as Map);
    postRequests.add({'path': path, ...body});
    if (path == '/api/v1/agent/conversations') {
      final mode = '${body['initialApprovalMode'] ?? accountDefaultMode}';
      conversationApprovalMode = mode;
      return {
        'id': 'c1',
        'title': '新对话',
        'approvalMode': mode,
        'sequence': sequence,
      };
    }
    if (path == '/api/v1/agent/conversations/c1/messages') {
      if (conflictOnMessagePost) {
        conflictOnMessagePost = false;
        conversationApprovalMode = conversationApprovalMode == 'bypass'
            ? 'default'
            : 'bypass';
        throw const ApiException(
          message: 'approval mode mismatch',
          statusCode: 409,
          code: 'operation_conflict',
        );
      }
      return {
        'resolution': 'task_created',
        'userMessage': {
          'id': 'u1',
          'conversationId': 'c1',
          'role': 'user',
          'kind': 'user_input',
          'content': body['content'],
          'operationId': body['operationId'],
          'linkedTaskId': 't1',
        },
        'assistantMessage': null,
        'task': {
          'id': 't1',
          'conversationId': 'c1',
          'goal': body['content'],
          'goalRevision': 1,
          'status': 'queued',
        },
      };
    }
    if (path.contains('/versions/') && path.endsWith('/restore')) {
      if (conflictOnRestore) {
        throw const ApiException(
          message: 'document changed',
          statusCode: 409,
          code: 'revision_conflict',
        );
      }
      return {'id': 'doc-1', 'revision': 5};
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
  test(
    'AgentEvent & AgentSnapshot handle approval_mode_changed with null taskId',
    () {
      final snap = AgentSnapshot(
        {'id': 'c1', 'title': 't', 'approvalMode': 'default', 'sequence': 1},
        const [],
        1,
      );
      final event = AgentEvent.fromJson({
        'schemaVersion': 2,
        'eventId': 'ev-1',
        'conversationId': 'c1',
        'taskId': null,
        'sequence': 2,
        'kind': 'approval_mode_changed',
        'payload': {'approvalMode': 'bypass'},
      }, 'c1');

      final next = snap.apply(event);
      expect(next.conversation['approvalMode'], 'bypass');
      expect(next.conversation['sequence'], 2);
      expect(next.sequence, 2);

      expect(
        () => snap.apply(
          AgentEvent.fromJson({
            'schemaVersion': 2,
            'eventId': 'ev-2',
            'conversationId': 'c1',
            'taskId': null,
            'sequence': 2,
            'kind': 'approval_mode_changed',
            'payload': {'approvalMode': 'invalid'},
          }, 'c1'),
        ),
        throwsA(isA<ResyncRequired>()),
      );
    },
  );

  test('AgentController handles approval settings, submit conflict recovery, and deduplicated auto-apply callbacks', () async {
    final api = _ApprovalTestApi()
      ..accountDefaultMode = 'bypass'
      ..conversationApprovalMode = 'bypass'
      ..initialTasks = [
        {
          'id': 't-old',
          'conversationId': 'c1',
          'goal': 'old',
          'goalRevision': 1,
          'status': 'completed',
          'proposals': [
            {
              'id': 'prop-old',
              'kind': 'document_edit',
              'status': 'applied',
              'autoApproved': true,
              'receipt': {
                'action': 'document_edit',
                'targetId': 'doc-1',
                'revision': 2,
                'operationId': 'op-old',
              },
            },
          ],
        },
      ];

    var autoAppliedCount = 0;
    final vm = AgentController(
      api,
      onAutoAppliedBusiness: () => autoAppliedCount++,
    );
    addTearDown(vm.dispose);

    await vm.loadApprovalSettings();
    expect(vm.approvalMode, 'bypass');

    // Existing applied proposal seeded on select does not trigger callback.
    await vm.select('c1');
    expect(autoAppliedCount, 0);

    // Submit carries expectedApprovalMode; on 409 mismatch snapshot refreshes and rejects cleanly.
    api.conflictOnMessagePost = true;
    final rejected = await vm.submit('整理文章');
    expect(rejected, isFalse);
    expect(api.postRequests.last['expectedApprovalMode'], 'bypass');
    expect(vm.approvalMode, 'default');
    expect(vm.hasPendingTaskSubmission, isFalse);
    expect(vm.error, isNull);
    final rejectedMessage = vm.snapshot!.messages.last;
    expect(rejectedMessage['_localStatus'], 'rejected');
    expect(rejectedMessage['_localErrorReason'], contains('会话审批模式已变化'));

    // Switching conversation approval mode updates controller snapshot.
    expect(await vm.setApprovalMode('bypass'), isTrue);
    expect(vm.approvalMode, 'bypass');
    expect(api.putRequests.last['approvalMode'], 'bypass');

    // SSE delivering a newly applied autoApproved proposal triggers callback once, then deduplicates.
    String frame(int seq, String kind, Map<String, dynamic> payload) =>
        'event: $kind\ndata: ${jsonEncode({'schemaVersion': 2, 'eventId': 'e-$seq', 'conversationId': 'c1', 'taskId': 't-new', 'sequence': seq, 'kind': kind, 'payload': payload})}\n\n';

    api.events.add(
      utf8.encode(
        frame(2, 'approval', {
          'task': {
            'id': 't-new',
            'conversationId': 'c1',
            'goal': 'new',
            'goalRevision': 1,
            'status': 'running',
            'proposals': [
              {
                'id': 'prop-new-1',
                'kind': 'document_edit',
                'status': 'applied',
                'autoApproved': true,
                'receipt': {
                  'action': 'document_edit',
                  'targetId': 'doc-1',
                  'revision': 3,
                  'operationId': 'op-new-1',
                },
              },
            ],
          },
        }),
      ),
    );
    await Future<void>.delayed(const Duration(milliseconds: 50));
    expect(autoAppliedCount, 1);

    api.events.add(
      utf8.encode(
        frame(3, 'task', {
          'task': {
            'id': 't-new',
            'conversationId': 'c1',
            'goal': 'new',
            'goalRevision': 1,
            'status': 'completed',
            'proposals': [
              {
                'id': 'prop-new-1',
                'kind': 'document_edit',
                'status': 'applied',
                'autoApproved': true,
                'receipt': {
                  'action': 'document_edit',
                  'targetId': 'doc-1',
                  'revision': 3,
                  'operationId': 'op-new-1',
                },
              },
            ],
          },
        }),
      ),
    );
    await Future<void>.delayed(const Duration(milliseconds: 50));
    expect(autoAppliedCount, 1);
  });

  testWidgets('AgentApprovalModePicker switches draft and active mode', (
    tester,
  ) async {
    final api = _ApprovalTestApi();
    final vm = AgentController(api);
    await vm.select('c1');

    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: Center(
            child: ListenableBuilder(
              listenable: vm,
              builder: (_, _) => AgentApprovalModePicker(controller: vm),
            ),
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('默认审批'), findsOneWidget);
    await tester.tap(find.byKey(const ValueKey('agent-approval-mode-picker')));
    await tester.pumpAndSettle();

    await tester.tap(find.text('Bypass 免审批'));
    await tester.pumpAndSettle();

    expect(api.putRequests.last['approvalMode'], 'bypass');
    expect(find.text('Bypass 免审批'), findsOneWidget);
    vm.dispose();
    await api.events.close();
    await tester.pumpWidget(const SizedBox.shrink());
    await tester.pump();
  });

  testWidgets('AgentApprovalSettings saves mode and handles 409 conflict', (
    tester,
  ) async {
    final api = _ApprovalTestApi()..conflictOnSettingsPut = true;
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: AgentSettings(
            api: api,
            tabs: const [AgentSettingsTab.approval],
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('新对话默认模式'), findsOneWidget);

    await tester.tap(find.byKey(const ValueKey('approval-settings-bypass')));
    await tester.pumpAndSettle();

    expect(api.putRequests, hasLength(1));
    expect(api.putRequests.first['baseRevision'], 1);
    expect(api.putRequests.first['defaultMode'], 'bypass');
    expect(find.textContaining('已被其他终端更新'), findsOneWidget);

    // After 409 refresh (server is now 'bypass'), switching back to 'default' succeeds.
    await tester.tap(find.byKey(const ValueKey('approval-settings-default')));
    await tester.pumpAndSettle();
    expect(api.putRequests.last['baseRevision'], 2);
    expect(api.putRequests.last['defaultMode'], 'default');
    expect(find.textContaining('将默认使用「默认审批」'), findsOneWidget);
  });

  testWidgets(
    'AgentCheckpoint renders inside AgentRunView, inspects, restores, and shows 409 error; other autoApproved show Bypass pill',
    (tester) async {
      final api = _ApprovalTestApi();
      final vm = AgentController(api);
      await vm.select('c1');

      var inspectedId = '';
      var restoredCallbacks = 0;

      final editProposal = {
        'id': 'prop-edit',
        'kind': 'document_edit',
        'targetId': 'doc-1',
        'baseRevision': 2,
        'summary': '更新文章结构',
        'digest': 'd-prop-edit',
        'status': 'applied',
        'autoApproved': true,
        'updatedAt': '2026-12-04T02:15:00Z',
        'receipt': {
          'action': 'document_edit',
          'targetId': 'doc-1',
          'revision': 3,
          'operationId': 'op-edit',
        },
      };

      final createProposal = {
        'id': 'prop-create',
        'kind': 'document_create',
        'targetId': 'op-create',
        'baseRevision': 0,
        'summary': '新建研究笔记',
        'digest': 'd-prop-create',
        'status': 'applied',
        'autoApproved': true,
        'receipt': {
          'action': 'document_create',
          'targetId': 'doc-2',
          'revision': 1,
          'operationId': 'op-create',
        },
      };

      final task = {
        'id': 't-run',
        'conversationId': 'c1',
        'goal': '整理并创建笔记',
        'goalRevision': 1,
        'status': 'completed',
        'toolCalls': 1,
        'proposals': [editProposal, createProposal],
        'deliveries': const [],
        'usedSources': const [],
      };

      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: SingleChildScrollView(
              child: AgentRunView(
                api: api,
                controller: vm,
                task: task,
                canEditQueuedGoal: false,
                canChooseSendMode: true,
                standaloneMode: true,
                workflowProgress: null,
                workflowRecovery: const [],
                completedAnswerActions: null,
                onOpenWorkspace: () {},
                onOpenWorkspaceFile: (_) {},
                onOpenWorkspaceOutput: (_) {},
                onLoadHistory: () {},
                onEditQueuedGoal: () {},
                onCancelTask: () {},
                onResumeTask: () {},
                onShowProposal: (p) => inspectedId = '${p['id']}',
                onShowMaterial: (_) {},
                onBusinessApplied: () => restoredCallbacks++,
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.textContaining('已自动编辑《自动编辑后的文章》'), findsOneWidget);
      expect(find.text('Bypass'), findsOneWidget);

      await tester.tap(find.byKey(const ValueKey('agent-checkpoint-inspect')));
      await tester.pump();
      expect(inspectedId, 'prop-edit');

      await tester.tap(find.byKey(const ValueKey('agent-checkpoint-restore')));
      await tester.pumpAndSettle();

      expect(
        api.postRequests.last['path'],
        '/api/v1/documents/doc-1/versions/2/restore',
      );
      expect(api.postRequests.last['baseRevision'], 3);
      expect(restoredCallbacks, 1);
      expect(find.text('已恢复改前'), findsOneWidget);

      // Verify 409 conflict path via AgentTaskProposalSummary + AgentRunView with conflict.
      api.conflictOnRestore = true;
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: SingleChildScrollView(
              child: Column(
                children: [
                  AgentRunView(
                    api: api,
                    controller: vm,
                    task: {
                      ...task,
                      'id': 't-run-2',
                      'proposals': [
                        {...editProposal, 'id': 'prop-edit-2'},
                      ],
                    },
                    canEditQueuedGoal: false,
                    canChooseSendMode: true,
                    standaloneMode: true,
                    workflowProgress: null,
                    workflowRecovery: const [],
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
                  ),
                  AgentTaskProposalSummary(
                    proposal: const {
                      'id': 'prop-cap',
                      'kind': 'capture_note',
                      'status': 'applied',
                      'autoApproved': true,
                      'summary': '已保存到收集箱',
                    },
                    onTap: () {},
                    loadDetail: vm.proposal,
                  ),
                ],
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('Bypass'), findsOneWidget);
      await tester.tap(find.byKey(const ValueKey('agent-checkpoint-restore')));
      await tester.pumpAndSettle();
      expect(find.textContaining('文档已有更新修改'), findsOneWidget);
      vm.dispose();
      await api.events.close();
      await tester.pumpWidget(const SizedBox.shrink());
      await tester.pump();
    },
  );

  testWidgets(
    'AgentCheckpoint renders single-line capsule pill on desktop widths (720px and 900px) with truncated long Chinese title',
    (tester) async {
      const longTitle = '读懂 Pi AI: 一套接口怎么同时驾驭十几个不同大模型厂商的流式协议与工具调用架构解析';
      final proposal = <String, dynamic>{
        'id': 'prop-layout-desktop',
        'kind': 'document_edit',
        'targetId': 'doc-long',
        'baseRevision': 2,
        'summary': '更新文章',
        'digest': 'd-layout',
        'status': 'applied',
        'autoApproved': true,
        'updatedAt': '2026-12-04T08:21:00Z',
        'receipt': {
          'action': 'document_edit',
          'targetId': 'doc-long',
          'revision': 3,
          'operationId': 'op-layout',
        },
      };
      final local = DateTime.parse('2026-12-04T08:21:00Z').toLocal();
      final expectedTime =
          '${local.hour.toString().padLeft(2, '0')}:${local.minute.toString().padLeft(2, '0')}';

      for (final viewportWidth in const <double>[720, 900]) {
        tester.view.physicalSize = Size(viewportWidth, 800);
        tester.view.devicePixelRatio = 1.0;

        await tester.pumpWidget(
          MaterialApp(
            home: Scaffold(
              body: Align(
                alignment: Alignment.topCenter,
                child: SizedBox(
                  width: viewportWidth,
                  child: AgentCheckpoint(
                    proposal: proposal,
                    articleTitle: longTitle,
                    loadDetail: (_) async => const <String, dynamic>{},
                    restoreVersion: (_, _, _) async =>
                        const <String, dynamic>{},
                    onInspect: () {},
                  ),
                ),
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();
        expect(tester.takeException(), isNull);

        final pillFinder = find.byKey(const ValueKey('agent-checkpoint-pill'));
        final bookmarkFinder = find.byIcon(LucideIcons.bookmark);
        final titleFinder = find.text('已自动编辑《$longTitle》');
        final timeFinder = find.text(expectedTime);
        final inspectFinder = find.byKey(
          const ValueKey('agent-checkpoint-inspect'),
        );
        final restoreFinder = find.byKey(
          const ValueKey('agent-checkpoint-restore'),
        );

        final pillRect = tester.getRect(pillFinder);
        final bookmarkRect = tester.getRect(bookmarkFinder);
        final titleRect = tester.getRect(titleFinder);
        final timeRect = tester.getRect(timeFinder);
        final inspectRect = tester.getRect(inspectFinder);
        final restoreRect = tester.getRect(restoreFinder);

        expect(pillRect.height, lessThanOrEqualTo(40.0));
        expect(inspectRect.width, lessThan(120.0));
        expect(restoreRect.width, lessThan(120.0));

        // All elements lie on the exact same horizontal row.
        final baselineY = bookmarkRect.center.dy;
        expect((titleRect.center.dy - baselineY).abs(), lessThan(2.0));
        expect((timeRect.center.dy - baselineY).abs(), lessThan(2.0));
        expect((inspectRect.center.dy - baselineY).abs(), lessThan(2.0));
        expect((restoreRect.center.dy - baselineY).abs(), lessThan(2.0));

        // Left-to-right single-line ordering without overlap.
        expect(bookmarkRect.right, lessThanOrEqualTo(titleRect.left + 0.5));
        expect(titleRect.right, lessThanOrEqualTo(timeRect.left + 0.5));
        expect(timeRect.right, lessThanOrEqualTo(inspectRect.left + 0.5));
        expect(inspectRect.right, lessThanOrEqualTo(restoreRect.left + 0.5));

        final pillContainer = tester.widget<Container>(pillFinder);
        final decoration = pillContainer.decoration! as BoxDecoration;
        expect(decoration.borderRadius, BorderRadius.circular(999));
      }

      tester.view.resetPhysicalSize();
      tester.view.resetDevicePixelRatio();
    },
  );

  testWidgets(
    'AgentCheckpoint wraps cleanly at 320px narrow width with zero overflow and compact buttons',
    (tester) async {
      tester.view.physicalSize = const Size(320, 800);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      const longTitle = '读懂 Pi AI: 一套接口怎么同时驾驭十几个不同大模型厂商的流式协议';
      final proposal = <String, dynamic>{
        'id': 'prop-layout-narrow',
        'kind': 'document_edit',
        'targetId': 'doc-narrow',
        'baseRevision': 2,
        'summary': '更新文章',
        'digest': 'd-layout-narrow',
        'status': 'applied',
        'autoApproved': true,
        'updatedAt': '2026-12-04T08:21:00Z',
        'receipt': {
          'action': 'document_edit',
          'targetId': 'doc-narrow',
          'revision': 3,
          'operationId': 'op-layout-narrow',
        },
      };

      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: AgentCheckpoint(
              proposal: proposal,
              articleTitle: longTitle,
              loadDetail: (_) async => const <String, dynamic>{},
              restoreVersion: (_, _, _) async => const <String, dynamic>{},
              onInspect: () {},
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);

      final inspectRect = tester.getRect(
        find.byKey(const ValueKey('agent-checkpoint-inspect')),
      );
      final restoreRect = tester.getRect(
        find.byKey(const ValueKey('agent-checkpoint-restore')),
      );

      expect(inspectRect.width, lessThan(120.0));
      expect(restoreRect.width, lessThan(120.0));
      // Compact buttons sit side-by-side instead of stretching to full pill width.
      expect(
        (inspectRect.center.dy - restoreRect.center.dy).abs(),
        lessThan(2.0),
      );
      expect(inspectRect.right, lessThanOrEqualTo(restoreRect.left + 0.5));
    },
  );
}
