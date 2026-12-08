import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:dio/dio.dart';
import 'package:dontskb_client/app/workspace_theme.dart';
import 'package:dontskb_client/data/api_client.dart';
import 'package:dontskb_client/features/agent/agent_controller.dart';
import 'package:dontskb_client/features/agent/agent_location.dart';
import 'package:dontskb_client/features/agent/agent_outbox_payload.dart';
import 'package:dontskb_client/features/agent/agent_overview_summary.dart';
import 'package:dontskb_client/features/agent/agent_protocol.dart';
import 'package:dontskb_client/features/agent/agent_replace_task_support.dart';
import 'package:dontskb_client/features/agent/agent_screen.dart';
import 'package:dontskb_client/features/agent/agent_transcript.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

const _convId = '11111111-1111-4111-8111-111111111111';
const _task1Id = '22222222-2222-4222-8222-222222222221';
const _task2Id = '22222222-2222-4222-8222-222222222222';
const _task3Id = '22222222-2222-4222-8222-222222222223';
const _msg1Id = '33333333-3333-4333-8333-333333333331';
const _msg2Id = '33333333-3333-4333-8333-333333333332';
const _msg3Id = '33333333-3333-4333-8333-333333333333';

Map<String, dynamic> _taskJson({
  required String id,
  required String goal,
  String status = 'completed',
  int goalRevision = 1,
  String? triggerMessageId,
  String? supersededByTaskId,
  String? queueDisposition,
  String? scheduleId,
  Map<String, dynamic>? scheduleTrigger,
  Map<String, dynamic>? workflow,
  Map<String, dynamic>? sourceRef,
  List<Map<String, dynamic>> proposals = const [],
  List<Map<String, dynamic>> deliveries = const [],
  String? answer = '旧回答内容',
  String createdAt = '2026-12-08T10:00:00Z',
  int toolCalls = 0,
  int activeMillis = 0,
}) => <String, dynamic>{
  'id': id,
  'conversationId': _convId,
  'goal': goal,
  'goalRevision': goalRevision,
  'status': status,
  'triggerMessageId': ?triggerMessageId,
  'supersededByTaskId': ?supersededByTaskId,
  'queueDisposition': ?queueDisposition,
  'scheduleId': ?scheduleId,
  'scheduleTrigger': ?scheduleTrigger,
  'workflow': ?workflow,
  'sourceRef': ?sourceRef,
  'proposals': proposals,
  'deliveries': deliveries,
  'answer': ?answer,
  'createdAt': createdAt,
  if (toolCalls > 0) 'toolCalls': toolCalls,
  if (activeMillis > 0) 'activeMillis': activeMillis,
};

Map<String, dynamic> _userMsgJson({
  required String id,
  required String content,
  String? linkedTaskId,
  List<Map<String, dynamic>> sentReferences = const [],
  String createdAt = '2026-12-08T10:00:00Z',
}) => <String, dynamic>{
  'id': id,
  'conversationId': _convId,
  'role': 'user',
  'kind': 'user_input',
  'content': content,
  'linkedTaskId': ?linkedTaskId,
  if (sentReferences.isNotEmpty) 'sentReferences': sentReferences,
  'createdAt': createdAt,
};

AgentMemoryUpdateEvent _memoryUpdate(String taskId, {bool revoked = false}) =>
    AgentMemoryUpdateEvent(
      taskId: taskId,
      source: 'tool',
      occurredAt: '2026-12-08T10:00:10Z',
      items: [
        AgentMemoryUpdateItem(
          id: 'mem-$taskId',
          topic: '偏好',
          content: '记住用户偏好',
          revision: 1,
          action: 'saved',
          revoked: revoked,
        ),
      ],
    );

class _ReplaceTestApi extends ApiClient {
  _ReplaceTestApi({
    required this.snapshotJson,
    this.schedulesJson = const [],
  }) : super(origin: Uri.parse('http://localhost'));

  Map<String, dynamic> snapshotJson;
  List<Map<String, dynamic>> schedulesJson;
  final events = StreamController<List<int>>.broadcast();
  final postedMessages = <Map<String, dynamic>>[];
  Object? nextMessageError;
  Map<String, dynamic>? nextMessageResponse;

  void emitSse(Map<String, dynamic> event) {
    final chunk = 'data: ${jsonEncode(event)}\n\n';
    events.add(utf8.encode(chunk));
  }

  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    if (path == '/api/v1/agent/conversations') {
      return [snapshotJson['conversation']];
    }
    if (path == '/api/v1/agent/settings/approval') {
      return {'defaultMode': 'default'};
    }
    if (path.endsWith('/model-providers')) {
      return {
        'revision': 1,
        'items': [
          {'id': 'prov-1', 'name': 'Provider 1'},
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
            'name': 'Model A',
            'providerId': 'prov-1',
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
      return schedulesJson;
    }
    if (path.endsWith('/snapshot')) {
      return snapshotJson;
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
    if (path.endsWith('/messages')) {
      final body = agentMap(data);
      postedMessages.add(body);
      final error = nextMessageError;
      if (error != null) {
        nextMessageError = null;
        throw error;
      }
      if (nextMessageResponse case final custom?) {
        nextMessageResponse = null;
        return custom;
      }
      final replaceTaskId = body['replaceTaskId'] as String?;
      final content = '${body['content'] ?? ''}';
      final newTaskId = _task3Id;
      final newMsgId = _msg3Id;
      return {
        'resolution': replaceTaskId != null ? 'task_replaced' : 'new_task',
        'supersededTaskId': replaceTaskId,
        'userMessage': {
          'id': newMsgId,
          'operationId': body['operationId'],
          'conversationId': _convId,
          'role': 'user',
          'kind': 'user_input',
          'content': content,
          'linkedTaskId': newTaskId,
          'createdAt': '2026-12-08T10:05:00Z',
        },
        'assistantMessage': null,
        'task': _taskJson(
          id: newTaskId,
          goal: content,
          status: 'completed',
          triggerMessageId: newMsgId,
          answer: '这是替换后的新回答',
          createdAt: '2026-12-08T10:05:00Z',
        ),
        'sequence': (snapshotJson['sequence'] as int? ?? 1) + 2,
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

  void close() => events.close();
}

Widget _wrapApp(Widget child) => MaterialApp(
  theme: workspaceTheme(Brightness.light),
  home: Scaffold(body: child),
);

void main() {
  setUpAll(() {
    HttpOverrides.global = null;
  });

  group('canEditLatestAgentTask & agentTaskHasAppliedSideEffects', () {
    test('allows completed, blocked, cancelled, waiting_confirmation latest turn', () {
      for (final status in [
        'completed',
        'blocked',
        'cancelled',
        'waiting_confirmation',
      ]) {
        final task = _taskJson(
          id: _task1Id,
          goal: '帮我整理笔记',
          status: status,
          triggerMessageId: _msg1Id,
        );
        final snapshot = AgentSnapshot(
          {'id': _convId, 'title': '测试'},
          [task],
          1,
          messages: [
            _userMsgJson(id: _msg1Id, content: '帮我整理笔记', linkedTaskId: _task1Id),
          ],
        );
        expect(
          canEditLatestAgentTask(snapshot, task, hasPendingSubmission: false),
          isTrue,
          reason: 'status=$status should be editable',
        );
      }
    });

    test('rejects disallowed statuses, pending submission, and non-latest turns', () {
      for (final status in ['queued', 'running', 'stopping']) {
        final task = _taskJson(
          id: _task1Id,
          goal: '问题',
          status: status,
          triggerMessageId: _msg1Id,
        );
        final snapshot = AgentSnapshot(
          {'id': _convId, 'title': '测试'},
          [task],
          1,
          messages: [
            _userMsgJson(id: _msg1Id, content: '问题', linkedTaskId: _task1Id),
          ],
        );
        expect(
          canEditLatestAgentTask(snapshot, task, hasPendingSubmission: false),
          isFalse,
          reason: 'status=$status must not be editable',
        );
      }

      final t1 = _taskJson(
        id: _task1Id,
        goal: '第一问',
        triggerMessageId: _msg1Id,
        createdAt: '2026-12-08T10:00:00Z',
      );
      final t2 = _taskJson(
        id: _task2Id,
        goal: '第二问',
        triggerMessageId: _msg2Id,
        createdAt: '2026-12-08T10:01:00Z',
      );
      final snapshot = AgentSnapshot(
        {'id': _convId, 'title': '测试'},
        [t1, t2],
        2,
        messages: [
          _userMsgJson(
            id: _msg1Id,
            content: '第一问',
            linkedTaskId: _task1Id,
            createdAt: '2026-12-08T10:00:00Z',
          ),
          _userMsgJson(
            id: _msg2Id,
            content: '第二问',
            linkedTaskId: _task2Id,
            createdAt: '2026-12-08T10:01:00Z',
          ),
        ],
      );
      expect(
        canEditLatestAgentTask(snapshot, t1, hasPendingSubmission: false),
        isFalse,
      );
      expect(
        canEditLatestAgentTask(snapshot, t2, hasPendingSubmission: false),
        isTrue,
      );
      expect(
        canEditLatestAgentTask(snapshot, t2, hasPendingSubmission: true),
        isFalse,
      );
    });

    test('rejects scheduled, workflow, superseded, external uncertainty, queued sibling, compaction, and standalone message after task', () {
      final baseMsg = _userMsgJson(
        id: _msg1Id,
        content: '原问题',
        linkedTaskId: _task1Id,
        createdAt: '2026-12-08T10:00:00Z',
      );

      final scheduled = _taskJson(
        id: _task1Id,
        goal: '定时',
        triggerMessageId: _msg1Id,
        scheduleId: 'sched-1',
      );
      expect(
        canEditLatestAgentTask(
          AgentSnapshot({'id': _convId}, [scheduled], 1, messages: [baseMsg]),
          scheduled,
          hasPendingSubmission: false,
        ),
        isFalse,
      );

      final workflowTask = _taskJson(
        id: _task1Id,
        goal: '流程',
        triggerMessageId: _msg1Id,
        workflow: {'type': 'organize_capture'},
      );
      expect(
        canEditLatestAgentTask(
          AgentSnapshot({'id': _convId}, [workflowTask], 1, messages: [baseMsg]),
          workflowTask,
          hasPendingSubmission: false,
        ),
        isFalse,
      );

      final superseded = _taskJson(
        id: _task1Id,
        goal: '已替换',
        triggerMessageId: _msg1Id,
        supersededByTaskId: _task2Id,
      );
      expect(
        canEditLatestAgentTask(
          AgentSnapshot({'id': _convId}, [superseded], 1, messages: [baseMsg]),
          superseded,
          hasPendingSubmission: false,
        ),
        isFalse,
      );

      final executingProposal = _taskJson(
        id: _task1Id,
        goal: '执行中提案',
        triggerMessageId: _msg1Id,
        proposals: [
          {'id': 'p1', 'kind': 'document_edit', 'status': 'executing'},
        ],
      );
      expect(
        canEditLatestAgentTask(
          AgentSnapshot(
            {'id': _convId},
            [executingProposal],
            1,
            messages: [baseMsg],
          ),
          executingProposal,
          hasPendingSubmission: false,
        ),
        isFalse,
      );

      final unknownDelivery = _taskJson(
        id: _task1Id,
        goal: '未知交付',
        triggerMessageId: _msg1Id,
        deliveries: [
          {'id': 'd1', 'kind': 'document_edit', 'status': 'unknown'},
        ],
      );
      expect(
        canEditLatestAgentTask(
          AgentSnapshot(
            {'id': _convId},
            [unknownDelivery],
            1,
            messages: [baseMsg],
          ),
          unknownDelivery,
          hasPendingSubmission: false,
        ),
        isFalse,
      );

      final normal = _taskJson(
        id: _task1Id,
        goal: '正常任务',
        triggerMessageId: _msg1Id,
        createdAt: '2026-12-08T10:00:00Z',
      );
      final queuedSibling = _taskJson(
        id: _task2Id,
        goal: '排队任务',
        status: 'queued',
        triggerMessageId: _msg2Id,
        createdAt: '2026-12-08T10:01:00Z',
      );
      expect(
        canEditLatestAgentTask(
          AgentSnapshot(
            {'id': _convId},
            [normal, queuedSibling],
            2,
            messages: [baseMsg],
          ),
          normal,
          hasPendingSubmission: false,
        ),
        isFalse,
      );

      final withCompaction = AgentSnapshot(
        {'id': _convId},
        [normal],
        2,
        messages: [
          baseMsg,
          {
            'id': 'cmp-1',
            'conversationId': _convId,
            'role': 'system',
            'kind': 'compaction_summary',
            'content': '压缩摘要',
            'createdAt': '2026-12-08T10:02:00Z',
          },
        ],
      );
      expect(
        canEditLatestAgentTask(
          withCompaction,
          normal,
          hasPendingSubmission: false,
        ),
        isFalse,
      );

      final withStandaloneAfter = AgentSnapshot(
        {'id': _convId},
        [normal],
        2,
        messages: [
          baseMsg,
          {
            'id': 'sq-1',
            'conversationId': _convId,
            'role': 'assistant',
            'kind': 'status_reply',
            'content': '当前无运行中任务',
            'createdAt': '2026-12-08T10:02:00Z',
          },
        ],
      );
      expect(
        canEditLatestAgentTask(
          withStandaloneAfter,
          normal,
          hasPendingSubmission: false,
        ),
        isFalse,
      );
    });

    test('detects applied proposals, created schedules, and memory updates', () {
      final cleanTask = _taskJson(
        id: _task1Id,
        goal: '无副作用',
        proposals: [
          {'id': 'p1', 'kind': 'document_edit', 'status': 'pending'},
        ],
      );
      expect(
        agentTaskHasAppliedSideEffects(
          cleanTask,
          createdSchedules: 0,
          memoryUpdates: [_memoryUpdate(_task2Id)],
        ),
        isFalse,
      );

      final appliedTask = _taskJson(
        id: _task1Id,
        goal: '已写文章',
        proposals: [
          {'id': 'p1', 'kind': 'document_edit', 'status': 'applied'},
        ],
      );
      expect(
        agentTaskHasAppliedSideEffects(
          appliedTask,
          createdSchedules: 0,
          memoryUpdates: const [],
        ),
        isTrue,
      );
      expect(
        agentTaskHasAppliedSideEffects(
          cleanTask,
          createdSchedules: 1,
          memoryUpdates: const [],
        ),
        isTrue,
      );
      expect(
        agentTaskHasAppliedSideEffects(
          cleanTask,
          createdSchedules: 0,
          memoryUpdates: [_memoryUpdate(_task1Id)],
        ),
        isTrue,
      );
      expect(
        agentTaskHasAppliedSideEffects(
          cleanTask,
          createdSchedules: 0,
          memoryUpdates: [_memoryUpdate(_task1Id, revoked: true)],
        ),
        isFalse,
      );
    });

    test('extracts initial text and recoverable context refs', () {
      final trigger = _userMsgJson(
        id: _msg1Id,
        content: '原始提问',
        linkedTaskId: _task1Id,
        sentReferences: [
          {
            'purpose': 'context',
            'title': '架构文档',
            'ref': {'refType': 'document', 'documentId': 'doc-1', 'revision': 3},
          },
          {
            'purpose': 'context',
            'title': '当前打开文档',
            'ref': {'refType': 'document', 'documentId': 'doc-open', 'revision': 1},
          },
          {
            'purpose': 'context',
            'title': '灵感卡片',
            'ref': {'refType': 'capture', 'captureId': 'cap-1', 'revision': 2},
          },
        ],
      );
      final normalTask = _taskJson(
        id: _task1Id,
        goal: '合并后的目标',
        goalRevision: 1,
        triggerMessageId: _msg1Id,
        sourceRef: {
          'title': 'report.md',
          'versionLabel': 'v2',
          'ref': {
            'refType': 'output',
            'sourceTaskId': 'old-src',
            'outputId': 'out-1',
            'version': 2,
          },
        },
      );
      expect(agentReplaceInitialText(normalTask, trigger), '原始提问');

      final steeredTask = _taskJson(
        id: _task1Id,
        goal: '原始提问\n补充：加上示例',
        goalRevision: 2,
        triggerMessageId: _msg1Id,
      );
      expect(
        agentReplaceInitialText(steeredTask, trigger),
        '原始提问\n补充：加上示例',
      );

      final restored = extractAgentReplaceContextRefs(
        normalTask,
        trigger,
        currentDocumentId: 'doc-open',
      );
      expect(restored.documents, {'doc-1': '架构文档'});
      expect(restored.captures, {'cap-1': '灵感卡片'});
      expect(restored.target?.title, 'report.md');
      expect(restored.target?.versionLabel, 'v2');
      expect(restored.target?.ref['outputId'], 'out-1');
    });
  });

  group('transcript, overview, outbox payload & controller reconciliation', () {
    test('filters superseded tasks, trigger/steer messages, memoryUpdates, and overview metrics', () {
      final oldTask = _taskJson(
        id: _task1Id,
        goal: '旧问题',
        triggerMessageId: _msg1Id,
        supersededByTaskId: _task2Id,
        answer: '旧回答',
        proposals: [
          {'id': 'p1', 'kind': 'document_edit', 'status': 'pending'},
        ],
        toolCalls: 5,
        activeMillis: 3000,
        createdAt: '2026-12-08T10:00:00Z',
      );
      final newTask = _taskJson(
        id: _task2Id,
        goal: '新问题',
        triggerMessageId: _msg2Id,
        answer: '新回答',
        toolCalls: 2,
        activeMillis: 1000,
        createdAt: '2026-12-08T10:01:00Z',
      );
      final snapshot = AgentSnapshot(
        {'id': _convId, 'title': '测试'},
        [oldTask, newTask],
        2,
        messages: [
          _userMsgJson(
            id: _msg1Id,
            content: '旧问题',
            linkedTaskId: _task1Id,
            createdAt: '2026-12-08T10:00:00Z',
          ),
          _userMsgJson(
            id: 'steer-old',
            content: '旧任务的补充引导',
            linkedTaskId: _task1Id,
            createdAt: '2026-12-08T10:00:10Z',
          ),
          _userMsgJson(
            id: _msg2Id,
            content: '新问题',
            linkedTaskId: _task2Id,
            createdAt: '2026-12-08T10:01:00Z',
          ),
        ],
        memoryUpdates: [_memoryUpdate(_task1Id), _memoryUpdate(_task2Id)],
      );

      final entries = agentTranscript(snapshot);
      expect(entries.length, 2);
      expect(entries[0], isA<AgentStreamGoal>());
      expect((entries[0] as AgentStreamGoal).text, '新问题');
      expect(entries[1], isA<AgentRunTurn>());
      expect((entries[1] as AgentRunTurn).task['id'], _task2Id);

      final visibleMemory = agentVisibleMemoryUpdates(snapshot);
      expect(visibleMemory.map((e) => e.taskId), [_task2Id]);

      final overview = AgentOverviewSummary.fromTasks(snapshot.tasks);
      expect(overview.activeTaskCount, 1);
      expect(overview.pendingDocCount, 0);
      expect(overview.totalToolCalls, 2);
      expect(overview.totalActiveMillis, 1000);
    });

    test('outbox payload writes replaceTaskId/replaceTaskRevision and includes in fingerprint', () {
      const replaceA = AgentReplaceTaskTarget(
        taskId: _task1Id,
        goalRevision: 1,
        hasSideEffects: false,
      );
      const replaceB = AgentReplaceTaskTarget(
        taskId: _task1Id,
        goalRevision: 2,
        hasSideEffects: false,
      );
      final normalValidated = validateAgentSubmissionInput(
        conversationId: _convId,
        trimmed: '同一段话',
        action: 'auto',
        documentId: null,
        captureId: null,
        documentIds: const [],
        captureIds: const [],
        contextRefs: const [],
        targetRef: null,
        documentDraft: null,
        rework: false,
        skillIds: const [],
        inputAssetIds: const [],
        workflow: null,
      );
      final replaceValidatedA = validateAgentSubmissionInput(
        conversationId: _convId,
        trimmed: '同一段话',
        action: 'auto',
        documentId: null,
        captureId: null,
        documentIds: const [],
        captureIds: const [],
        contextRefs: const [],
        targetRef: null,
        documentDraft: null,
        rework: false,
        skillIds: const [],
        inputAssetIds: const [],
        workflow: null,
        replaceTask: replaceA,
      );
      final replaceValidatedB = validateAgentSubmissionInput(
        conversationId: _convId,
        trimmed: '同一段话',
        action: 'auto',
        documentId: null,
        captureId: null,
        documentIds: const [],
        captureIds: const [],
        contextRefs: const [],
        targetRef: null,
        documentDraft: null,
        rework: false,
        skillIds: const [],
        inputAssetIds: const [],
        workflow: null,
        replaceTask: replaceB,
      );
      expect(replaceValidatedA.error, isNull);
      expect(replaceValidatedA.fingerprint, isNot(normalValidated.fingerprint));
      expect(
        replaceValidatedA.fingerprint,
        isNot(replaceValidatedB.fingerprint),
      );

      final invalidAction = validateAgentSubmissionInput(
        conversationId: _convId,
        trimmed: '同一段话',
        action: 'steer',
        documentId: null,
        captureId: null,
        documentIds: const [],
        captureIds: const [],
        contextRefs: const [],
        targetRef: null,
        documentDraft: null,
        rework: false,
        skillIds: const [],
        inputAssetIds: const [],
        workflow: null,
        replaceTask: replaceA,
      );
      expect(invalidAction.error, isNotNull);

      final body = buildAgentSubmissionBody(
        operationId: 'op-1',
        trimmed: '修改后内容',
        localSentReferences: const [],
        action: 'auto',
        selectedApprovalMode: 'default',
        modelState: (
          modelLoaded: true,
          modelBusy: false,
          hasPendingModel: false,
          conversationModel: {'revision': 1},
        ),
        workflowPayload: null,
        refs: const [],
        targetRef: null,
        documentDraftPayload: null,
        rework: false,
        skills: const [],
        assets: const [],
        timeZone: 'Asia/Shanghai',
        replaceTask: replaceA,
      );
      expect(body['replaceTaskId'], _task1Id);
      expect(body['replaceTaskRevision'], 1);
    });

    test('HTTP task_replaced receipt and SSE supersededByTaskId immediately mark old task superseded and purge its memoryUpdates', () async {
      final api = _ReplaceTestApi(
        snapshotJson: {
          'conversation': {
            'id': _convId,
            'title': '测试会话',
            'approvalMode': 'default',
          },
          'tasks': [
            _taskJson(
              id: _task1Id,
              goal: '旧问题',
              status: 'waiting_confirmation',
              triggerMessageId: _msg1Id,
              answer: '需要你确认',
            ),
          ],
          'messages': [
            _userMsgJson(
              id: _msg1Id,
              content: '旧问题',
              linkedTaskId: _task1Id,
            ),
          ],
          'memoryUpdates': [_memoryUpdate(_task1Id).toJson()],
          'references': const [],
          'sequence': 1,
        },
      );
      final controller = AgentController(api);
      addTearDown(() {
        controller.dispose();
        api.close();
      });

      await controller.select(_convId);
      expect(controller.snapshot?.tasks.length, 1);
      expect(controller.snapshot?.memoryUpdates.length, 1);

      final ok = await controller.submit(
        '修正后的新问题',
        replaceTask: const AgentReplaceTaskTarget(
          taskId: _task1Id,
          goalRevision: 1,
          hasSideEffects: true,
        ),
      );
      expect(ok, isTrue);
      expect(api.postedMessages.length, 1);
      expect(api.postedMessages.single['replaceTaskId'], _task1Id);
      expect(api.postedMessages.single['replaceTaskRevision'], 1);

      final snap = controller.snapshot!;
      final oldTask = snap.tasks.firstWhere((t) => t['id'] == _task1Id);
      expect(oldTask['supersededByTaskId'], _task3Id);
      expect(oldTask['status'], 'cancelled');
      expect(snap.memoryUpdates, isEmpty);

      final entries = agentTranscript(snap);
      expect(
        entries.whereType<AgentRunTurn>().map((e) => e.task['id']),
        [_task3Id],
      );

      // Verify SSE supersededByTaskId reconciliation directly on snapshot.
      final sseSnap = AgentSnapshot(
        {'id': _convId, 'title': '测试'},
        [
          _taskJson(
            id: _task1Id,
            goal: '旧问题',
            triggerMessageId: _msg1Id,
          ),
        ],
        1,
        messages: [
          _userMsgJson(id: _msg1Id, content: '旧问题', linkedTaskId: _task1Id),
        ],
        memoryUpdates: [_memoryUpdate(_task1Id)],
      );
      final afterSse = sseSnap.apply(
        AgentEvent.fromJson({
          'schemaVersion': 2,
          'eventId': 'ev-sse-1',
          'conversationId': _convId,
          'taskId': _task1Id,
          'sequence': 2,
          'kind': 'task',
          'payload': {
            'task': _taskJson(
              id: _task1Id,
              goal: '旧问题',
              triggerMessageId: _msg1Id,
              supersededByTaskId: _task2Id,
            ),
          },
        }, _convId),
      );
      expect(afterSse.tasks.single['supersededByTaskId'], _task2Id);
      expect(afterSse.memoryUpdates, isEmpty);
      expect(agentTranscript(afterSse), isEmpty);
    });
  });

  group('AgentScreen edit-last-message widget flows', () {
    testWidgets('edits latest message, shows banner + side-effect notice, restores draft on cancel, and sends replacement', (tester) async {
      await tester.binding.setSurfaceSize(const Size(1280, 860));
      addTearDown(() => tester.binding.setSurfaceSize(null));

      final api = _ReplaceTestApi(
        snapshotJson: {
          'conversation': {
            'id': _convId,
            'title': '测试会话',
            'approvalMode': 'default',
          },
          'tasks': [
            _taskJson(
              id: _task1Id,
              goal: '第一轮问题',
              triggerMessageId: _msg1Id,
              answer: '第一轮回答',
              createdAt: '2026-12-08T10:00:00Z',
            ),
            _taskJson(
              id: _task2Id,
              goal: '第二轮原始问题',
              triggerMessageId: _msg2Id,
              answer: '第二轮旧回答',
              proposals: [
                {'id': 'p-applied', 'kind': 'document_edit', 'status': 'applied'},
              ],
              createdAt: '2026-12-08T10:01:00Z',
            ),
          ],
          'messages': [
            _userMsgJson(
              id: _msg1Id,
              content: '第一轮问题',
              linkedTaskId: _task1Id,
              createdAt: '2026-12-08T10:00:00Z',
            ),
            _userMsgJson(
              id: _msg2Id,
              content: '第二轮原始问题',
              linkedTaskId: _task2Id,
              sentReferences: [
                {
                  'purpose': 'context',
                  'title': '需求文档',
                  'ref': {
                    'refType': 'document',
                    'documentId': 'doc-req',
                    'revision': 2,
                  },
                },
              ],
              createdAt: '2026-12-08T10:01:00Z',
            ),
          ],
          'memoryUpdates': [_memoryUpdate(_task2Id).toJson()],
          'references': const [],
          'sequence': 2,
        },
      );
      addTearDown(api.close);

      await tester.pumpWidget(
        _wrapApp(
          AgentScreen(
            api: api,
            location: agentLocation(
              AgentView.conversation,
              conversation: _convId,
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      // Only the latest eligible user message has the edit button.
      final editButtons = find.byTooltip('编辑');
      expect(editButtons, findsOneWidget);

      // Type an unsent draft before entering edit mode.
      final composerField = find.byType(TextField).last;
      await tester.enterText(composerField, '未发送的原草稿');
      await tester.pump();

      // Enter edit mode.
      await tester.tap(editButtons.first);
      await tester.pumpAndSettle();

      // Banner and side-effect notice appear; composer refilled with old text + doc chip.
      expect(
        find.byKey(const ValueKey('agent-composer-replace-banner')),
        findsOneWidget,
      );
      expect(find.text('正在修改上一条消息'), findsOneWidget);
      expect(
        find.byKey(const ValueKey('agent-composer-replace-side-effect-notice')),
        findsOneWidget,
      );
      expect(
        tester.widget<TextField>(composerField).controller?.text,
        '第二轮原始问题',
      );
      expect(find.text('需求文档'), findsWidgets);

      // Cancel restores original unsent draft cleanly; original answer untouched.
      await tester.tap(
        find.byKey(const ValueKey('agent-composer-replace-cancel')),
      );
      await tester.pumpAndSettle();

      expect(
        find.byKey(const ValueKey('agent-composer-replace-banner')),
        findsNothing,
      );
      expect(
        tester.widget<TextField>(composerField).controller?.text,
        '未发送的原草稿',
      );
      expect(find.text('第二轮旧回答'), findsOneWidget);

      // Enter edit mode again, modify text, and send replacement.
      await tester.tap(find.byTooltip('编辑'));
      await tester.pumpAndSettle();
      await tester.enterText(composerField, '第二轮修改后的问题');
      await tester.pump();

      await tester.tap(find.byTooltip('发送'));
      await tester.pumpAndSettle();

      expect(api.postedMessages.length, 1);
      expect(api.postedMessages.single['content'], '第二轮修改后的问题');
      expect(api.postedMessages.single['replaceTaskId'], _task2Id);
      expect(api.postedMessages.single['replaceTaskRevision'], 1);
      expect(
        find.byKey(const ValueKey('agent-composer-replace-banner')),
        findsNothing,
      );
      expect(find.text('第二轮旧回答'), findsNothing);
      expect(find.text('这是替换后的新回答'), findsOneWidget);
      // Old task's memory update pill must NOT leak as orphan or attach to new task.
      expect(find.textContaining('记住用户偏好'), findsNothing);
    });

    testWidgets('retains edited text and exits replace mode on 409 conflict', (tester) async {
      await tester.binding.setSurfaceSize(const Size(1280, 860));
      addTearDown(() => tester.binding.setSurfaceSize(null));

      final api = _ReplaceTestApi(
        snapshotJson: {
          'conversation': {
            'id': _convId,
            'title': '测试会话',
            'approvalMode': 'default',
          },
          'tasks': [
            _taskJson(
              id: _task1Id,
              goal: '原始提问',
              triggerMessageId: _msg1Id,
              answer: '原始回答',
            ),
          ],
          'messages': [
            _userMsgJson(
              id: _msg1Id,
              content: '原始提问',
              linkedTaskId: _task1Id,
            ),
          ],
          'memoryUpdates': const [],
          'references': const [],
          'sequence': 1,
        },
      );
      addTearDown(api.close);

      await tester.pumpWidget(
        _wrapApp(
          AgentScreen(
            api: api,
            location: agentLocation(
              AgentView.conversation,
              conversation: _convId,
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      await tester.tap(find.byTooltip('编辑'));
      await tester.pumpAndSettle();

      final composerField = find.byType(TextField).last;
      await tester.enterText(composerField, '冲突时不能丢失的编辑内容');
      await tester.pump();

      api.nextMessageError = const ApiException(
        message: 'task cannot be replaced',
        statusCode: 409,
        code: 'operation_conflict',
      );
      await tester.tap(find.byTooltip('发送'));
      await tester.pumpAndSettle();

      expect(
        find.byKey(const ValueKey('agent-composer-replace-banner')),
        findsNothing,
      );
      expect(
        tester.widget<TextField>(composerField).controller?.text,
        '冲突时不能丢失的编辑内容',
      );
    });

    testWidgets('hides replaced turn and its memory pill on live SSE supersededByTaskId update', (tester) async {
      await tester.binding.setSurfaceSize(const Size(1280, 860));
      addTearDown(() => tester.binding.setSurfaceSize(null));

      final api = _ReplaceTestApi(
        snapshotJson: {
          'conversation': {
            'id': _convId,
            'title': '测试会话',
            'approvalMode': 'default',
          },
          'tasks': [
            _taskJson(
              id: _task1Id,
              goal: '另一端即将替换的问题',
              triggerMessageId: _msg1Id,
              answer: '另一端旧回答',
            ),
          ],
          'messages': [
            _userMsgJson(
              id: _msg1Id,
              content: '另一端即将替换的问题',
              linkedTaskId: _task1Id,
            ),
          ],
          'memoryUpdates': [_memoryUpdate(_task1Id).toJson()],
          'references': const [],
          'sequence': 1,
        },
      );
      addTearDown(api.close);

      await tester.pumpWidget(
        _wrapApp(
          AgentScreen(
            api: api,
            location: agentLocation(
              AgentView.conversation,
              conversation: _convId,
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('另一端旧回答'), findsOneWidget);

      // Push SSE events simulating another tab replacing task 1 with task 2.
      api.emitSse({
        'schemaVersion': 2,
        'eventId': 'ev-2',
        'conversationId': _convId,
        'taskId': _task1Id,
        'sequence': 2,
        'kind': 'task',
        'payload': {
          'task': _taskJson(
            id: _task1Id,
            goal: '另一端即将替换的问题',
            triggerMessageId: _msg1Id,
            supersededByTaskId: _task2Id,
            answer: '另一端旧回答',
          ),
        },
      });
      api.emitSse({
        'schemaVersion': 2,
        'eventId': 'ev-3',
        'conversationId': _convId,
        'taskId': _task2Id,
        'sequence': 3,
        'kind': 'message',
        'payload': {
          'message': _userMsgJson(
            id: _msg2Id,
            content: '另一端替换后的问题',
            linkedTaskId: _task2Id,
            createdAt: '2026-12-08T10:02:00Z',
          ),
        },
      });
      api.emitSse({
        'schemaVersion': 2,
        'eventId': 'ev-4',
        'conversationId': _convId,
        'taskId': _task2Id,
        'sequence': 4,
        'kind': 'task',
        'payload': {
          'task': _taskJson(
            id: _task2Id,
            goal: '另一端替换后的问题',
            triggerMessageId: _msg2Id,
            answer: '另一端新回答',
            createdAt: '2026-12-08T10:02:00Z',
          ),
        },
      });
      await tester.pumpAndSettle();

      expect(find.text('另一端旧回答'), findsNothing);
      expect(find.text('另一端即将替换的问题'), findsNothing);
      expect(find.text('另一端新回答'), findsOneWidget);
      expect(find.textContaining('记住用户偏好'), findsNothing);
    });

    testWidgets('shows side-effect notice for created schedules and auto-exits replace mode keeping input when SSE supersedes', (tester) async {
      await tester.binding.setSurfaceSize(const Size(1280, 860));
      addTearDown(() => tester.binding.setSurfaceSize(null));

      final api = _ReplaceTestApi(
        snapshotJson: {
          'conversation': {
            'id': _convId,
            'title': '测试会话',
            'approvalMode': 'default',
          },
          'tasks': [
            _taskJson(
              id: _task1Id,
              goal: '每天提醒我写日报',
              status: 'waiting_confirmation',
              triggerMessageId: _msg1Id,
              answer: '请确认安排定时任务',
            ),
          ],
          'messages': [
            _userMsgJson(
              id: _msg1Id,
              content: '每天提醒我写日报',
              linkedTaskId: _task1Id,
            ),
          ],
          'memoryUpdates': const [],
          'references': const [],
          'sequence': 1,
        },
        schedulesJson: [
          {
            'id': 'sched-1',
            'createdByTaskId': _task1Id,
            'instruction': '提醒写日报',
            'type': 'recurring',
            'cron': '0 18 * * *',
            'timeZone': 'Asia/Shanghai',
            'nextRunAt': '2026-12-09T10:00:00Z',
            'status': 'active',
            'version': 1,
          },
        ],
      );
      addTearDown(api.close);

      await tester.pumpWidget(
        _wrapApp(
          AgentScreen(
            api: api,
            location: agentLocation(
              AgentView.conversation,
              conversation: _convId,
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      await tester.tap(find.byTooltip('编辑'));
      await tester.pumpAndSettle();

      // Banner + side-effect notice (due to created schedule), and send label is '发送' (not '排队发送').
      expect(
        find.byKey(const ValueKey('agent-composer-replace-banner')),
        findsOneWidget,
      );
      expect(
        find.byKey(const ValueKey('agent-composer-replace-side-effect-notice')),
        findsOneWidget,
      );
      expect(find.byTooltip('发送'), findsOneWidget);

      final composerField = find.byType(TextField).last;
      await tester.enterText(composerField, '尚未提交的修改稿');
      await tester.pump();

      // Another tab supersedes task 1 while user is editing it.
      api.emitSse({
        'schemaVersion': 2,
        'eventId': 'ev-remote-2',
        'conversationId': _convId,
        'taskId': _task1Id,
        'sequence': 2,
        'kind': 'task',
        'payload': {
          'task': _taskJson(
            id: _task1Id,
            goal: '每天提醒我写日报',
            status: 'cancelled',
            triggerMessageId: _msg1Id,
            supersededByTaskId: _task2Id,
          ),
        },
      });
      await tester.pumpAndSettle();

      expect(
        find.byKey(const ValueKey('agent-composer-replace-banner')),
        findsNothing,
      );
      expect(
        tester.widget<TextField>(composerField).controller?.text,
        '尚未提交的修改稿',
      );
    });
  });
}
