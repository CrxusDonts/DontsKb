import 'dart:async';
import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:dontskb_client/data/api_client.dart';
import 'package:dontskb_client/features/agent/agent_controller.dart';
import 'package:dontskb_client/features/agent/agent_transcript.dart';
import 'package:dontskb_client/features/agent/agent_protocol.dart';
import 'package:dontskb_client/features/agent/agent_submission_store.dart';
import 'package:dontskb_client/features/agent/agent_goal_operation.dart';
import 'package:dontskb_client/features/agent/agent_workflow.dart';

class FakeApi extends ApiClient {
  FakeApi() : super(origin: Uri.parse('http://localhost'));
  final calls = <String>[];
  final queries = <Map<String, dynamic>?>[];
  Object? lastBody;
  String? lastPath;
  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    calls.add(path);
    queries.add(query);
    if (path.endsWith('/snapshot')) {
      return {
        'conversation': {'id': 'c'},
        'messages': const [],
        'references': const [],
        'sequence': 0,
        'tasks': const [],
      };
    }
    if (path.endsWith('/references')) {
      return [
        {
          'ref': {
            'refType': 'output',
            'sourceTaskId': 't1',
            'outputId': 'o1',
            'version': 2,
          },
          'title': '访谈整理.md',
          'versionLabel': 'v2',
          'goalRevision': 1,
        },
      ];
    }
    if (path.endsWith('/model-providers')) {
      return {'revision': 4, 'items': <Object>[]};
    }
    if (path.endsWith('/model-profiles')) {
      return {
        'revision': 4,
        'items': [
          {
            'id': 'p',
            'enabled': true,
            'archived': false,
            'revision': 2,
            'configurationVersionId': 'v',
          },
        ],
      };
    }
    if (path.endsWith('/model')) return {'revision': 3, 'selection': null};
    if (path.endsWith('/proposals/p')) {
      return {
        'proposal': {
          'id': 'p',
          'digest': 'd',
          'status': 'applied',
          'receipt': {'targetId': 'doc'},
        },
      };
    }
    return null;
  }

  @override
  Stream<List<int>> stream(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) => const Stream.empty();
  @override
  Future<Object?> put(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    calls.add(path);
    lastPath = path;
    lastBody = data;
    return {'revision': 4, 'selection': (data as Map)['selection']};
  }

  @override
  Future<Object?> post(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    calls.add(path);
    lastPath = path;
    lastBody = data;
    throw const ApiException(message: 'offline');
  }
}

class FirstSendApi extends FakeApi {
  final creates = <Map<String, dynamic>>[];
  final messages = <Map<String, dynamic>>[];
  bool loseCreate = true;
  bool loseMessage = false;

  @override
  Future<Object?> post(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    final body = Map<String, dynamic>.from(data as Map);
    if (path == '/api/v1/agent/conversations') {
      creates.add(body);
      if (loseCreate) throw const ApiException(message: 'create receipt lost');
      return {'id': 'c'};
    }
    expect(path, '/api/v1/agent/conversations/c/messages');
    messages.add(body);
    if (loseMessage) throw const ApiException(message: 'message receipt lost');
    return {
      'userMessage': {
        'id': 'message',
        'role': 'user',
        'content': body['content'],
      },
    };
  }
}

class QueueActionApi extends FakeApi {
  final requests = <Map<String, dynamic>>[];
  bool loseReply = true;
  bool reject = false;
  bool hasRunningTask = true;
  bool startSourceOnWithdraw = false;
  static const running = {
    'id': 'running',
    'goalRevision': 1,
    'status': 'running',
  };
  static const source = {
    'id': 'source',
    'goalRevision': 2,
    'status': 'queued',
    'canManageQueuedTask': true,
    'canApplyQueuedText': true,
  };
  Map<String, dynamic>? receipt;

  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async => path.endsWith('/snapshot')
      ? {
          'conversation': {'id': 'c'},
          'sequence': receipt == null ? 0 : 1,
          'tasks': [if (hasRunningTask) running, receipt ?? source],
        }
      : super.get(path, query: query, cancelToken: cancelToken);

  @override
  Future<Object?> post(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    expect(path, '/api/v1/agent/tasks/source/queue-action');
    final body = Map<String, dynamic>.from(data as Map);
    requests.add(body);
    if (startSourceOnWithdraw) {
      receipt = {...source, 'status': 'running', 'canManageQueuedTask': false};
      throw const ApiException(
        message: 'task already running',
        statusCode: 409,
      );
    }
    if (reject) {
      throw const ApiException(message: 'revision conflict', statusCode: 409);
    }
    receipt ??= {
      ...source,
      'status': 'cancelled',
      'queueDisposition': body['action'] == 'apply' ? 'applied' : 'removed',
    };
    if (loseReply) throw const ApiException(message: 'offline');
    return receipt;
  }
}

class RejectedTaskApi extends FakeApi {
  RejectedTaskApi({this.code = 'revision_conflict'});

  final String code;

  @override
  Future<Object?> post(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    lastPath = path;
    lastBody = data;
    throw ApiException(
      message: 'revision changed',
      statusCode: 409,
      code: code,
    );
  }
}

class DefaultModelAdmissionApi extends FakeApi {
  DefaultModelAdmissionApi(this.defaultBoundRevision);

  final int defaultBoundRevision;
  final submittedRevisions = <Object?>[];
  final firstPosted = Completer<void>();
  final firstAdmission = Completer<void>();
  int revision = 0;
  int modelReadFailures = 0;
  void Function(Map body)? beforePost;

  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    if (path.endsWith('/model')) {
      if (modelReadFailures > 0) {
        modelReadFailures--;
        throw StateError('model read disconnected');
      }
      return revision == 0
          ? null
          : {
              'revision': revision,
              'selection': {'profileId': 'p'},
            };
    }
    return super.get(path, query: query, cancelToken: cancelToken);
  }

  @override
  Future<Object?> post(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    lastPath = path;
    lastBody = data;
    final payload = data as Map;
    beforePost?.call(payload);
    final expected = payload['expectedSelectionRevision'];
    submittedRevisions.add(expected);
    if (expected != revision) {
      throw const ApiException(
        message: '会话模型修订已变化',
        code: 'revision_conflict',
        statusCode: 409,
      );
    }
    if (revision == 0) {
      firstPosted.complete();
      await firstAdmission.future;
      revision = defaultBoundRevision;
    }
    final taskId = 'task-${submittedRevisions.length}';
    return {
      'resolution': 'task_created',
      'userMessage': {
        'id': 'msg-${submittedRevisions.length}',
        'conversationId': 'c',
        'role': 'user',
        'kind': 'user_input',
        'content': data['content'],
        'linkedTaskId': taskId,
        'references': const [],
        'createdAt': '2026-11-24T10:00:00Z',
      },
      'assistantMessage': null,
      'task': {'id': taskId, 'conversationId': 'c', 'goalRevision': 1},
      'sequence': submittedRevisions.length,
    };
  }
}

class UnifiedMessageApi extends FakeApi {
  final List<({String path, Map<String, dynamic> body})> posts = [];
  List<Map<String, dynamic>> snapshotTasks = [
    {
      'id': 't-active',
      'conversationId': 'c',
      'goalRevision': 2,
      'status': 'running',
    },
    {
      'id': 't-blocked',
      'conversationId': 'c',
      'goalRevision': 3,
      'status': 'blocked',
    },
  ];

  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    if (path.endsWith('/snapshot')) {
      return {
        'conversation': {'id': 'c'},
        'messages': const [],
        'references': const [],
        'sequence': 1,
        'tasks': snapshotTasks,
      };
    }
    return super.get(path, query: query, cancelToken: cancelToken);
  }

  @override
  Future<Object?> post(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    final body = data is Map
        ? Map<String, dynamic>.from(data)
        : <String, dynamic>{};
    posts.add((path: path, body: body));
    final action = body['action'];
    if (action == 'status_query' || body['content'] == '到哪了') {
      return {
        'resolution': 'replied',
        'userMessage': {
          'id': 'u-status',
          'conversationId': 'c',
          'role': 'user',
          'kind': 'user_input',
          'content': body['content'] ?? '查询当前进展',
          'linkedTaskId': null,
          'references': const [],
          'createdAt': '2026-11-24T10:01:00Z',
        },
        'assistantMessage': {
          'id': 'a-status',
          'conversationId': 'c',
          'role': 'assistant',
          'kind': 'status_reply',
          'content': '当前任务仍在执行中，已完成前两份访谈读取。',
          'linkedTaskId': null,
          'references': const [],
          'createdAt': '2026-11-24T10:01:00Z',
        },
        'task': null,
        'sequence': 2,
      };
    }
    if (action == 'steer') {
      snapshotTasks = [
        {
          'id': 't-active',
          'conversationId': 'c',
          'goalRevision': 3,
          'status': 'running',
        },
        ...snapshotTasks.skip(1),
      ];
      return {
        'resolution': 'task_steered',
        'userMessage': {
          'id': 'u-steer',
          'conversationId': 'c',
          'role': 'user',
          'kind': 'user_input',
          'content': body['content'],
          'linkedTaskId': 't-active',
          'references': const [],
          'createdAt': '2026-11-24T10:02:00Z',
        },
        'assistantMessage': null,
        'task': {'id': 't-active', 'conversationId': 'c', 'goalRevision': 3},
        'sequence': 3,
      };
    }
    if (action == 'resume') {
      return {
        'resolution': 'task_resumed',
        'userMessage': {
          'id': 'u-resume',
          'conversationId': 'c',
          'role': 'user',
          'kind': 'user_input',
          'content': '继续执行',
          'linkedTaskId': 't-blocked',
          'references': const [],
          'createdAt': '2026-11-24T10:03:00Z',
        },
        'assistantMessage': null,
        'task': {'id': 't-blocked', 'conversationId': 'c', 'goalRevision': 3},
        'sequence': 4,
      };
    }
    return {
      'resolution': 'task_created',
      'userMessage': {
        'id': 'u-new',
        'conversationId': 'c',
        'role': 'user',
        'kind': 'user_input',
        'content': body['content'],
        'linkedTaskId': 't-new',
        'references': const [],
        'createdAt': '2026-11-24T10:04:00Z',
      },
      'assistantMessage': null,
      'task': {'id': 't-new', 'conversationId': 'c', 'goalRevision': 1},
      'sequence': 5,
    };
  }
}

class DelayedMessageApi extends FakeApi {
  final gate = Completer<Object?>();
  @override
  Future<Object?> post(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) {
    lastBody = data;
    return gate.future;
  }
}

class OrderedMessageApi extends FakeApi {
  final sent = <Map<String, dynamic>>[];
  final gates = <Completer<Object?>>[];
  @override
  Future<Object?> post(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) {
    sent.add(Map<String, dynamic>.from(data as Map));
    final gate = Completer<Object?>();
    gates.add(gate);
    return gate.future;
  }

  void accept(int index) {
    final body = sent[index];
    gates[index].complete({
      'resolution': 'task_created',
      'userMessage': {
        'id': 'server-$index',
        'operationId': body['operationId'],
        'conversationId': 'c',
        'role': 'user',
        'kind': 'user_input',
        'content': body['content'],
        'linkedTaskId': 'task-$index',
      },
      'task': {'id': 'task-$index', 'conversationId': 'c', 'goalRevision': 1},
    });
  }
}

class MemorySubmissionStore implements AgentSubmissionStore {
  final records = <String, Map<String, dynamic>>{};
  String key(
    String origin,
    String owner,
    String conversation,
    String operation,
  ) => '$origin|$owner|$conversation|$operation';
  @override
  Future<void> write(
    String origin,
    String owner,
    String conversation,
    Map<String, dynamic> body,
  ) async {
    records[key(origin, owner, conversation, body['operationId'] as String)] =
        Map.of(body);
  }

  @override
  Future<List<Map<String, dynamic>>> list(
    String origin,
    String owner,
    String conversation,
  ) async {
    final prefix = '$origin|$owner|$conversation|';
    return records.entries
        .where((e) => e.key.startsWith(prefix))
        .map((e) => Map<String, dynamic>.of(e.value))
        .toList();
  }

  @override
  Future<void> remove(
    String origin,
    String owner,
    String conversation,
    String operationId,
  ) async {
    records.remove(key(origin, owner, conversation, operationId));
  }
}

class FailingSubmissionStore extends MemorySubmissionStore {
  @override
  Future<void> write(
    String origin,
    String owner,
    String conversation,
    Map<String, dynamic> body,
  ) async {
    throw StateError('unavailable');
  }
}

class RenameApi extends FakeApi {
  static const oldConversation = {
    'id': 'c1',
    'title': '文章草稿',
    'updatedAt': '2026-12-01T01:00:00Z',
  };
  static const renamedConversation = {
    'id': 'c1',
    'title': '文章定稿',
    'updatedAt': '2026-12-01T01:01:00Z',
  };
  static const otherConversation = {
    'id': 'c2',
    'title': '另一条对话',
    'updatedAt': '2026-12-01T01:00:00Z',
  };

  final rename = Completer<Object?>();
  final events = StreamController<List<int>>.broadcast();

  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    if (path.endsWith('/conversations')) {
      return [
        // Serve the old summary even after acknowledging a rename, as can
        // happen when a read and the rename overlap.
        oldConversation,
        otherConversation,
      ];
    }
    if (path.endsWith('/snapshot')) {
      return {
        'conversation': path.contains('/c1/')
            ? oldConversation
            : otherConversation,
        'sequence': 1,
        'tasks': const [],
      };
    }
    return super.get(path, query: query, cancelToken: cancelToken);
  }

  @override
  Stream<List<int>> stream(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) => events.stream;

  @override
  Future<Object?> put(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) {
    lastPath = path;
    lastBody = data;
    return rename.future;
  }
}

class DelayedSnapshotApi extends FakeApi {
  bool first = true;
  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    if (path.endsWith('/snapshot') && first) {
      first = false;
      throw const ApiException(message: 'snapshot unavailable');
    }
    return super.get(path, query: query, cancelToken: cancelToken);
  }
}

class TaskRetryApi extends RenameApi {
  final resumes = <Map<String, dynamic>>[];
  final gate = Completer<Object?>();
  @override
  Future<Object?> post(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    resumes.add(Map<String, dynamic>.from(data as Map));
    return resumes.length == 1
        ? gate.future
        : {
            'userMessage': {
              'id': 'ack',
              'role': 'user',
              'operationId': resumes.last['operationId'],
            },
          };
  }
}

void main() {
  test(
    'a failed conversation load retries its own snapshot without a selected ID',
    () async {
      final vm = AgentController(DelayedSnapshotApi());
      addTearDown(vm.dispose);
      await vm.select('c');
      expect(vm.id, isNull);
      await vm.loadList();
      final issue = vm.feedback.notices.single;
      expect(issue.message, contains('snapshot unavailable'));
      await issue.retry!();
      expect(vm.id, 'c');
      expect(vm.feedback.notices, isEmpty);
    },
  );

  test('task failure survives SSE and a list refresh; retry uses the original resume', () async {
    final api = TaskRetryApi();
    final vm = AgentController(api);
    addTearDown(() {
      vm.dispose();
      return api.events.close();
    });
    await vm.select('c1');
    final task = {'id': 't', 'goalRevision': 1};
    final first = vm.resumeTask(task);
    await vm.resumeTask(task);
    expect(api.resumes, hasLength(1));
    api.gate.completeError(const ApiException(message: 'lost receipt'));
    await first;
    await vm.loadList();
    api.events.add(
      utf8.encode(
        'data: ${jsonEncode({
          'schemaVersion': 2,
          'eventId': 'e2',
          'sequence': 2,
          'kind': 'message',
          'conversationId': 'c1',
          'payload': {
            'message': {'id': 'm', 'role': 'assistant', 'content': '已更新'},
          },
        })}\n\n',
      ),
    );
    await Future<void>.delayed(Duration.zero);
    expect(vm.snapshot!.sequence, 2);
    final issue = vm.taskRequests.failuresFor('t').single;
    expect(issue.message, contains('lost receipt'));
    expect(vm.feedback.notices, isEmpty);
    await issue.retry!();
    expect(api.resumes, hasLength(2));
    expect(api.resumes.last, api.resumes.first);
    expect(vm.snapshot!.messages.last['id'], 'ack');
    expect(vm.taskRequests.failuresFor('t'), isEmpty);
  });

  test('a late task failure after switching conversations stays out of the new page', () async {
    final api = TaskRetryApi();
    final vm = AgentController(api);
    addTearDown(() {
      vm.dispose();
      return api.events.close();
    });
    await vm.select('c1');
    final first = vm.resumeTask({'id': 't', 'goalRevision': 1});
    await vm.select('c2');
    api.gate.completeError(const ApiException(message: 'old conversation'));
    await first;
    expect(vm.id, 'c2');
    expect(vm.error, isNull);
  });

  test('interrupted prose stays a process note until an authoritative answer arrives', () {
    final task = <String, dynamic>{
      'id': 'task',
      'status': 'blocked',
      'currentMessageId': 'partial',
      'currentText': '未完成的一句',
      'closedMessages': [
        {'id': 'intro', 'text': '前言'},
      ],
    };
    List<AgentStreamAssistant> prose() =>
        agentTranscript(AgentSnapshot({'id': 'c'}, [task], 1))
            .expand(
              (entry) => switch (entry) {
                AgentStreamAssistant() => [entry],
                AgentRunTurn(:final interim, :final answer) => [
                  ...interim,
                  ?answer,
                ],
                _ => <AgentStreamAssistant>[],
              },
            )
            .toList();
    expect(prose().map((entry) => entry.text), ['前言', '未完成的一句']);
    expect(prose().every((entry) => entry.isProcessNote), isTrue);
    task['status'] = 'completed';
    task['answer'] = '核实后的答复';
    expect(
      prose().where((entry) => !entry.isProcessNote).single.text,
      '核实后的答复',
    );
    task['currentText'] = task['answer'];
    expect(
      prose().where((entry) => entry.text == task['answer']).single.id,
      'msg:partial',
    );
  });

  test('an in-flight rename updates only its original conversation', () async {
    final api = RenameApi();
    final controller = AgentController(api);
    addTearDown(() {
      controller.dispose();
      return api.events.close();
    });

    await controller.loadList();
    await controller.select('c1');
    final rename = controller.renameConversation('c1', '文章定稿');
    expect(api.lastPath, '/api/v1/agent/conversations/c1/title');
    expect(api.lastBody, {'title': '文章定稿'});
    await controller.select('c2');
    api.rename.complete(RenameApi.renamedConversation);
    await rename;

    expect(controller.snapshot?.conversation['title'], '另一条对话');
    expect(controller.conversations.first['title'], '文章定稿');
    await controller.loadList();
    expect(controller.conversations.first['title'], '文章定稿');
    await controller.select('c1');
    expect(controller.snapshot?.conversation['title'], '文章定稿');
    expect(controller.snapshot?.sequence, 1);
  });

  test(
    'first send stores before network and restores both operation IDs',
    () async {
      final store = MemorySubmissionStore();
      final api = FirstSendApi();
      final first = AgentController(
        api,
        goalOwner: () => 'alice',
        submissionStore: store,
      );
      await first.restoreFirstSubmission();
      expect(
        await first.submit(
          '首条需要重试',
          createConversation: true,
          initialModelSelection: {'profileId': 'profile'},
          inputAssetIds: ['attachment'],
          onQueued: (id) {
            expect(store.records.values.single['operationId'], id);
            expect(api.creates, isEmpty);
          },
        ),
        isFalse,
      );
      expect(first.hasUncreatedSubmission, isTrue);
      expect(first.uncreatedMessage?['content'], '首条需要重试');
      final stored = Map.of(store.records.values.single);
      expect(api.creates.single, stored['_localCreate']);
      expect(api.messages, isEmpty);
      expect(
        first.streamSnapshot!.messages.single['operationId'],
        stored['operationId'],
      );
      await first.select('c');
      expect(first.streamSnapshot!.messages, isEmpty);
      first.dispose();

      final other = AgentController(
        api,
        goalOwner: () => 'bob',
        submissionStore: store,
      );
      await other.restoreFirstSubmission();
      expect(other.hasUncreatedSubmission, isFalse);
      other.dispose();

      api.loseCreate = false;
      api.loseMessage = true;
      final recovered = AgentController(
        api,
        goalOwner: () => 'alice',
        submissionStore: store,
      );
      await recovered.restoreFirstSubmission();
      expect(recovered.id, isNull);
      expect(recovered.uncreatedMessage?['content'], '首条需要重试');
      expect(await recovered.retryPendingSubmission(), isFalse);
      expect(api.creates, [api.creates.first, api.creates.first]);
      expect(api.messages.single['operationId'], stored['operationId']);
      expect(api.messages.single['executionInputs'], {
        'inputAssetIds': ['attachment'],
      });
      expect(api.messages.single, isNot(contains('_localCreate')));
      expect(recovered.hasUnresolvedSubmission, isTrue);
      recovered.dispose();

      api.loseMessage = false;
      final retried = AgentController(
        api,
        goalOwner: () => 'alice',
        submissionStore: store,
      );
      addTearDown(retried.dispose);
      await retried.restoreFirstSubmission();
      expect(await retried.retryPendingSubmission(), isTrue);
      expect(api.creates.last, api.creates.first);
      expect(api.messages.last, api.messages.first);
      expect(store.records, isEmpty);
    },
  );

  test('first send does not consume draft or create remotely if private storage fails', () async {
    final api = FirstSendApi();
    final controller = AgentController(
      api,
      goalOwner: () => 'alice',
      submissionStore: FailingSubmissionStore(),
    );
    addTearDown(controller.dispose);
    var consumed = false;
    expect(
      await controller.submit(
        '保留草稿',
        createConversation: true,
        onQueued: (_) => consumed = true,
      ),
      isFalse,
    );
    expect(consumed, isFalse);
    expect(api.creates, isEmpty);
    expect(api.messages, isEmpty);
    expect(controller.error, contains('无法保存'));
  });

  test(
    'queue actions retry the frozen operation and hide acknowledged source',
    () async {
      final api = QueueActionApi();
      final vm = AgentController(api);
      addTearDown(vm.dispose);
      await vm.select('c');
      final source = agentGoalTarget(QueueActionApi.source)!;
      final target = vm.runningQueueTarget;

      await vm.changeQueuedTask(source, AgentQueueAction.apply, target: target);
      expect(vm.pendingQueueAction(source.taskId), isNotNull);
      expect(vm.error, contains('尚未确认'));
      await vm.changeQueuedTask(source, AgentQueueAction.withdraw);
      expect(api.requests, hasLength(1));

      api.loseReply = false;
      await vm.changeQueuedTask(source, AgentQueueAction.apply, target: target);
      expect(api.requests, hasLength(2));
      expect(api.requests.last, api.requests.first);
      expect(api.requests.last, containsPair('goalRevision', 2));
      expect(api.requests.last, containsPair('targetTaskId', 'running'));
      expect(api.requests.last, containsPair('targetGoalRevision', 1));
      expect(vm.pendingQueueAction(source.taskId), isNull);
      expect(agentWaitingQueue(vm.snapshot!.tasks), isEmpty);
      expect(
        agentTranscript(vm.snapshot!).map((entry) => entry.id),
        isNot(contains('goal:source')),
      );
    },
  );

  test(
    'a queue action conflict clears the retry and preserves the source',
    () async {
      final api = QueueActionApi()..reject = true;
      final vm = AgentController(api);
      addTearDown(vm.dispose);
      await vm.select('c');
      final source = agentGoalTarget(QueueActionApi.source)!;
      await vm.changeQueuedTask(source, AgentQueueAction.withdraw);
      expect(api.requests.single, containsPair('action', 'withdraw'));
      expect(api.requests.single, isNot(contains('targetTaskId')));
      expect(vm.pendingQueueAction(source.taskId), isNull);
      expect(vm.error, contains('未受理'));
      expect(agentWaitingQueue(vm.snapshot!.tasks).single['id'], 'source');
    },
  );

  test('first queued task retries versioned withdrawal through the cancel entry point', () async {
    final api = QueueActionApi()..hasRunningTask = false;
    final vm = AgentController(api);
    addTearDown(vm.dispose);
    await vm.select('c');

    final launching = agentLaunchingTask(vm.snapshot!.tasks)!;
    expect(agentWaitingQueue(vm.snapshot!.tasks), isEmpty);
    await vm.cancelTask(launching);
    expect(api.requests.single, containsPair('action', 'withdraw'));
    expect(api.requests.single, containsPair('goalRevision', 2));
    expect(vm.pendingQueueAction('source'), isNotNull);
    expect(vm.error, contains('尚未确认'));

    api.loseReply = false;
    await vm.cancelTask(launching);
    expect(api.requests, hasLength(2));
    expect(api.requests.last, api.requests.first);
    expect(vm.pendingQueueAction('source'), isNull);
    expect(vm.snapshot!.tasks.single['queueDisposition'], 'removed');
  });

  test(
    'withdrawing just as the first task starts never falls back to stop',
    () async {
      final api = QueueActionApi()
        ..hasRunningTask = false
        ..startSourceOnWithdraw = true;
      final vm = AgentController(api);
      addTearDown(vm.dispose);
      await vm.select('c');

      await vm.cancelTask(agentLaunchingTask(vm.snapshot!.tasks)!);
      expect(api.requests, hasLength(1));
      expect(api.requests.single, containsPair('action', 'withdraw'));
      expect(vm.error, contains('任务是否已开始'));
      expect(vm.snapshot!.tasks.single['status'], 'running');
    },
  );

  test(
    'explicitly stopping a running task still uses the cancel endpoint',
    () async {
      final api = FakeApi();
      final vm = AgentController(api);
      addTearDown(vm.dispose);
      await vm.cancelTask(QueueActionApi.running);
      expect(api.lastPath, '/api/v1/agent/tasks/running/cancel');
    },
  );

  test('queue projection respects FIFO and preserves first launch and local outbox', () {
    Map<String, dynamic> task(
      String id,
      String status, {
      bool ordinary = true,
    }) => {
      'id': id,
      'status': status,
      'goal': id,
      'createdAt': '2026-12-01T10:00:00Z',
      'triggerMessageId': 'msg-$id',
      'canManageQueuedTask': ordinary,
    };
    final removed = {
      ...task('removed', 'cancelled'),
      'queueDisposition': 'removed',
    };
    final applied = {
      ...task('applied', 'cancelled'),
      'queueDisposition': 'applied',
    };
    final queued = [
      task('b', 'queued'),
      task('a', 'queued'),
      task('c', 'queued', ordinary: false),
    ];
    expect(agentLaunchingTask(queued)?['id'], 'a');
    expect(agentWaitingQueue(queued).map((item) => item['id']), ['b']);

    final tasks = [
      task('active', 'waiting_confirmation'),
      ...queued,
      removed,
      applied,
    ];
    expect(agentWaitingQueue(tasks).map((item) => item['id']), ['a', 'b']);
    final snapshot = AgentSnapshot(
      {'id': 'c'},
      tasks,
      7,
      messages: [
        for (final t in tasks)
          {'id': t['triggerMessageId'], 'role': 'user', 'content': t['goal']},
        {
          'id': 'outbox',
          'role': 'user',
          'content': '本地待发',
          '_localPending': true,
        },
      ],
    );
    expect(
      agentTranscript(snapshot)
          .whereType<AgentStreamGoal>()
          .map((entry) => entry.text),
      unorderedEquals(['active', 'c', '本地待发']),
    );
  });

  test('rejected old account response retains its saved intent after account switch', () async {
    final store = MemorySubmissionStore();
    final api = DelayedMessageApi();
    var owner = 'owner-a';
    final vm = AgentController(
      api,
      goalOwner: () => owner,
      submissionStore: store,
    );
    await vm.select('c');
    final sending = vm.submit('旧账号草稿');
    await Future<void>.delayed(Duration.zero);
    expect(store.records, hasLength(1));
    owner = 'owner-b';
    api.gate.completeError(
      const ApiException(
        message: 'rejected',
        statusCode: 409,
        code: 'revision_conflict',
      ),
    );
    expect(await sending, isFalse);
    expect(store.records, hasLength(1));
    vm.dispose();
  });

  test('storage failure does not clear or send a draft', () async {
    final api = OrderedMessageApi();
    final vm = AgentController(
      api,
      goalOwner: () => 'owner',
      submissionStore: FailingSubmissionStore(),
    );
    await vm.select('c');
    var cleared = false;
    expect(await vm.submit('保留草稿', onQueued: (_) => cleared = true), isFalse);
    expect(cleared, isFalse);
    expect(api.sent, isEmpty);
    expect(vm.error, contains('保留在输入框'));
    vm.dispose();
  });

  test(
    'unsent queue survives controller restart and stays scoped to owner',
    () async {
      final store = MemorySubmissionStore();
      final api = OrderedMessageApi();
      final first = AgentController(
        api,
        goalOwner: () => 'owner-a',
        submissionStore: store,
      );
      await first.select('c');
      final sending = first.submit('第一条');
      await Future<void>.delayed(Duration.zero);
      const source = {
        'refType': 'output',
        'sourceTaskId': 'source-task',
        'outputId': 'output-id',
        'version': 2,
        'sha256':
            '5bf9bea31a36ea7b1b5f88fb51fcb48d3bb585942e173c09ff8bab0e64f05fa2',
        'relativePath': 'outputs/_preview.png',
      };
      const target = {'kind': 'insert', 'documentId': 'd', 'baseRevision': 7};
      unawaited(
        first.submit(
          '第二条',
          contextRefs: [source],
          documentDraft: const AgentDocumentDraft.insert('d', 7),
          documentId: 'd',
          documentIds: ['other'],
          skillIds: ['s'],
          inputAssetIds: ['asset'],
        ),
      );
      await Future<void>.delayed(Duration.zero);
      expect(store.records, hasLength(2));
      final queued = store.records.values.singleWhere(
        (record) => record['content'] == '第二条',
      );
      expect(queued['documentDraft'], target);
      expect(queued['contextRefs'], [
        source,
        {'refType': 'document', 'documentId': 'other', 'revision': 0},
      ]);
      final operation = api.sent.single['operationId'];
      first.dispose();
      api.gates.first.completeError(const ApiException(message: 'offline'));
      await sending;
      final other = AgentController(
        api,
        goalOwner: () => 'owner-b',
        submissionStore: store,
      );
      await other.select('c');
      expect(other.hasPendingTaskSubmission, isFalse);
      other.dispose();
      final restored = AgentController(
        api,
        goalOwner: () => 'owner-a',
        submissionStore: store,
      );
      await restored.select('c');
      expect(restored.snapshot!.messages.map((m) => m['content']), [
        '第一条',
        '第二条',
      ]);
      expect(restored.hasPendingTaskSubmission, isTrue);
      final retry = restored.retryPendingSubmission();
      expect(api.sent.last['operationId'], operation);
      api.accept(1);
      expect(await retry, isTrue);
      await Future<void>.delayed(Duration.zero);
      expect(api.sent.last['content'], '第二条');
      expect(api.sent.last['operationId'], queued['operationId']);
      expect(api.sent.last['documentDraft'], target);
      expect(api.sent.last['contextRefs'], queued['contextRefs']);
      expect(api.sent.last['skillIds'], ['s']);
      expect(api.sent.last['executionInputs'], {
        'inputAssetIds': ['asset'],
      });
      api.accept(2);
      await Future<void>.delayed(Duration.zero);
      expect(store.records, isEmpty);
      restored.dispose();
    },
  );

  test(
    'queued message waits for an unknown first response to be retried',
    () async {
      final api = OrderedMessageApi();
      final vm = AgentController(api);
      await vm.select('c');
      final first = vm.submit('第一条');
      final second = vm.submit('第二条');
      api.gates[0].completeError(const ApiException(message: 'offline'));
      expect(await first, isFalse);
      expect(api.sent, hasLength(1));
      expect(vm.hasPendingTaskSubmission, isTrue);
      final retry = vm.retryPendingSubmission();
      expect(api.sent, hasLength(2));
      expect(api.sent[1]['operationId'], api.sent[0]['operationId']);
      api.accept(1);
      expect(await retry, isTrue);
      await Future<void>.delayed(Duration.zero);
      expect(api.sent, hasLength(3));
      expect(api.sent[2]['content'], '第二条');
      api.accept(2);
      expect(await second, isTrue);
      vm.dispose();
    },
  );

  test(
    'multiple messages enter the timeline immediately and send in order',
    () async {
      final api = OrderedMessageApi();
      final vm = AgentController(api);
      await vm.select('c');
      final first = vm.submit('第一条', skillIds: ['skill-a']);
      final second = vm.submit(
        '第二条',
        skillIds: ['skill-b'],
        inputAssetIds: ['asset-b'],
      );
      expect(api.sent, hasLength(1));
      expect(vm.snapshot!.messages.map((m) => m['content']), ['第一条', '第二条']);
      api.accept(0);
      expect(await first, isTrue);
      await Future<void>.delayed(Duration.zero);
      expect(api.sent, hasLength(2));
      expect(api.sent[1]['content'], '第二条');
      expect(api.sent[1]['skillIds'], ['skill-b']);
      expect(api.sent[1]['executionInputs'], {
        'inputAssetIds': ['asset-b'],
      });
      api.accept(1);
      expect(await second, isTrue);
      expect(vm.snapshot!.messages, hasLength(2));
      vm.dispose();
    },
  );

  test('submission shows one local message before receipt and reconciles operation id', () async {
    final api = DelayedMessageApi();
    final vm = AgentController(api);
    await vm.select('c');
    final pending = vm.submit('立刻看到');
    final body = Map<String, dynamic>.from(api.lastBody as Map);
    expect(vm.snapshot!.messages.single['content'], '立刻看到');
    expect(vm.snapshot!.messages.single['operationId'], body['operationId']);
    api.gate.complete({
      'resolution': 'task_created',
      'userMessage': {
        'id': 'server-id',
        'operationId': body['operationId'],
        'conversationId': 'c',
        'role': 'user',
        'kind': 'user_input',
        'content': '立刻看到',
        'linkedTaskId': 'task-new',
        'references': [],
        'createdAt': '2026-11-26T01:00:00Z',
      },
      'task': {'id': 'task-new', 'conversationId': 'c', 'goalRevision': 1},
    });
    expect(await pending, isTrue);
    expect(vm.snapshot!.messages, hasLength(1));
    expect(vm.snapshot!.messages.single['id'], 'server-id');
    vm.dispose();
  });

  for (final revision in [1, 2]) {
    test(
      'queued submission confirms the first model binding at revision $revision',
      () async {
        final api = DefaultModelAdmissionApi(revision);
        final store = MemorySubmissionStore();
        final controller = AgentController(
          api,
          goalOwner: () => 'owner',
          submissionStore: store,
        );
        await controller.select('c');
        await controller.loadModels();

        final first = controller.submit('第一条任务');
        await api.firstPosted.future;
        expect(controller.canQueueSubmission, isTrue);
        final staged = Completer<String>();
        bool rejected = false;
        final second = controller.submit(
          '同一会话的第二条任务',
          onQueued: staged.complete,
          onRejected: () => rejected = true,
        );
        final operation = await staged.future;
        final recordKey = store.key(api.origin, 'owner', 'c', operation);
        final queued = store.records[recordKey]!;
        expect(queued['expectedSelectionRevision'], 0);
        expect(
          queued['_localDefaultModelParent'],
          (api.lastBody as Map)['operationId'],
        );
        expect(api.submittedRevisions, [0]);
        api.beforePost = (body) {
          expect(body['operationId'], operation);
          expect(store.records[recordKey]?['expectedSelectionRevision'], 1);
          expect(
            store.records[recordKey],
            isNot(contains('_localDefaultModelParent')),
          );
        };
        api.firstAdmission.complete();
        expect(await first, isTrue);
        expect(await second, revision == 1);
        expect(rejected, revision == 2);
        expect(api.submittedRevisions, revision == 1 ? [0, 1] : [0]);
        expect(controller.conversationModel?['revision'], revision);
        controller.dispose();
      },
    );
  }

  test(
    'keeps a queued model dependency when the authoritative model read fails',
    () async {
      final api = DefaultModelAdmissionApi(1);
      final store = MemorySubmissionStore();
      final controller = AgentController(
        api,
        goalOwner: () => 'owner',
        submissionStore: store,
      );
      await controller.select('c');
      await controller.loadModels();
      final first = controller.submit('第一条任务');
      await api.firstPosted.future;
      final staged = Completer<String>();
      final next = controller.submit('第二条任务', onQueued: staged.complete);
      final operation = await staged.future;
      final recordKey = store.key(api.origin, 'owner', 'c', operation);
      api.modelReadFailures = 2;
      api.firstAdmission.complete();
      expect(await first, isTrue);
      expect(await next, isFalse);
      expect(api.submittedRevisions, [0]);
      expect(store.records[recordKey], contains('_localDefaultModelParent'));
      expect(await controller.retryPendingSubmission(), isTrue);
      expect(api.submittedRevisions, [0, 1]);
      expect((api.lastBody as Map)['operationId'], operation);
      controller.dispose();
    },
  );

  test('unified /messages handles standalone status reply, steer, resume, targetRef, and /references search', () async {
    final api = UnifiedMessageApi();
    final vm = AgentController(api);
    await vm.select('c');
    await vm.loadModels();

    // 1. Explicit status_query merges reply without creating a task.
    String? createdTask;
    expect(
      await vm.submit(
        '到哪了',
        action: 'status_query',
        onAcceptedTask: (id) => createdTask = id,
      ),
      isTrue,
    );
    expect(createdTask, isNull);
    expect(api.posts.last.path, '/api/v1/agent/conversations/c/messages');
    expect(api.posts.last.body['action'], 'status_query');
    expect(api.posts.last.body['content'], '到哪了');
    expect(vm.snapshot!.messages.map((m) => m['id']), ['u-status', 'a-status']);

    // 2. Explicit steer routes through /conversations/c/messages with action: steer.
    final steerOutcome = await vm.changeGoal(AgentGoalKind.steer, (
      taskId: 't-active',
      revision: 2,
    ), '第三份先去掉');
    expect(steerOutcome, AgentGoalOutcome.acknowledged);
    expect(api.posts.last.path, '/api/v1/agent/conversations/c/messages');
    expect(api.posts.last.body['action'], 'steer');
    expect(api.posts.last.body['targetTaskId'], 't-active');
    expect(api.posts.last.body['expectedGoalRevision'], 2);
    expect(api.posts.last.body['content'], '第三份先去掉');

    // 3. Resume routes through /conversations/c/messages with action: resume.
    await vm.resumeTask({'id': 't-blocked', 'goalRevision': 3});
    expect(api.posts.last.path, '/api/v1/agent/conversations/c/messages');
    expect(api.posts.last.body['action'], 'resume');
    expect(api.posts.last.body['targetTaskId'], 't-blocked');
    expect(api.posts.last.body['expectedGoalRevision'], 3);

    // 4. Versioned targetRef + rework submission.
    const targetRef = {
      'refType': 'output',
      'sourceTaskId': 't-active',
      'outputId': 'o1',
      'version': 2,
    };
    expect(
      await vm.submit('缩短到 800 字', targetRef: targetRef, rework: true),
      isTrue,
    );
    expect(api.posts.last.body['targetRef'], targetRef);
    expect(api.posts.last.body['rework'], isTrue);

    // 5. Conversation references search.
    final refs = await vm.searchReferences(
      query: '访谈',
      type: 'output',
      limit: 20,
    );
    expect(refs.single['title'], '访谈整理.md');
    expect(api.calls.last, '/api/v1/agent/conversations/c/references');
    expect(api.queries.last, {'q': '访谈', 'type': 'output', 'limit': 20});

    vm.dispose();
  });

  test('workflow retries use exactly the frozen source and revision', () async {
    final api = FakeApi();
    final vm = AgentController(api);
    await vm.select('c');
    const source = OrganizeCapture('capture', 7, providedText: '用户补充的正文');
    expect(await vm.submit('整理', workflow: source), isFalse);
    final submitted = Map<String, dynamic>.from(api.lastBody as Map);
    expect(submitted['workflow'], {
      'type': 'organize_capture',
      'captureId': 'capture',
      'captureRevision': 7,
      'sourceMode': 'provided_text',
      'providedText': '用户补充的正文',
    });
    expect(submitted.containsKey('contextRefs'), isFalse);
    final submissions = api.calls.where((path) => path == api.lastPath);
    final callCount = submissions.length;
    expect(
      await vm.submit('整理', workflow: const OrganizeCapture('capture', 8)),
      isFalse,
    );
    expect(submissions.length, callCount);
    expect(await vm.submit('整理', workflow: source), isFalse);
    expect(api.lastBody, submitted);
    vm.dispose();
  });

  test('a diagram workflow cannot mix execution attachments', () async {
    final api = FakeApi();
    final vm = AgentController(api);
    await vm.select('c');
    const diagram = ReplaceArticleDiagram('article', 3, 'diagram');
    expect(
      await vm.submit('重画', workflow: diagram, inputAssetIds: ['asset']),
      isFalse,
    );
    expect(api.lastBody, isNull);
    expect(await vm.submit('重画', workflow: diagram), isFalse);
    expect((api.lastBody as Map)['workflow'], {
      'type': 'replace_article_diagram',
      'documentId': 'article',
      'baseRevision': 3,
      'blockId': 'diagram',
    });
    vm.dispose();
  });

  test('model selection sends catalog and selection revisions', () async {
    final api = FakeApi();
    final vm = AgentController(api);
    await vm.select('c');
    await vm.loadModels();
    await vm.chooseModel('p');
    expect((api.lastBody as Map)['baseSelectionRevision'], 3);
    expect(((api.lastBody as Map)['selection'] as Map)['catalogRevision'], 4);
    vm.dispose();
  });
  test(
    'submission retains typed contextRefs and original model revision on retry',
    () async {
      final api = FakeApi();
      final vm = AgentController(api);
      await vm.select('c');
      await vm.loadModels();
      await vm.submit(
        '问题',
        documentId: 'd',
        captureId: 'c1',
        documentIds: ['d', 'd2'],
        skillIds: ['skill'],
      );
      final first = Map<String, dynamic>.from(api.lastBody as Map);
      expect(first['content'], '问题');
      expect(first['action'], 'auto');
      expect(first['contextRefs'], [
        {'refType': 'document', 'documentId': 'd', 'revision': 0},
        {'refType': 'document', 'documentId': 'd2', 'revision': 0},
        {'refType': 'capture', 'captureId': 'c1', 'revision': 0},
      ]);
      expect(first['skillIds'], ['skill']);
      vm.conversationModel = {'revision': 99};
      await vm.submit(
        '问题',
        documentId: 'd',
        captureId: 'c1',
        documentIds: ['d', 'd2'],
        skillIds: ['skill'],
      );
      expect(api.lastBody, first);
      vm.dispose();
    },
  );
  test('historical target replaces its implicit page context', () async {
    final api = FakeApi();
    final vm = AgentController(api);
    await vm.select('c');
    const targetRef = {
      'refType': 'document',
      'documentId': 'doc',
      'revision': 1,
    };
    await vm.submit(
      '改第一版',
      targetRef: targetRef,
      documentId: 'doc',
      documentIds: ['other'],
    );
    final body = api.lastBody as Map;
    expect(body['targetRef'], targetRef);
    expect(body['contextRefs'], [
      {'refType': 'document', 'documentId': 'other', 'revision': 0},
    ]);
    vm.dispose();
  });
  test(
    'attachment IDs and original request are retained after unknown outcome',
    () async {
      final api = FakeApi();
      final vm = AgentController(api);
      await vm.select('c');
      await vm.loadModels();
      expect(await vm.submit('附件任务', inputAssetIds: ['asset-1']), isFalse);
      final first = Map<String, dynamic>.from(api.lastBody as Map);
      expect(first['executionInputs'], {
        'inputAssetIds': ['asset-1'],
      });
      expect(vm.hasUnresolvedSubmission, isTrue);
      expect(await vm.submit('附件任务', inputAssetIds: ['asset-2']), isFalse);
      expect(api.lastBody, first);
      expect(await vm.submit('附件任务', inputAssetIds: ['asset-1']), isFalse);
      expect(api.lastBody, first);
      vm.dispose();
    },
  );
  test('definite revision conflict releases frozen input', () async {
    final api = RejectedTaskApi();
    final vm = AgentController(api);
    await vm.select('c');
    await vm.loadModels();
    expect(await vm.submit('问题', inputAssetIds: ['asset']), isFalse);
    expect(vm.hasUnresolvedSubmission, isFalse);
    vm.dispose();
  });
  test('article revision conflict requests a new article selection', () async {
    final api = RejectedTaskApi(code: 'document_revision_conflict');
    final vm = AgentController(api);
    await vm.select('c');
    await vm.loadModels();
    final model = vm.conversationModel;
    expect(
      await vm.submit(
        '插入已选产物',
        documentDraft: const AgentDocumentDraft.insert('d', 7),
      ),
      isFalse,
    );
    expect(vm.hasPendingTaskSubmission, isFalse);
    expect(vm.error, isNull);
    final rejectedMessage = vm.snapshot!.messages.last;
    expect(rejectedMessage['_localStatus'], 'rejected');
    expect(rejectedMessage['_localErrorReason'], contains('目标文章已更新'));
    expect(vm.conversationModel, same(model));
    vm.dispose();
  });
  test('unknown approval is checked against authoritative receipt', () async {
    final api = FakeApi();
    final vm = AgentController(api);
    final proposal = {'id': 'p', 'digest': 'd', 'status': 'pending'};
    await vm.decide(proposal, 'confirm');
    expect(vm.hasPendingDecision('p'), isTrue);
    final result = await vm.checkDecision(proposal);
    expect((result['proposal'] as Map)['status'], 'applied');
    expect(vm.hasPendingDecision('p'), isFalse);
    expect(api.calls.any((path) => path.contains('/operations/')), isTrue);
    vm.dispose();
  });
  test(
    'dispose completes queued submissions with false without sending',
    () async {
      final api = OrderedMessageApi();
      final vm = AgentController(api);
      await vm.select('c');
      final first = vm.submit('第一条');
      await Future<void>.delayed(Duration.zero);
      final queued = vm.submit('第二条');
      await Future<void>.delayed(Duration.zero);
      expect(api.sent, hasLength(1));

      vm.dispose();
      expect(await queued, isFalse);
      expect(api.sent, hasLength(1));

      api.gates.first.completeError(const ApiException(message: 'offline'));
      expect(await first, isFalse);
    },
  );
}
