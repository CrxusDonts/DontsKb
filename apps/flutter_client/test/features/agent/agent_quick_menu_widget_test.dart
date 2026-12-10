import 'dart:async';
import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:flutter/gestures.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:shadcn_ui/shadcn_ui.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:dontskb_client/data/api_client.dart';
import 'package:dontskb_client/data/session.dart';
import 'package:dontskb_client/features/agent/agent_submission_store.dart';
import 'package:dontskb_client/features/agent/agent_composer_card.dart';
import 'package:dontskb_client/features/agent/agent_controller.dart';
import 'package:dontskb_client/features/agent/agent_execution_detail_view.dart';
import 'package:dontskb_client/features/agent/agent_excerpt.dart';
import 'package:dontskb_client/features/agent/agent_thread_view.dart';
import 'package:dontskb_client/features/agent/agent_proposal_artifact_report.dart';
import 'package:dontskb_client/features/agent/agent_proposal_review.dart';
import 'package:dontskb_client/features/agent/agent_screen.dart';
import 'package:dontskb_client/features/agent/agent_run_turn.dart';
import 'package:dontskb_client/features/agent/agent_task_execution.dart';
import 'package:dontskb_client/features/agent/agent_workflow.dart';
import 'package:dontskb_client/features/agent/agent_workspace.dart';
import 'package:dontskb_client/features/agent/agent_workspace_cache.dart';
import 'package:dontskb_client/features/documents/documents_screen.dart';
import 'package:dontskb_client/platform/editor_view.dart';
import 'package:dontskb_client/ui/core/ui_core.dart';

class _TestSubmissionStore implements AgentSubmissionStore {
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
  ) async => records.entries
      .where((entry) => entry.key.startsWith('$origin|$owner|$conversation|'))
      .map((entry) => Map<String, dynamic>.of(entry.value))
      .toList();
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

class QuickApi extends ApiClient {
  QuickApi({this.two = false, this.modelName})
    : super(origin: Uri.parse('http://localhost'));
  final bool two;
  final String? modelName;
  final events = StreamController<List<int>>.broadcast();
  int postCount = 0;
  final taskBodies = <Object?>[];
  final documentBodies = <Object?>[];
  bool loseFirstDocumentReply = false;
  int captureRevision = 3;
  @override
  Future<Object?> post(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    postCount++;
    if (path.endsWith('/conversations')) return {'id': 'c'};
    if (path.endsWith('/messages')) {
      taskBodies.add(data);
      final body = data is Map ? Map<String, dynamic>.from(data) : const {};
      final taskId = 'task-${taskBodies.length}';
      return {
        'resolution': 'task_created',
        'userMessage': {
          'id': 'u-${taskBodies.length}',
          'conversationId': path.split('/')[5],
          'role': 'user',
          'kind': 'user_input',
          'content': body['content'] ?? '',
          'linkedTaskId': taskId,
          'references': const [],
          'createdAt': '2026-11-24T10:00:00Z',
        },
        'assistantMessage': null,
        'task': {'id': taskId, 'goalRevision': 1},
        'sequence': taskBodies.length,
      };
    }
    if (path == '/api/v1/documents/markdown/preview') {
      return {
        'content': {
          'editor': {'type': 'doc', 'content': []},
        },
      };
    }
    if (path == '/api/v1/documents') {
      documentBodies.add(data);
      if (loseFirstDocumentReply && documentBodies.length == 1) {
        throw const ApiException(message: '连接断开');
      }
      return {'id': 'answer-doc'};
    }
    return {};
  }

  @override
  Stream<List<int>> stream(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) => events.stream;
  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    if (path == '/api/v1/document-tree') {
      return [
        for (var index = 0; index < 6; index++)
          {
            'id': 'tree-$index',
            'title': '页面树引用 $index',
            'parentId': null,
            'position': index,
          },
      ];
    }
    if (path == '/api/v1/captures/capture') {
      return {
        'id': 'capture',
        'revision': captureRevision,
        'kind': 'link',
        'rawText': 'https://example.invalid/article',
      };
    }
    if (path.endsWith('/conversations')) {
      return [
        {
          'id': 'c',
          'title': '测试会话',
          'updatedAt': DateTime.now().toUtc().toIso8601String(),
          'attention': [],
        },
        if (two)
          {
            'id': 'c2',
            'title': '第二会话',
            'updatedAt': DateTime.now().toUtc().toIso8601String(),
            'attention': [],
          },
      ];
    }
    if (path.endsWith('/snapshot')) {
      return {
        'conversation': {'id': path.split('/')[5], 'title': '会话'},
        'sequence': 0,
        'tasks': [],
      };
    }
    if (path.endsWith('/model-providers')) {
      return {'revision': 1, 'items': <Object>[]};
    }
    if (path.endsWith('/model-profiles')) {
      return {
        'revision': 1,
        'items': [
          if (modelName case final name?)
            {
              'id': 'narrow-model',
              'name': name,
              'enabled': true,
              'archived': false,
            },
        ],
      };
    }
    if (path.endsWith('/model')) {
      return modelName == null
          ? null
          : {
              'selection': {'profileId': 'narrow-model'},
            };
    }
    if (path.endsWith('/context-documents')) {
      return [
        {'id': 'd', 'title': '页面甲', 'snippet': '摘要'},
      ];
    }
    if (path.endsWith('/captures')) {
      return {
        'items': [
          {'id': 'capture', 'displayTitle': '收集乙', 'rawText': '内容'},
        ],
        'nextCursor': null,
      };
    }
    if (path.endsWith('/skills')) {
      return [
        {
          'id': 'skill',
          'name': 'write-skill',
          'description': '写作技能',
          'enabled': true,
        },
      ];
    }
    return [];
  }
}

class MaterialPageApi extends QuickApi {
  MaterialPageApi({this.withSandbox = false});

  final bool withSandbox;
  final offsets = <int>[];
  Completer<void>? firstReadGate;
  CancelToken? firstReadToken;
  bool failInitial = false;
  bool returnChangedVersion = true;
  bool includeCard = true;

  final material = {
    'id': 'm',
    'title': '查询来源',
    'documentId': null,
    'captureId': null,
    'externalSource': 'tavily',
    'revision': 2,
    'sha256': 'original-hash',
    'characters': 8,
    'readCharacters': 4,
    'byteSize': 24,
  };

  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    if (path.endsWith('/snapshot')) {
      return {
        'conversation': {'id': 'c', 'title': '测试会话'},
        'sequence': 0,
        'tasks': [
          {
            'id': 'research-task',
            'goal': '查找来源',
            'status': 'completed',
            'goalRevision': 1,
            if (withSandbox) 'sandbox': {'status': 'ready'},
            'materials': [material],
            'usedSources': [
              {'sourceTaskId': 'research-task', 'material': material},
            ],
          },
        ],
      };
    }
    if (path == '/api/v1/agent/tasks/research-task/workspace') {
      return {'taskId': 'research-task', 'goalRevision': 1};
    }
    if (path == '/api/v1/agent/tasks/research-task/materials/m') {
      final offset = query!['offset'] as int;
      offsets.add(offset);
      if (offset == 0) {
        firstReadToken = cancelToken;
        await firstReadGate?.future;
        if (failInitial) throw const ApiException(message: '连接断开');
      }
      return {
        'material': {
          ...material,
          if (offset == 4 && returnChangedVersion) 'sha256': 'changed-hash',
        },
        'offset': offset,
        'text': offset == 0 ? '第一页。' : '第二页。',
        if (offset == 0) 'nextOffset': 4,
        if (offset == 0 && includeCard)
          'card': {
            'kind': 'web_search',
            'subtitle': '搜索 · 2 个来源',
            'summary': '搜索结果摘要',
            'url': 'https://example.invalid/search',
            'items': [
              {
                'title': '资料站一',
                'domain': 'example.invalid',
                'snippet': '第一条来源的摘要',
                'url': 'https://example.invalid/result',
              },
              {'title': '另一个条目', 'url': 'file:///private/path'},
            ],
          },
      };
    }
    return super.get(path, query: query, cancelToken: cancelToken);
  }
}

class _MaterialSessionStore implements SessionStore {
  String? token = 'original-test-bearer';

  @override
  Future<String?> read(String origin) async => token;

  @override
  Future<void> write(String origin, String value) async => token = value;

  @override
  Future<void> delete(String origin) async => token = null;
}

class _GoalActionApi extends QuickApi {
  final writes = <({String method, String path, Map<String, dynamic> body})>[];
  bool loseReply = false, reject = false;
  String runningStatus = 'running';
  int runningRevision = 3, queuedRevision = 7;
  String queuedGoal = '原排队目标';

  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    if (path.endsWith('/snapshot')) {
      return {
        'conversation': {'id': 'c', 'title': '测试会话'},
        'sequence': 0,
        'tasks': [
          {
            'id': 'a',
            'goal': '正在执行',
            'status': runningStatus,
            'goalRevision': runningRevision,
          },
          {
            'id': 'q',
            'goal': queuedGoal,
            'status': 'queued',
            'goalRevision': queuedRevision,
          },
          {
            'id': 'w',
            'goal': '专用任务',
            'status': 'queued',
            'goalRevision': 1,
            'workflow': {'type': 'organize_capture'},
          },
        ],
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
    if (path.endsWith('/messages') &&
        data is Map &&
        data['action'] == 'steer') {
      return _write('POST', path, data);
    }
    return super.post(path, data: data, query: query, cancelToken: cancelToken);
  }

  @override
  Future<Object?> patch(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async => _write('PATCH', path, data);

  Object _write(String method, String path, Object? data) {
    final body = Map<String, dynamic>.from(data as Map);
    final replay = writes.any(
      (write) => write.body['operationId'] == body['operationId'],
    );
    writes.add((method: method, path: path, body: body));
    if (reject) {
      throw const ApiException(
        message: '任务已变化',
        code: 'operation_conflict',
        statusCode: 409,
      );
    }
    if (!replay) {
      if (method == 'PATCH') {
        queuedGoal = body['instruction'] as String;
        queuedRevision++;
      } else {
        runningRevision++;
        runningStatus = 'completed';
      }
    }
    if (loseReply) throw const ApiException(message: '请求响应丢失');
    if (method == 'PATCH') {
      return {'id': 'q', 'goalRevision': queuedRevision};
    }
    return {
      'resolution': 'task_steered',
      'userMessage': {
        'id': 'u-steer-${writes.length}',
        'conversationId': 'c',
        'role': 'user',
        'kind': 'user_input',
        'content': body['content'] ?? '',
        'linkedTaskId': 'a',
        'references': const [],
        'createdAt': '2026-11-24T10:00:00Z',
      },
      'assistantMessage': null,
      'task': {'id': 'a', 'goalRevision': runningRevision},
      'sequence': writes.length,
    };
  }
}

class OutputActionApi extends QuickApi {
  OutputActionApi({this.ready = true, this.fileTrace = false});

  final bool ready;
  final bool fileTrace;
  static const sourceText = '真实源文件正文';
  final assetReads = <String>[];
  bool corruptOutput = false;
  Future<Map<String, Object>>? pendingDocumentDetail;
  final Map<String, dynamic> output = {
    'id': 'output',
    'workspacePath': 'outputs/research.md',
    'relativePath': 'outputs/research.md',
    'fileName': 'research.md',
    'version': 3,
    'sha256':
        '5bf9bea31a36ea7b1b5f88fb51fcb48d3bb585942e173c09ff8bab0e64f05fa2',
    'role': 'output',
    'sourceKind': 'explicit',
    'assetId': 'output-asset',
    'contentType': 'text/markdown',
    'size': utf8.encode('## 研究产物').length,
  };
  final inputs = <Map<String, dynamic>>[
    {
      'assetId': 'input-asset',
      'fileName': 'input.md',
      'contentType': 'text/markdown',
      'size': utf8.encode('## 研究产物').length,
    },
  ];

  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    if (path == '/api/v1/documents/d') {
      return await pendingDocumentDetail ??
          {'id': 'd', 'title': '页面甲', 'revision': 7};
    }
    final task = {
      'id': 'output-task',
      'goal': '生成研究材料',
      'status': 'completed',
      'goalRevision': 1,
      if (fileTrace) 'toolCalls': 2,
      if (ready) 'inputAssets': inputs,
      if (ready) 'workspaceOutputs': [output],
    };
    if (path.endsWith('/snapshot')) {
      return {
        'conversation': {'id': 'c', 'title': '会话'},
        'sequence': 0,
        'tasks': [task],
      };
    }
    if (path.endsWith('/workspace')) {
      return {
        'taskId': 'output-task',
        'goalRevision': 1,
        'outputs': [if (ready) output],
        if (fileTrace)
          'files': [
            {
              'relativePath': 'workspace/source.txt',
              'workspacePath': '/home/user/workspace/workspace/source.txt',
              'fileName': 'source.txt',
              'assetId': 'source-asset',
              'size': utf8.encode(sourceText).length,
            },
          ],
      };
    }
    if (fileTrace && path.endsWith('/execution-items')) {
      return {
        'items': [
          {
            'id': 'generated',
            'taskId': 'output-task',
            'kind': 'tool',
            'name': 'write_file',
            'status': 'completed',
            'preview': '写入 · /workspace/outputs/research.md',
          },
          {
            'id': 'source',
            'taskId': 'output-task',
            'kind': 'tool',
            'name': 'read_file',
            'status': 'completed',
            'preview': '读取 · /home/user/workspace/workspace/source.txt',
          },
        ],
      };
    }
    return super.get(path, query: query, cancelToken: cancelToken);
  }

  @override
  Future<Uint8List> getBytesBounded(
    String path,
    int maxBytes, {
    CancelToken? cancelToken,
  }) async {
    assetReads.add(path);
    final content = path.endsWith('/source-asset/content')
        ? sourceText
        : corruptOutput
        ? '损坏'
        : '## 研究产物';
    return Uint8List.fromList(utf8.encode(content));
  }

  void addEvent(int sequence, String kind, Map<String, Object> payload) {
    final data = jsonEncode({
      'schemaVersion': 2,
      'sequence': sequence,
      'eventId': 'event-$sequence',
      'kind': kind,
      'conversationId': 'c',
      'taskId': 'output-task',
      'payload': payload,
    });
    events.add(utf8.encode('event: $kind\ndata: $data\n\n'));
  }
}

class WorkspacePreferences extends Fake implements SharedPreferencesAsync {
  final values = <String, double>{};

  @override
  Future<double?> getDouble(String key) async => values[key];

  @override
  Future<void> setDouble(String key, double value) async {
    values[key] = value;
  }

  @override
  Future<void> remove(String key) async => values.remove(key);
}

class LiveExecutionApi extends OutputActionApi {
  LiveExecutionApi() : super(ready: false);

  final history = Completer<Object?>();
  final historyCursors = <String?>[];
  final details = <({Completer<Object?> response, CancelToken? token})>[];

  Map<String, Object> item(
    String id,
    int revision,
    String path,
    String status,
  ) => {
    'id': id,
    'taskId': 'output-task',
    'kind': 'tool',
    'name': 'read_file',
    'revision': revision,
    'status': status,
    'preview': '读取 · /workspace/$path',
    'startedAt': '2026-11-23T08:00:00Z',
  };

  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    if (path.endsWith('/execution-items/current')) {
      final response = Completer<Object?>();
      details.add((response: response, token: cancelToken));
      return response.future;
    }
    if (path.endsWith('/snapshot')) {
      return {
        'conversation': {'id': 'c', 'title': '会话'},
        'sequence': 0,
        'tasks': [
          {
            'id': 'output-task',
            'goal': '读取材料',
            'status': 'running',
            'goalRevision': 1,
            'toolCalls': 0,
          },
        ],
      };
    }
    if (path.endsWith('/execution-items')) {
      final cursor = query?['cursor'] as String?;
      historyCursors.add(cursor);
      return cursor == null
          ? history.future
          : {
              'items': [item('earlier', 1, 'work/earlier.txt', 'completed')],
            };
    }
    return super.get(path, query: query, cancelToken: cancelToken);
  }
}

class _DelayedProposalApi extends QuickApi {
  _DelayedProposalApi() : super(two: true);

  final detail = Completer<Object?>();
  int detailReads = 0;

  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    if (path.endsWith('/proposals/late-review')) {
      detailReads++;
      return detail.future;
    }
    final result = await super.get(
      path,
      query: query,
      cancelToken: cancelToken,
    );
    if (!path.endsWith('/conversations')) return result;
    return [
      for (final conversation in result as List<Map<String, dynamic>>)
        {
          ...conversation,
          if (conversation['id'] == 'c')
            'attention': [
              {
                'kind': 'approval',
                'taskId': 'late-task',
                'proposalId': 'late-review',
              },
            ],
        },
    ];
  }
}

class WorkspaceReviewApi extends OutputActionApi {
  WorkspaceReviewApi({
    this.reviewStatus = 'pending',
    this.workflow,
    this.beforeContent,
    this.afterContent,
    this.artifacts = const [],
  }) : super(ready: false);

  final String reviewStatus;
  final Map<String, dynamic>? workflow;
  final Map<String, dynamic>? beforeContent, afterContent;
  final List<Map<String, dynamic>> artifacts;

  Map<String, dynamic>? receipt;
  final decisions = <Object?>[];
  Map<String, dynamic> get review => {
    'id': 'review',
    'taskId': 'output-task',
    'kind': 'document_edit',
    'targetId': 'doc',
    'baseRevision': 4,
    'goalRevision': 1,
    'digest': 'review-digest',
    'summary': '更新研究结论',
    'status': receipt == null ? reviewStatus : 'applied',
    'receipt': ?receipt,
  };

  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    if (path.endsWith('/snapshot')) {
      return {
        'conversation': {'id': 'c', 'title': '会话'},
        'sequence': 0,
        'tasks': [
          {
            'id': 'output-task',
            'goal': '更新文章',
            'status': 'waiting_confirmation',
            'goalRevision': 1,
            'proposals': [review],
            'workflow': ?workflow,
          },
        ],
      };
    }
    if (path.endsWith('/proposals/review')) {
      return {
        'proposal': review,
        'beforeTitle': '研究备忘',
        'afterTitle': '研究备忘',
        'beforeMarkdown': '原始研究结论',
        'afterMarkdown': '新的研究结论',
        'beforeContent': ?beforeContent,
        'afterContent': ?afterContent,
        'artifacts': [for (final item in artifacts) Map.of(item)],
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
    if (path.endsWith('/proposals/review/confirm')) {
      decisions.add(data);
      receipt = {'action': 'document_edit', 'targetId': 'doc', 'revision': 5};
      return review;
    }
    return super.post(path, data: data, query: query, cancelToken: cancelToken);
  }
}

class UserInputApi extends QuickApi {
  var status = 'pending';
  bool loseReply = false;
  bool loseFirstRequest = false;
  Map<String, dynamic>? response;
  Map<String, dynamic>? receipt;
  final decisions = <({String path, Map<String, dynamic> data})>[];

  Map<String, dynamic> get proposal => {
    'id': 'question',
    'kind': 'user_input',
    'status': status,
    'digest': 'ask-digest',
    'summary': '向用户确认：选择范围',
    'receipt': ?receipt,
  };

  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    if (path.endsWith('/snapshot')) {
      return {
        'conversation': {'id': 'c', 'title': '会话'},
        'sequence': 0,
        'tasks': [
          {
            'id': 'ask-task',
            'goal': '准备材料',
            'status': 'waiting_confirmation',
            'proposals': [proposal],
          },
        ],
      };
    }
    if (path.endsWith('/proposals/question')) {
      return {
        'proposal': proposal,
        'userInput': {
          'title': '选择范围',
          'context': '确定要整理哪些资料。',
          'response': response,
          'questions': [
            {
              'id': 'scope',
              'prompt': '整理哪些资料？',
              'selectionMode': 'single',
              'required': true,
              'allowCustomInput': true,
              'options': [
                {'id': 'recent', 'label': '近期文章', 'recommended': true},
                {'id': 'all', 'label': '全部文章'},
              ],
            },
            {
              'id': 'extras',
              'prompt': '其他材料',
              'selectionMode': 'multiple',
              'required': false,
              'options': [
                {'id': 'attachments', 'label': '附件'},
                {'id': 'notes', 'label': '笔记'},
              ],
            },
          ],
        },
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
    final body = Map<String, dynamic>.from(data as Map);
    decisions.add((path: path, data: body));
    if (loseFirstRequest && decisions.length == 1) {
      throw const ApiException(message: '请求未送达');
    }
    if (path.endsWith('/respond')) {
      status = 'applied';
      response = {'skipped': body['skipped'], 'answers': body['answers']};
      receipt = {'action': 'user_input', 'operationId': body['operationId']};
    } else if (path.endsWith('/reject')) {
      status = 'rejected';
    } else {
      throw StateError('Unexpected decision endpoint');
    }
    if (loseReply) throw const ApiException(message: '连接断开');
    return proposal;
  }
}

Future<void> openAskConversation(WidgetTester tester, UserInputApi api) async {
  await tester.pumpWidget(
    MaterialApp(
      home: Scaffold(body: AgentScreen(api: api)),
    ),
  );
  await tester.pump();
  await tester.tap(find.text('测试会话'));
  await tester.pumpAndSettle();
}

Future<void> tapLabel(WidgetTester tester, String label) async {
  final action = find.text(label);
  await tester.ensureVisible(action);
  await tester.tap(action);
  await tester.pumpAndSettle();
}

void main() {
  setUp(() => KbMotion.disableContinuousAnimations = true);
  tearDown(() => KbMotion.disableContinuousAnimations = false);

  testWidgets(
    'goal action edits only the ordinary queued task and retries the same PATCH',
    (tester) async {
      final api = _GoalActionApi()..loseReply = true;
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(body: AgentScreen(api: api)),
        ),
      );
      await tester.pump();
      await tapLabel(tester, '测试会话');
      expect(find.text('编辑'), findsOneWidget);
      await tapLabel(tester, '编辑');
      final field = find.byKey(const ValueKey('agent-queued-goal'));
      expect(tester.widget<TextField>(field).controller!.text, '原排队目标');
      await tester.enterText(field, '替换排队目标');
      await tapLabel(tester, '保存');
      expect(tester.widget<TextField>(field).readOnly, isTrue);
      final first = api.writes.single;
      expect(first.method, 'PATCH');
      expect(first.path, '/api/v1/agent/tasks/q');
      expect(first.body, containsPair('baseRevision', 7));
      expect(first.body, containsPair('instruction', '替换排队目标'));
      await tapLabel(tester, '关闭');
      await tapLabel(tester, '编辑');
      expect(tester.widget<TextField>(field).controller!.text, '替换排队目标');
      api.loseReply = false;
      await tapLabel(tester, '核实并重试');
      expect(api.writes.last.body, first.body);
      expect(find.text('编辑消息'), findsNothing);
      expect(find.text('替换排队目标'), findsOneWidget);
      await tester.pumpWidget(const SizedBox.shrink());
      await api.events.close();
    },
  );

  testWidgets(
    'goal action steers explicitly and keeps target revision and input on unknown result',
    (tester) async {
      final api = _GoalActionApi()..loseReply = true;
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(body: AgentScreen(api: api)),
        ),
      );
      await tester.pump();
      await tapLabel(tester, '测试会话');
      final field = find.byWidgetPredicate(
        (widget) => widget is TextField && widget.focusNode != null,
      );
      await tester.enterText(field, '仅把当前任务改成提纲');
      await tester.pump();
      await tapLabel(tester, '补充到当前任务');
      await tester.pumpAndSettle();
      expect(api.taskBodies, isEmpty);
      final first = api.writes.single;
      expect(first.path, '/api/v1/agent/conversations/c/messages');
      expect(first.body, containsPair('action', 'steer'));
      expect(first.body, containsPair('targetTaskId', 'a'));
      expect(first.body, containsPair('expectedGoalRevision', 3));
      expect(first.body, containsPair('content', '仅把当前任务改成提纲'));
      expect(tester.widget<TextField>(field).readOnly, isTrue);
      expect(tester.widget<TextField>(field).controller!.text, '仅把当前任务改成提纲');
      api.loseReply = false;
      await tester.tap(find.byTooltip('核实并重试'));
      await tester.pumpAndSettle();
      expect(api.writes.last.body, first.body);
      expect(tester.widget<TextField>(field).controller!.text, isEmpty);
      expect(find.text('补充到当前任务'), findsNothing);
      await tester.pumpWidget(const SizedBox.shrink());
      await api.events.close();
    },
  );

  testWidgets(
    'goal action pending guide survives reopening only for its account',
    (tester) async {
      final api = _GoalActionApi()..loseReply = true;
      final field = find.byWidgetPredicate(
        (widget) => widget is TextField && widget.focusNode != null,
      );
      Future<void> open(String owner) async {
        await tester.pumpWidget(const SizedBox.shrink());
        await tester.pumpWidget(
          MaterialApp(
            home: Scaffold(
              body: AgentScreen(
                api: api,
                authenticatedScope: () => owner,
                submissionStore: _TestSubmissionStore(),
              ),
            ),
          ),
        );
        await tester.pump();
        await tapLabel(tester, '测试会话');
      }

      await open('owner-a');
      await tester.enterText(field, '仅本账号可核实');
      await tester.pump();
      await tapLabel(tester, '补充到当前任务');
      await tester.pumpAndSettle();
      final first = api.writes.single;
      expect(api.runningStatus, 'completed');

      await open('owner-b');
      expect(find.byTooltip('核实并重试'), findsNothing);
      expect(tester.widget<TextField>(field).controller!.text, isEmpty);
      await open('owner-a');
      expect(tester.widget<TextField>(field).controller!.text, '仅本账号可核实');
      expect(tester.widget<TextField>(field).readOnly, isTrue);
      api.loseReply = false;
      await tester.tap(find.byTooltip('核实并重试'));
      await tester.pumpAndSettle();
      expect(api.writes.last.body, first.body);
      expect(api.runningRevision, 4);
      await tester.pumpWidget(const SizedBox.shrink());
      await api.events.close();
    },
  );

  testWidgets(
    'goal action blocks attached material and thaws a rejected guide',
    (tester) async {
      final api = _GoalActionApi();
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(body: AgentScreen(api: api)),
        ),
      );
      await tester.pump();
      await tapLabel(tester, '测试会话');
      final field = find.byWidgetPredicate(
        (widget) => widget is TextField && widget.focusNode != null,
      );
      await tester.enterText(field, '@页面');
      await tester.pump(const Duration(milliseconds: 150));
      await tester.pumpAndSettle();
      await tapLabel(tester, '页面甲');
      await tester.enterText(field, '改用已有材料');
      await tester.pump();
      expect(find.text('补充到当前任务'), findsNothing);
      expect(find.byTooltip('排队发送'), findsOneWidget);
      expect(find.text('页面甲'), findsOneWidget);
      expect(api.writes, isEmpty);
      await tester.tap(find.byTooltip('移除页面：页面甲'));
      await tester.pumpAndSettle();
      await tester.enterText(field, 'x' * 18001);
      await tapLabel(tester, '补充到当前任务');
      await tester.pumpAndSettle();
      expect(api.writes, isEmpty);
      await tester.pump(const Duration(seconds: 5));
      await tester.pumpAndSettle();
      await tester.enterText(field, '改用已有材料');

      api.reject = true;
      api.runningRevision = 4;
      await tapLabel(tester, '补充到当前任务');
      await tester.pumpAndSettle();
      final first = api.writes.single;
      expect(tester.widget<TextField>(field).readOnly, isFalse);
      expect(tester.widget<TextField>(field).controller!.text, '改用已有材料');
      api.reject = false;
      await tester.enterText(field, '改为更简短的提纲');
      await tapLabel(tester, '补充到当前任务');
      await tester.pumpAndSettle();
      expect(
        api.writes.last.body['operationId'],
        isNot(first.body['operationId']),
      );
      expect(api.writes.last.body['action'], 'steer');
      expect(api.writes.last.body['targetTaskId'], 'a');
      expect(api.writes.last.body['content'], '改为更简短的提纲');
      expect(api.writes.last.body['expectedGoalRevision'], 4);
      expect(api.taskBodies, isEmpty);
      await tester.pumpWidget(const SizedBox.shrink());
      await api.events.close();
    },
  );

  testWidgets(
    'conversation material shows sources and pages frozen text on demand',
    (tester) async {
      final api = MaterialPageApi();
      const launcher = MethodChannel('plugins.flutter.io/url_launcher');
      final launches = <MethodCall>[];
      final messenger = tester.binding.defaultBinaryMessenger;
      messenger.setMockMethodCallHandler(launcher, (call) async {
        launches.add(call);
        return true;
      });
      addTearDown(() => messenger.setMockMethodCallHandler(launcher, null));
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(body: AgentScreen(api: api)),
        ),
      );
      await tester.pump();
      await tapLabel(tester, '测试会话');
      expect(find.text('查询来源'), findsNothing);
      await tapLabel(tester, '本回答引用了 1 份来源');
      await tapLabel(tester, '查询来源');

      expect(api.offsets, [0]);
      expect(find.text('搜索结果摘要'), findsOneWidget);
      expect(find.text('example.invalid'), findsOneWidget);
      expect(find.text('第一条来源的摘要'), findsOneWidget);
      expect(find.text('另一个条目'), findsOneWidget);
      expect(find.byTooltip('打开原网页'), findsOneWidget);
      expect(find.text('打开链接'), findsOneWidget);
      await tapLabel(tester, '打开链接');
      final openResult = find.byTooltip('打开原网页');
      await tester.ensureVisible(openResult);
      await tester.tap(openResult);
      await tester.pumpAndSettle();
      expect(launches.map((call) => call.arguments['url']), [
        'https://example.invalid/search',
        'https://example.invalid/result',
      ]);
      for (final call in launches) {
        expect(call.method, 'launch');
        expect(call.arguments['useWebView'], isFalse);
        expect(call.arguments['headers'], isEmpty);
      }
      expect(find.text('第一页。'), findsNothing);
      await tapLabel(tester, '查看冻结原文');
      expect(find.text('第一页。'), findsOneWidget);
      await tapLabel(tester, '继续读取材料');
      expect(api.offsets, [0, 4]);
      expect(find.text('剩余内容未能加载'), findsOneWidget);
      expect(find.text('第一页。'), findsOneWidget);
      expect(find.text('第一页。第二页。'), findsNothing);

      api.returnChangedVersion = false;
      await tapLabel(tester, '重试');
      expect(api.offsets, [0, 4, 4]);
      expect(find.text('搜索结果摘要'), findsOneWidget);
      expect(find.text('第一页。第二页。'), findsOneWidget);
      expect(find.text('继续读取材料'), findsNothing);
      await tester.pumpWidget(const SizedBox.shrink());
      await api.events.close();
    },
  );

  testWidgets('conversation material can retry the first read in place', (
    tester,
  ) async {
    final api = MaterialPageApi()..failInitial = true;
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(body: AgentScreen(api: api)),
      ),
    );
    await tester.pump();
    await tapLabel(tester, '测试会话');
    await tapLabel(tester, '本回答引用了 1 份来源');
    await tapLabel(tester, '查询来源');

    expect(find.text('无法加载这份材料'), findsOneWidget);
    expect(api.offsets, [0]);
    api.failInitial = false;
    await tapLabel(tester, '重试');
    expect(api.offsets, [0, 0]);
    expect(find.text('搜索结果摘要'), findsOneWidget);
    await tester.pumpWidget(const SizedBox.shrink());
    await api.events.close();
  });

  testWidgets('conversation material stays invalid after reauthentication', (
    tester,
  ) async {
    final pending = Completer<void>();
    final api = MaterialPageApi()..firstReadGate = pending;
    api.material['documentId'] = 'old-document';
    final dio = Dio();
    dio.interceptors.add(
      InterceptorsWrapper(
        onRequest: (request, handler) {
          const owner = {'id': 'owner', 'username': 'writer'};
          final result = switch (request.uri.path) {
            '/api/v1/auth/me' => owner,
            '/api/v1/auth/login' => {
              'token': 'renewed-test-bearer',
              'tokenType': 'Bearer',
              'user': owner,
            },
            _ => null,
          };
          handler.resolve(
            Response(
              requestOptions: request,
              statusCode: result == null ? 401 : 200,
              data: {
                'code': result == null ? 'unauthenticated' : 'success',
                'data': result,
              },
            ),
          );
        },
      ),
    );
    final session = SessionController(
      origin: Uri.parse('https://fixture.invalid'),
      store: _MaterialSessionStore(),
      dio: dio,
    );
    addTearDown(session.dispose);
    await tester.runAsync(session.restore);
    await tester.pumpWidget(
      ChangeNotifierProvider.value(
        value: session,
        child: MaterialApp(
          home: Scaffold(
            body: AgentScreen(
              api: api,
              authenticatedScope: () =>
                  session.reauthenticationRequired ? null : session.account?.id,
              submissionStore: _TestSubmissionStore(),
              onOpenDocument: (_) {},
            ),
          ),
        ),
      ),
    );
    await tester.pump();
    await tapLabel(tester, '测试会话');
    await tapLabel(tester, '本回答引用了 1 份来源');
    await tester.tap(find.text('查询来源'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 250));
    final oldRequest = api.firstReadToken!;

    await tester.runAsync(() async {
      await expectLater(
        session.api.get('/api/v1/document-tree'),
        throwsA(isA<ApiException>()),
      );
      expect(session.reauthenticationRequired, isTrue);
      await session.signIn('writer', 'fixture-password');
      expect(session.reauthenticationRequired, isFalse);
    });
    expect(oldRequest.isCancelled, isTrue);
    pending.complete();
    api.firstReadGate = null;
    await tester.pumpAndSettle();
    expect(find.text('登录或会话已变化，请关闭后重新打开。'), findsOneWidget);
    expect(find.text('搜索结果摘要'), findsNothing);
    expect(find.text('打开文章'), findsNothing);
    expect(find.text('继续读取材料'), findsNothing);

    await tapLabel(tester, '关闭');
    await tapLabel(tester, '查询来源');
    expect(api.offsets, [0, 0]);
    expect(find.text('搜索结果摘要'), findsOneWidget);
    await tester.pumpWidget(const SizedBox.shrink());
    await api.events.close();
  });

  testWidgets(
    'workspace material drops document navigation after account change',
    (tester) async {
      final api = MaterialPageApi(withSandbox: true);
      api.material['documentId'] = 'old-document';
      var account = 'initial-account';
      final opened = <String>[];
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: AgentScreen(
              api: api,
              authenticatedScope: () => account,
              submissionStore: _TestSubmissionStore(),
              onOpenDocument: opened.add,
            ),
          ),
        ),
      );
      await tester.pump();
      await tapLabel(tester, '测试会话');
      final outputsRow = find.byKey(
        const ValueKey('agent-overview-row-outputs'),
      );
      if (outputsRow.evaluate().isEmpty) {
        await tester.tap(find.byKey(const ValueKey('agent-overview-trigger')));
        await tester.pumpAndSettle();
      }
      await tester.tap(outputsRow);
      await tester.pumpAndSettle();
      final materials = find.descendant(
        of: find.byType(AgentWorkspace),
        matching: find.text('查询来源'),
      );
      await tester.tap(materials);
      await tester.pumpAndSettle();
      expect(find.text('搜索结果摘要'), findsOneWidget);

      account = 'different-account';
      await tapLabel(tester, '打开文章');
      expect(opened, isEmpty);
      expect(find.text('登录或会话已变化，请关闭后重新打开。'), findsOneWidget);
      expect(find.text('搜索结果摘要'), findsNothing);
      await tapLabel(tester, '关闭');
      await tester.tap(materials);
      await tester.pumpAndSettle();
      expect(api.offsets, [0]);
      expect(find.text('打开文章'), findsNothing);
      await tester.pumpWidget(const SizedBox.shrink());
      await api.events.close();
    },
  );

  testWidgets('conversation material cancels a closed read and can reopen', (
    tester,
  ) async {
    final pending = Completer<void>();
    final api = MaterialPageApi()
      ..firstReadGate = pending
      ..includeCard = false;
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(body: AgentScreen(api: api)),
      ),
    );
    await tester.pump();
    await tapLabel(tester, '测试会话');
    await tapLabel(tester, '本回答引用了 1 份来源');
    await tester.tap(find.text('查询来源'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 250));

    expect(find.bySemanticsLabel('正在读取材料'), findsOneWidget);
    final request = api.firstReadToken!;
    await tester.tap(find.text('关闭'));
    await tester.pumpAndSettle();
    expect(request.isCancelled, isTrue);
    pending.complete();
    api.firstReadGate = null;
    await tester.pumpAndSettle();
    expect(find.text('第一页。'), findsNothing);

    await tapLabel(tester, '查询来源');
    expect(api.offsets, [0, 0]);
    expect(find.text('第一页。'), findsOneWidget);
    expect(find.text('查看冻结原文'), findsNothing);
    await tester.pumpWidget(const SizedBox.shrink());
    await api.events.close();
  });

  testWidgets(
    'streamed replies insert before a stable task card without replacing it',
    (tester) async {
      final api = OutputActionApi();
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(body: AgentScreen(api: api)),
        ),
      );
      await tester.pump();
      await tester.tap(find.text('测试会话'));
      await tester.pumpAndSettle();
      expect(find.byType(AgentThreadView), findsOneWidget);
      final taskElementBefore = tester.element(find.byType(AgentRunView));

      void event(int sequence, String kind, Map<String, Object> payload) {
        final data = jsonEncode({
          'schemaVersion': 2,
          'sequence': sequence,
          'eventId': 'event-$sequence',
          'kind': kind,
          'conversationId': 'c',
          'taskId': 'output-task',
          'payload': payload,
        });
        api.events.add(utf8.encode('event: $kind\ndata: $data\n\n'));
      }

      event(1, 'message_delta', {'messageId': 'reply', 'text': '研究'});
      event(2, 'message_delta', {'messageId': 'reply', 'text': '完成'});
      event(3, 'message_closed', {'messageId': 'reply'});
      event(4, 'message_delta', {'messageId': 'bad', 'text': '待核验的候选'});
      await tester.pumpAndSettle();
      expect(find.textContaining('待核验的候选', findRichText: true), findsOneWidget);
      event(5, 'message_closed', {'messageId': 'bad', 'discarded': true});
      await tester.pumpAndSettle();
      expect(find.textContaining('待核验的候选', findRichText: true), findsNothing);
      expect(find.textContaining('研究完成', findRichText: true), findsOneWidget);
      expect(
        tester.element(find.byType(AgentRunView)),
        same(taskElementBefore),
      );
      expect(find.text('工作台'), findsNothing);
      expect(find.text('已完成'), findsNothing);
      expect(
        find.byKey(const ValueKey('agent-artifact-card-output')),
        findsOneWidget,
      );
      expect(find.text('research.md'), findsOneWidget);

      await tester.pumpWidget(const SizedBox.shrink());
      unawaited(api.events.close());
      await tester.pump(const Duration(seconds: 31));
    },
  );

  testWidgets(
    'proposal artifact page validation accepts a PNG and rejects unreadable bytes',
    (tester) async {
      await tester.runAsync(() async {
        final png = base64Decode(
          'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGM4ISL5HwAEkgH18UHs7wAAAABJRU5ErkJggg==',
        );
        await verifyArtifactPage(png);
        await expectLater(
          verifyArtifactPage(Uint8List.fromList([1, 2, 3])),
          throwsA(isA<Exception>()),
        );
      });
    },
  );

  testWidgets(
    'proposal artifact report shows issues and prevents saving until checks succeed',
    (tester) async {
      await tester.binding.setSurfaceSize(const Size(1320, 940));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      final artifact = <String, dynamic>{
        'artifactId': 'diagram-report',
        'artifactVersion': 1,
        'kind': 'mermaid',
        'status': 'needs_correction',
        'sourceAssetId': 'source-asset',
        'issues': [
          {'path': 'diagram', 'message': '节点有重叠'},
        ],
        'warnings': [
          {'desc': '复核文字对齐'},
        ],
        'pages': [],
      };
      final api = WorkspaceReviewApi(artifacts: [artifact]);
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: AgentScreen(api: api, beforeDocumentWrite: (_) async => true),
          ),
        ),
      );
      await tester.pump();
      await tapLabel(tester, '测试会话');
      await tapLabel(tester, '更新研究结论');
      final save = find.widgetWithText(ShadButton, '确认写入文章');
      expect(tester.widget<ShadButton>(save).onPressed, isNull);
      // Wait-or-blocking artifact report automatically opens inline.
      expect(find.text('附带作品 (1)'), findsOneWidget);
      expect(find.text('diagram：节点有重叠'), findsOneWidget);
      expect(find.text('复核文字对齐'), findsOneWidget);
      await tapLabel(tester, '查看完整源码');
      expect(find.text(OutputActionApi.sourceText), findsOneWidget);

      artifact['status'] = 'ready';
      artifact['issues'] = [];
      await tapLabel(tester, '重新读取');
      expect(tester.widget<ShadButton>(save).onPressed, isNotNull);
      expect(api.decisions, isEmpty);
      await tester.pumpWidget(const SizedBox.shrink());
      await api.events.close();
      await tester.pump(const Duration(seconds: 31));
    },
  );

  testWidgets(
    'diagram proposal compares only the requested block and keeps workflow recovery separate',
    (tester) async {
      await tester.binding.setSurfaceSize(const Size(1320, 940));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      Map<String, dynamic> content(String source) => {
        'schemaVersion': 4,
        'editor': {
          'type': 'doc',
          'content': [
            {
              'type': 'paragraph',
              'attrs': {'blockId': 'neighbor'},
            },
            {
              'type': 'diagram',
              'attrs': {'blockId': 'diagram-id', 'source': source},
            },
          ],
        },
      };
      final api = WorkspaceReviewApi(
        workflow: {'type': 'replace_article_diagram', 'blockId': 'diagram-id'},
        beforeContent: content('flowchart LR\nA --> B'),
        afterContent: content('flowchart TD\nA --> C'),
      );
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(body: AgentScreen(api: api)),
        ),
      );
      await tester.pump();
      await tapLabel(tester, '测试会话');
      await tapLabel(tester, '更新研究结论');
      expect(find.text('让助手调整…'), findsNothing);
      final finder = find.byType(EditorView);
      Map<String, dynamic> diagram() {
        final editor = tester.widget<EditorView>(finder);
        expect(editor.readOnly, isTrue);
        return ((editor.content['content'] as List).single as Map)
            .cast<String, dynamic>();
      }

      expect(diagram()['attrs']['source'], 'flowchart TD\nA --> C');
      await tapLabel(tester, '原图');
      expect(diagram()['attrs']['source'], 'flowchart LR\nA --> B');
      await tapLabel(tester, '修改后');
      expect(diagram()['attrs']['source'], 'flowchart TD\nA --> C');
      expect(api.decisions, isEmpty);
      await tester.pumpWidget(const SizedBox.shrink());
      await api.events.close();
      await tester.pump(const Duration(seconds: 31));
    },
  );

  testWidgets(
    'proposal adjustment returns to the same composer with the original text',
    (tester) async {
      await tester.binding.setSurfaceSize(const Size(900, 900));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      final api = WorkspaceReviewApi(reviewStatus: 'conflicted');
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(body: AgentScreen(api: api)),
        ),
      );
      await tester.pump();
      await tapLabel(tester, '测试会话');
      final input = find.byWidgetPredicate(
        (widget) =>
            widget is TextField &&
            (widget.decoration?.hintText?.startsWith('向 Agent 提问') ?? false),
      );
      final original = List.filled(18000, '原').join();
      await tester.enterText(input, original);
      await tapLabel(tester, '更新研究结论');
      await tapLabel(tester, '重新准备');
      expect(tester.widget<TextField>(input).controller!.text, original);
      expect(
        find.byKey(const ValueKey('agent-workspace-pane')),
        findsOneWidget,
      );
      await tester.pump(const Duration(seconds: 5));
      await tester.pumpAndSettle();
      await tester.tap(find.byTooltip('关闭预览'));
      await tester.pumpAndSettle();

      await tester.enterText(input, '保留本轮要求');
      await tapLabel(tester, '更新研究结论');
      await tapLabel(tester, '重新准备');
      final field = tester.widget<TextField>(input);
      expect(field.controller!.text, '保留本轮要求\n\n请调整：');
      expect(find.text('提交调整').hitTestable(), findsOneWidget);
      expect(find.text('补充到当前任务'), findsNothing);
      expect(find.byTooltip('排队发送').hitTestable(), findsOneWidget);
      expect(
        field.controller!.selection.baseOffset,
        field.controller!.text.length,
      );
      expect(field.focusNode!.hasFocus, isTrue);
      expect(find.byKey(const ValueKey('agent-workspace-pane')), findsNothing);
      expect(api.decisions, isEmpty);
      expect(api.taskBodies, isEmpty);
      await tester.pumpWidget(const SizedBox.shrink());
      await api.events.close();
      await tester.pump(const Duration(seconds: 31));
    },
  );

  testWidgets('a failed proposal read stays in its original conversation', (
    tester,
  ) async {
    final api = _DelayedProposalApi();
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(body: AgentScreen(api: api)),
      ),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.byTooltip('待确认'));
    await tester.pumpAndSettle();
    expect(api.detailReads, 1);
    await tester.binding.handlePopRoute();
    await tester.pumpAndSettle();
    await tapLabel(tester, '第二会话');
    api.detail.completeError(const ApiException(message: '请求失败'));
    await tester.pumpAndSettle();
    expect(find.textContaining('无法加载提案'), findsNothing);

    await tester.pumpWidget(const SizedBox.shrink());
    await api.events.close();
    await tester.pump(const Duration(seconds: 31));
  });

  testWidgets(
    'document proposals open and keep their receipt inside the task workspace',
    (tester) async {
      await tester.binding.setSurfaceSize(const Size(1320, 940));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      final api = WorkspaceReviewApi();
      var writeAllowed = false;
      final checked = <String>[];
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: AgentScreen(
              api: api,
              beforeDocumentWrite: (id) async {
                checked.add(id);
                return writeAllowed;
              },
            ),
          ),
        ),
      );
      await tester.pump();
      await tapLabel(tester, '测试会话');
      await tapLabel(tester, '更新研究结论');
      final pane = find.byKey(const ValueKey('agent-workspace-pane'));
      expect(pane.hitTestable(), findsOneWidget);
      expect(find.byType(AlertDialog), findsNothing);
      expect(find.text('新的研究结论'), findsOneWidget);
      await tapLabel(tester, '差异对比');
      expect(find.text('原始研究结论'), findsOneWidget);
      await tapLabel(tester, '确认写入文章');
      expect(checked, ['doc']);
      expect(api.decisions, isEmpty);

      writeAllowed = true;
      await tapLabel(tester, '确认写入文章');
      expect(api.decisions.single, containsPair('digest', 'review-digest'));
      expect(find.text('已写入文章 · 第 5 版'), findsOneWidget);
      expect(find.text('确认写入文章'), findsNothing);
      await tester.tap(find.byTooltip('关闭预览'));
      await tester.pumpAndSettle();
      expect(pane, findsNothing);
      expect(find.text('已写入文章 · 第 5 版'), findsNothing);

      await tester.pumpWidget(const SizedBox.shrink());
      await api.events.close();
      await tester.pump(const Duration(seconds: 31));
    },
  );

  testWidgets(
    'conversation shows the public reasoning and independent inline tool calls',
    (tester) async {
      tester.view.devicePixelRatio = 1;
      tester.view.physicalSize = const Size(390, 844);
      addTearDown(tester.view.reset);
      final api = LiveExecutionApi()..history.complete({'items': []});
      await tester.pumpWidget(
        MaterialApp(
          theme: ThemeData.dark(),
          home: Scaffold(body: AgentScreen(api: api)),
        ),
      );
      await tester.pump();
      if (find.text('测试会话').evaluate().isEmpty) {
        final back = find.byKey(const ValueKey('agent-mobile-back-home'));
        if (back.evaluate().isNotEmpty) {
          await tester.tap(back);
          await tester.pumpAndSettle();
        } else {
          await tester.tap(find.byTooltip('会话历史'));
          await tester.pumpAndSettle();
        }
      }
      await tapLabel(tester, '测试会话');
      api.addEvent(1, 'thinking_delta', {'text': '先核对合成文件索引。'});
      await tester.pumpAndSettle();
      expect(find.text('先核对合成文件索引。'), findsOneWidget);
      api.addEvent(2, 'activity', {
        'executionItem': {
          ...api.item('lookup', 1, 'query', 'completed'),
          'name': 'web_search',
          'durationMillis': 1200,
        },
      });
      await tester.pumpAndSettle();
      final lookupName = find.text('网页搜索');
      expect(lookupName, findsOneWidget);
      final lookup = find.byKey(const ValueKey('agent-tool-trigger-lookup'));
      expect(tester.getSize(lookup).height, inInclusiveRange(44, 56));
      expect(
        find.descendant(of: lookup, matching: find.text('已完成')),
        findsNothing,
      );
      final failed = {
        ...api.item('current', 1, 'unknown', 'failed'),
        'name': 'execute',
        'durationMillis': 360,
        'outputPreview': '合成文件不存在',
      };
      api.addEvent(3, 'activity', {
        'executionItem': api.item('read', 1, 'work/report.md', 'running'),
      });
      api.addEvent(4, 'activity', {'executionItem': failed});
      await tester.pumpAndSettle();
      expect(find.text('先核对合成文件索引。'), findsNothing);
      expect(find.text('模型思考摘要'), findsOneWidget);
      final running = find.byTooltip('执行中');
      expect(
        find.descendant(of: running, matching: find.byType(KbSpinner)),
        findsOneWidget,
      );
      expect(find.text('读取文件'), findsOneWidget);
      expect(find.text('运行代码'), findsOneWidget);
      expect(find.text('合成文件不存在'), findsOneWidget);
      expect(api.details, hasLength(1));
      api.details.single.response.complete({
        'item': failed,
        'input': '{"command":"cat report.md"}',
        'output': '{"exit_code":1,"stderr":"文件不存在"}',
        'internalPayload': '合成内部字段不可见',
      });
      await tester.pumpAndSettle();
      expect(find.text('execute'), findsOneWidget);
      expect(find.textContaining('cat report.md'), findsOneWidget);
      expect(find.textContaining('文件不存在'), findsOneWidget);
      expect(find.text('合成内部字段不可见'), findsNothing);
      expect(find.byType(Dialog), findsNothing);
      final readTrigger = find.byKey(const ValueKey('agent-tool-trigger-read'));
      await tester.ensureVisible(readTrigger);
      await tester.tap(readTrigger);
      await tester.pumpAndSettle();
      expect(find.textContaining('cat report.md'), findsOneWidget);
      final failedTrigger = find.byKey(
        const ValueKey('agent-tool-trigger-current'),
      );
      await tester.ensureVisible(failedTrigger);
      await tester.tap(failedTrigger);
      await tester.pumpAndSettle();
      expect(find.textContaining('cat report.md'), findsNothing);
      expect(find.text('无法读取当前执行详情。'), findsOneWidget);
      await tester.pumpWidget(const SizedBox.shrink());
      await api.events.close();
      await tester.pump(const Duration(seconds: 31));
    },
  );

  testWidgets(
    'execution shows streaming thinking summaries and respects manual folding',
    (tester) async {
      await tester.binding.setSurfaceSize(const Size(1320, 940));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      final api = LiveExecutionApi()..history.complete({'items': []});
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(body: AgentScreen(api: api)),
        ),
      );
      await tester.pump();
      await tapLabel(tester, '测试会话');
      api.addEvent(1, 'thinking_delta', {'text': '整理资料'});
      await tester.pumpAndSettle();
      expect(find.text('正在思考…'), findsOneWidget);
      expect(find.text('整理资料'), findsOneWidget);
      await tapLabel(tester, '正在思考…');
      api.addEvent(2, 'thinking_delta', {'text': '并提炼结论。'});
      await tester.pumpAndSettle();
      expect(find.text('整理资料并提炼结论。'), findsNothing);
      await tapLabel(tester, '正在思考…');
      expect(find.text('整理资料并提炼结论。'), findsOneWidget);

      api.addEvent(3, 'activity', {
        'executionItem': api.item('first', 1, 'work/example.txt', 'running'),
      });
      await tester.pumpAndSettle();
      expect(find.text('模型思考摘要'), findsOneWidget);
      expect(find.text('整理资料并提炼结论。'), findsNothing);
      expect(
        find.byKey(const ValueKey('agent-tool-trigger-first')),
        findsOneWidget,
      );
      await tester.pumpWidget(const SizedBox.shrink());
      await api.events.close();
      await tester.pump(const Duration(seconds: 31));
    },
  );

  testWidgets(
    'an output-limit pause folds the trace and respects the reader on resume',
    (tester) async {
      final api = LiveExecutionApi();
      Future<void> show(String status, int historyVersion) async {
        await tester.pumpWidget(
          MaterialApp(
            home: Scaffold(
              body: AgentTaskExecution(
                api: api,
                task: {
                  'id': 'output-task',
                  'status': status,
                  if (status == 'blocked') 'blocker': 'model_output_limit',
                },
                historyVersion: historyVersion,
                onOpenFile: (_) {},
              ),
            ),
          ),
        );
        await tester.pump();
      }

      final toggle = find.byKey(const ValueKey('agent-execution-toggle'));
      final tool = find.byKey(const ValueKey('agent-tool-trigger-step'));
      final headerActiveDot = find.descendant(
        of: toggle,
        matching: find.byWidgetPredicate(
          (widget) =>
              widget is Container &&
              widget.decoration is BoxDecoration &&
              (widget.decoration as BoxDecoration).shape == BoxShape.circle,
        ),
      );
      await show('running', 0);
      expect(headerActiveDot, findsOneWidget);
      expect(api.historyCursors, [null]);
      await show('blocked', 1);
      expect(headerActiveDot, findsNothing);
      api.history.complete({
        'items': [api.item('step', 1, 'work/article.txt', 'completed')],
      });
      await tester.pumpAndSettle();
      expect(tool, findsNothing);
      expect(api.historyCursors, [null]);

      await tester.pumpWidget(const SizedBox.shrink());
      await show('blocked', 2);
      expect(api.historyCursors, [null]);
      await tester.tap(toggle);
      await tester.pumpAndSettle();
      expect(tool, findsOneWidget);
      await show('running', 3);
      await show('blocked', 4);
      expect(tool, findsOneWidget);
      await tester.tap(toggle);
      await tester.pumpAndSettle();
      await show('running', 5);
      expect(tool, findsNothing);
      expect(headerActiveDot, findsOneWidget);
      await show('blocked', 6);
      expect(headerActiveDot, findsNothing);
      expect(tool, findsNothing);
      await api.events.close();
    },
  );

  testWidgets(
    'execution summary stays compact and its open timeline survives completion',
    (tester) async {
      final api = LiveExecutionApi()..history.complete({'items': []});
      final items = [
        for (var index = 1; index <= 6; index++)
          api.item('step-$index', 1, 'work/step-$index.txt', 'completed'),
      ];
      Future<void> show(String status) => tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: SingleChildScrollView(
              child: AgentTaskExecution(
                api: api,
                task: {
                  'id': 'output-task',
                  'status': status,
                  'liveExecutionItems': items,
                },
                historyVersion: 0,
                onOpenFile: (_) {},
              ),
            ),
          ),
        ),
      );

      await show('running');
      await tester.pumpAndSettle();
      final toggle = find.byKey(const ValueKey('agent-execution-toggle'));
      expect(api.historyCursors, [null]);
      await tester.ensureVisible(toggle);
      await tester.tap(toggle);
      await tester.pumpAndSettle();
      final batchTrigger = find.byKey(
        const ValueKey('agent-tool-batch-trigger-batch:read_file:step-1'),
      );
      expect(batchTrigger, findsNothing);
      await tester.tap(toggle);
      await tester.pumpAndSettle();
      expect(find.text('读取文件 · 6 次'), findsOneWidget);
      expect(batchTrigger, findsOneWidget);
      await tester.tap(batchTrigger);
      await tester.pumpAndSettle();
      for (var index = 1; index <= 6; index++) {
        expect(
          find.byKey(ValueKey('agent-tool-trigger-step-$index')),
          findsOneWidget,
        );
      }
      expect(find.textContaining('展开更早'), findsNothing);

      await show('completed');
      await tester.pumpAndSettle();
      expect(
        find.byKey(const ValueKey('agent-tool-trigger-step-1')),
        findsOneWidget,
      );
      expect(find.text('处理完成'), findsOneWidget);
      await tester.tap(toggle);
      await tester.pumpAndSettle();
      expect(batchTrigger, findsNothing);
      expect(
        find.byKey(const ValueKey('agent-tool-trigger-step-6')),
        findsNothing,
      );
      await api.events.close();
    },
  );

  testWidgets(
    'opening running steps keeps the header at the reading position',
    (tester) async {
      await tester.binding.setSurfaceSize(const Size(1100, 740));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      final api = LiveExecutionApi();
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(body: AgentScreen(api: api)),
        ),
      );
      await tester.pump();
      await tapLabel(tester, '测试会话');
      api.addEvent(1, 'activity', {
        'executionItem': api.item('latest', 1, 'work/current.txt', 'running'),
      });
      await tester.pumpAndSettle();
      final toggle = find.byKey(const ValueKey('agent-execution-toggle'));
      await tester.tap(toggle);
      await tester.pumpAndSettle();
      final before = tester.getTopLeft(toggle).dy;
      await tester.tap(toggle);
      api.history.complete({
        'items': [
          for (int i = 16; i >= 1; i--)
            api.item('earlier-$i', 1, 'work/step-$i.txt', 'completed'),
        ],
      });
      await tester.pumpAndSettle();
      expect(tester.getTopLeft(toggle).dy, closeTo(before, 1));
      expect(find.text('读取文件 · 16 次'), findsOneWidget);
      await tester.tap(find.text('读取文件 · 16 次'));
      await tester.pumpAndSettle();
      expect(
        find.byKey(const ValueKey('agent-tool-trigger-earlier-16')),
        findsOneWidget,
      );
      await tester.pumpWidget(const SizedBox.shrink());
      await api.events.close();
      await tester.pump(const Duration(seconds: 31));
    },
  );

  testWidgets('execution detail presents a command result and raw values', (
    tester,
  ) async {
    final api = LiveExecutionApi()..history.complete({'items': []});
    final item = {
      ...api.item('current', 1, 'work/example.txt', 'failed'),
      'name': 'execute',
    };
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: SingleChildScrollView(
            child: AgentTaskExecution(
              api: api,
              task: {
                'id': 'output-task',
                'status': 'running',
                'liveExecutionItems': [item],
              },
              historyVersion: 0,
              onOpenFile: (_) {},
            ),
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
    api.details.single.response.complete({
      'item': item,
      'input': '{"command":"ls work"}',
      'output': jsonEncode({
        'exit_code': 1,
        'stdout': 'listing',
        'stderr': 'unavailable',
        'diagnostics': [
          {'path': 'work', 'message': '权限不足'},
        ],
      }),
      'outputTruncated': true,
    });
    await tester.pumpAndSettle();
    // Semantic terminal view renders first by default.
    expect(find.text('ls work'), findsOneWidget);
    expect(find.text('退出码 1'), findsOneWidget);
    expect(find.text('listing'), findsOneWidget);
    expect(find.text('unavailable'), findsOneWidget);
    expect(find.text('work · 权限不足'), findsOneWidget);
    // Raw parameters and output are folded into the collapsible accordion.
    expect(find.text('错误（已截断）'), findsNothing);
    await tapLabel(tester, '原始参数与返回');
    expect(find.text('错误（已截断）'), findsOneWidget);
    await api.events.close();
  });

  testWidgets(
    'execution detail shows a file edit and opens its workspace path',
    (tester) async {
      final paths = <String>[];
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: SingleChildScrollView(
              child: AgentExecutionDetailView(
                tool: 'edit_file',
                detail: {
                  'input': jsonEncode({
                    'path': '/home/user/workspace/work/example.txt',
                    'old_str': '原内容',
                    'new_str': '  修改内容',
                  }),
                  'output': '{"message":"已保存"}',
                },
                workspacePath: null,
                onOpenFile: paths.add,
              ),
            ),
          ),
        ),
      );
      expect(find.text('work/example.txt'), findsOneWidget);
      expect(find.text('原内容'), findsOneWidget);
      expect(find.text('  修改内容'), findsOneWidget);
      expect(find.text('已保存'), findsOneWidget);
      await tapLabel(tester, '查看文件');
      expect(paths, ['work/example.txt']);
    },
  );

  testWidgets('execution detail shows search sources and safe link actions', (
    tester,
  ) async {
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: SingleChildScrollView(
            child: AgentExecutionDetailView(
              tool: 'web_search',
              detail: {
                'input': '{"query":"查询示例"}',
                'output':
                    '${jsonEncode({
                      'sources': [
                        {'title': '有效来源', 'url': 'https://example.com', 'snippet': '  检索\n结果'},
                        {'title': '本机路径', 'url': 'file:///tmp/example.txt'},
                        {'title': '内嵌凭据', 'url': 'https://user:pass@example.com'},
                      ],
                    })}\n[非文本结果]\n',
              },
              workspacePath: null,
              onOpenFile: (_) {},
            ),
          ),
        ),
      ),
    );
    expect(find.text('查询示例'), findsOneWidget);
    expect(find.text(' 检索 结果'), findsOneWidget);
    for (final (title, opens) in [
      ('有效来源', true),
      ('本机路径', false),
      ('内嵌凭据', false),
    ]) {
      final entry = find.text(title);
      expect(entry, findsOneWidget);
      expect(
        find.ancestor(of: entry, matching: find.byType(ShadButton)),
        opens ? findsOneWidget : findsNothing,
      );
    }
  });

  testWidgets(
    'open execution details track versions and discard cancelled responses',
    (tester) async {
      await tester.binding.setSurfaceSize(const Size(1320, 940));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      final api = LiveExecutionApi()..history.complete({'items': []});
      Map<String, Object> item(int revision) =>
          api.item('current', revision, 'work/config.txt', 'running');
      Map<String, Object> detail(
        int revision,
        String output, {
        String task = 'output-task',
      }) => {
        'item': {...item(revision), 'taskId': task},
        'input': '配置',
        'output': output,
        'inputTruncated': false,
        'outputTruncated': false,
      };
      Future<void> waitForRequests(int count) async {
        for (var frame = 0; frame < 10 && api.details.length < count; frame++) {
          await tester.pump(const Duration(milliseconds: 20));
        }
        expect(api.details, hasLength(count));
      }

      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(body: AgentScreen(api: api)),
        ),
      );
      await tester.pump();
      await tapLabel(tester, '测试会话');
      api.addEvent(1, 'activity', {'executionItem': item(1)});
      await tester.pumpAndSettle();
      await tapLabel(tester, '读取文件');
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 350));
      expect(api.details, hasLength(1));

      api.addEvent(2, 'activity', {'executionItem': item(2)});
      await waitForRequests(2);
      expect(api.details.first.token?.isCancelled, isTrue);
      api.details[1].response.complete(detail(2, '当前执行结果'));
      api.details.first.response.complete(detail(1, '迟到的旧结果'));
      await tester.pumpAndSettle();
      expect(find.text('当前执行结果'), findsOneWidget);
      expect(find.text('迟到的旧结果'), findsNothing);

      api.addEvent(3, 'activity', {'executionItem': item(3)});
      await waitForRequests(3);
      api.details[2].response.complete(detail(3, '另一个任务的结果', task: 'other'));
      await tester.pumpAndSettle();
      expect(find.text('另一个任务的结果'), findsNothing);
      await tester.tap(find.text('重试读取详情'));
      await tester.pump();
      api.details.last.response.complete(detail(3, '重试后的结果'));
      await tester.pumpAndSettle();
      expect(find.text('重试后的结果'), findsOneWidget);

      api.addEvent(4, 'activity', {'executionItem': item(4)});
      await waitForRequests(5);
      await tapLabel(tester, '读取文件');
      expect(api.details.last.token?.isCancelled, isTrue);
      api.details.last.response.complete(detail(4, '关闭后的结果'));

      await tapLabel(tester, '读取文件');
      await waitForRequests(6);
      api.addEvent(5, 'task', {
        'task': {
          'id': 'output-task',
          'conversationId': 'c',
          'goalRevision': 2,
          'goal': '新目标',
          'status': 'running',
          'toolCalls': 0,
        },
      });
      await tester.pumpAndSettle();
      expect(find.text('读取文件'), findsNothing);
      expect(api.details.last.token?.isCancelled, isTrue);
      api.details.last.response.complete(detail(4, '旧目标的结果'));
      await tester.pumpAndSettle();
      expect(find.text('旧目标的结果'), findsNothing);
      await tester.pumpWidget(const SizedBox.shrink());
      await api.events.close();
      await tester.pump(const Duration(seconds: 31));
    },
  );

  testWidgets(
    'execution merges live revisions with paged history and respects manual collapse',
    (tester) async {
      await tester.binding.setSurfaceSize(const Size(1320, 1000));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      final api = LiveExecutionApi();
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(body: AgentScreen(api: api)),
        ),
      );
      await tester.pump();
      await tester.tap(find.text('测试会话'));
      await tester.pump();

      api.addEvent(1, 'activity', {
        'executionItem': api.item('current', 2, 'work/current.txt', 'running'),
      });
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));
      expect(
        find.byKey(const ValueKey('agent-tool-trigger-current')),
        findsOneWidget,
      );
      expect(
        find.descendant(
          of: find.byType(AgentTaskExecution),
          matching: find.byTooltip('执行中'),
        ),
        findsOneWidget,
      );

      api.history.complete({
        'items': [
          api.item('current', 1, 'work/old-version.txt', 'running'),
          api.item('saved', 1, 'work/saved.txt', 'completed'),
        ],
        'nextCursor': 'earlier-page',
      });
      await tester.pumpAndSettle();
      expect(find.text('work/old-version.txt'), findsNothing);
      expect(
        find.byKey(const ValueKey('agent-tool-trigger-saved')),
        findsOneWidget,
      );
      await tapLabel(tester, '展开更早步骤');
      expect(find.text('读取文件 · 2 次'), findsOneWidget);
      await tester.tap(find.text('读取文件 · 2 次'));
      await tester.pumpAndSettle();
      expect(
        find.byKey(const ValueKey('agent-tool-trigger-earlier')),
        findsOneWidget,
      );
      expect(
        tester
            .getTopLeft(
              find.byKey(const ValueKey('agent-tool-trigger-earlier')),
            )
            .dy,
        lessThan(
          tester
              .getTopLeft(
                find.byKey(const ValueKey('agent-tool-trigger-saved')),
              )
              .dy,
        ),
      );

      api.addEvent(2, 'activity', {
        'executionItem': api.item(
          'current',
          3,
          'work/current.txt',
          'needs_correction',
        ),
      });
      api.addEvent(3, 'activity', {
        'executionItem': api.item(
          'current',
          2,
          'work/old-version.txt',
          'running',
        ),
      });
      await tester.pumpAndSettle();
      expect(find.byTooltip('需修正'), findsWidgets);
      expect(
        find.byKey(const ValueKey('agent-tool-trigger-earlier')),
        findsOneWidget,
      );
      expect(find.text('work/old-version.txt'), findsNothing);
      expect(api.historyCursors, [null, 'earlier-page']);

      await tester.tap(find.byKey(const ValueKey('agent-execution-toggle')));
      await tester.pumpAndSettle();
      api.addEvent(4, 'activity', {
        'executionItem': api.item('new', 1, 'work/new.txt', 'running'),
      });
      await tester.pumpAndSettle();
      expect(
        find.byKey(const ValueKey('agent-tool-trigger-new')),
        findsNothing,
      );
      await tester.tap(find.byKey(const ValueKey('agent-execution-toggle')));
      await tester.pumpAndSettle();
      expect(
        find.byKey(const ValueKey('agent-tool-trigger-new')),
        findsOneWidget,
      );

      api.addEvent(5, 'result', {
        'task': {
          'id': 'output-task',
          'conversationId': 'c',
          'goalRevision': 1,
          'status': 'completed',
        },
      });
      await tester.pumpAndSettle();
      expect(find.text('处理完成'), findsOneWidget);
      expect(find.text('读取文件 · 2 次'), findsOneWidget);
      expect(find.text('查看更早步骤'), findsNothing);

      await tester.pumpWidget(const SizedBox.shrink());
      await api.events.close();
      await tester.pump(const Duration(seconds: 31));
    },
  );

  testWidgets(
    'execution paths resolve to an authenticated source file or deliverable',
    (tester) async {
      await tester.binding.setSurfaceSize(const Size(1400, 1000));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      final api = OutputActionApi(fileTrace: true);
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(body: AgentScreen(api: api)),
        ),
      );
      await tester.pump();
      await tapLabel(tester, '测试会话');
      expect(find.text('处理完成'), findsOneWidget);
      await tester.tap(find.byKey(const ValueKey('agent-execution-toggle')));
      await tester.pumpAndSettle();
      await tapLabel(tester, '读取文件');
      await tapLabel(tester, 'workspace/source.txt');
      expect(find.text(OutputActionApi.sourceText), findsOneWidget);
      expect(api.assetReads.last, '/api/v1/assets/source-asset/content');
      await tapLabel(tester, '写入文件');
      await tapLabel(tester, 'outputs/research.md');
      expect(find.text(OutputActionApi.sourceText), findsNothing);
      expect(find.text('研究产物', findRichText: true), findsOneWidget);
      expect(api.assetReads.last, '/api/v1/assets/output-asset/content');
      await tester.pumpWidget(const SizedBox.shrink());
      await api.events.close();
      await tester.pump(const Duration(seconds: 31));
    },
  );

  testWidgets(
    'new files update the conversation without opening or reopening its workspace',
    (tester) async {
      await tester.binding.setSurfaceSize(const Size(1320, 880));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      final api = OutputActionApi(ready: false);
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(body: AgentScreen(api: api)),
        ),
      );
      await tester.pump();
      await tapLabel(tester, '测试会话');
      final pane = find.byKey(const ValueKey('agent-workspace-pane'));
      expect(pane, findsNothing);

      api.addEvent(1, 'workspace_output', {
        'sandbox': {'output': api.output},
      });
      await tester.pumpAndSettle();
      expect(pane, findsNothing);
      final outputsRow = find.byKey(
        const ValueKey('agent-overview-row-outputs'),
      );
      if (outputsRow.evaluate().isEmpty) {
        await tester.tap(find.byKey(const ValueKey('agent-overview-trigger')));
        await tester.pumpAndSettle();
      }
      await tester.tap(outputsRow);
      await tester.pumpAndSettle();
      expect(pane, findsOneWidget);
      expect(find.text('研究产物', findRichText: true), findsOneWidget);
      final dockWidth = tester.getSize(pane).width;
      await tester.tap(find.byTooltip('全屏预览'));
      await tester.pumpAndSettle();
      expect(tester.getSize(pane).width, greaterThan(dockWidth));
      expect(find.byTooltip('退出全屏'), findsOneWidget);
      await tester.sendKeyEvent(LogicalKeyboardKey.escape);
      await tester.pumpAndSettle();
      expect(tester.getSize(pane).width, dockWidth);
      await tester.tap(find.byTooltip('关闭预览'));
      await tester.pumpAndSettle();

      api.addEvent(2, 'message_delta', {'messageId': 'reply', 'text': '处理完成'});
      api.addEvent(3, 'workspace_output', {
        'sandbox': {'output': api.output},
      });
      await tester.pumpAndSettle();
      expect(pane, findsNothing);

      await tester.binding.setSurfaceSize(const Size(900, 880));
      await tester.pumpAndSettle();
      api.addEvent(4, 'workspace_output', {
        'sandbox': {
          'output': {
            ...api.output,
            'id': 'other-output',
            'assetId': 'other-asset',
            'relativePath': 'outputs/another.md',
            'workspacePath': 'outputs/another.md',
            'fileName': 'another.md',
          },
        },
      });
      await tester.pumpAndSettle();
      expect(pane, findsNothing);
      await tester.binding.setSurfaceSize(const Size(1320, 880));
      await tester.pumpAndSettle();
      expect(pane, findsNothing);
      expect(find.text('任务文件（2）'), findsNothing);
      await tester.tap(
        find.byKey(const ValueKey('agent-artifact-card-other-output')),
      );
      await tester.pumpAndSettle();
      expect(
        find.byKey(const ValueKey('agent-canvas-output-other-output')),
        findsOneWidget,
      );
      await tester.tap(find.byTooltip('关闭预览'));
      await tester.pumpAndSettle();
      if (outputsRow.evaluate().isEmpty) {
        await tester.tap(find.byKey(const ValueKey('agent-overview-trigger')));
        await tester.pumpAndSettle();
      }
      await tester.tap(outputsRow);
      await tester.pumpAndSettle();
      expect(pane, findsOneWidget);
      expect(
        find.descendant(of: pane, matching: find.text('another.md')),
        findsWidgets,
      );

      await tester.pumpWidget(const SizedBox.shrink());
      await api.events.close();
      await tester.pump(const Duration(seconds: 31));
    },
  );

  testWidgets(
    'the workspace restores a committed width after a new screen is constructed',
    (tester) async {
      await tester.binding.setSurfaceSize(const Size(1320, 880));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      final preferences = WorkspacePreferences();
      Future<OutputActionApi> open() async {
        final api = OutputActionApi();
        await tester.pumpWidget(
          MaterialApp(
            home: Scaffold(
              body: AgentScreen(api: api, workspacePreferences: preferences),
            ),
          ),
        );
        await tester.pump();
        await tapLabel(tester, '测试会话');
        await tester.tap(
          find.byKey(const ValueKey('agent-artifact-card-output')),
        );
        await tester.pumpAndSettle();
        return api;
      }

      Future<void> dispose(QuickApi api) async {
        await tester.pumpWidget(const SizedBox.shrink());
        await api.events.close();
        await tester.pump(const Duration(seconds: 31));
      }

      final divider = find.bySemanticsLabel('调整预览面板宽度');
      final first = await open();
      final initialLeft = tester.getTopLeft(divider).dx;
      await tester.drag(divider, const Offset(-64, 0));
      await tester.pumpAndSettle();
      final resizedLeft = tester.getTopLeft(divider).dx;
      expect(resizedLeft, lessThan(initialLeft));
      await dispose(first);

      final second = await open();
      expect(tester.getTopLeft(divider).dx, resizedLeft);
      final drag = await tester.startGesture(tester.getCenter(divider));
      await drag.moveBy(const Offset(-30, 0));
      await drag.moveBy(const Offset(-30, 0));
      await tester.pumpAndSettle();
      expect(tester.getTopLeft(divider).dx, lessThan(resizedLeft));
      await tester.sendKeyEvent(LogicalKeyboardKey.escape);
      await drag.up();
      await tester.pumpAndSettle();
      expect(tester.getTopLeft(divider).dx, resizedLeft);
      await tester.sendKeyEvent(LogicalKeyboardKey.arrowRight);
      await tester.pumpAndSettle();
      expect(tester.getTopLeft(divider).dx, resizedLeft + 16);
      await dispose(second);
    },
  );

  testWidgets(
    'wide workspace keeps the output and the conversation usable side by side',
    (tester) async {
      await tester.binding.setSurfaceSize(const Size(1320, 880));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      final api = OutputActionApi();
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(body: AgentScreen(api: api)),
        ),
      );
      await tester.pump();
      await tapLabel(tester, '测试会话');
      final composer = find.byWidgetPredicate(
        (widget) =>
            widget is TextField &&
            (widget.decoration?.hintText?.startsWith('向 Agent 提问') ?? false),
      );
      await tester.enterText(composer, '保留这段要求');
      await tester.tap(
        find.byKey(const ValueKey('agent-artifact-card-output')),
      );
      await tester.pumpAndSettle();
      final pane = find.byKey(const ValueKey('agent-workspace-pane'));
      expect(pane.hitTestable(), findsOneWidget);
      expect(composer.hitTestable(), findsOneWidget);
      expect(
        tester.getTopLeft(pane).dx,
        greaterThan(tester.getTopRight(composer).dx),
      );
      await tapLabel(tester, '写入文章');
      final action = find.text('生成新文章').hitTestable();
      expect(action, findsOneWidget);
      await tester.tap(action);
      await tester.pumpAndSettle();
      expect(pane.hitTestable(), findsOneWidget);
      final field = tester.widget<TextField>(composer);
      expect(field.controller!.text, '保留这段要求');
      expect(find.text('来源 · research.md · v3'), findsOneWidget);
      expect(find.text('目标 · 新文章草稿'), findsOneWidget);
      expect(field.focusNode!.hasFocus, isTrue);
      expect(api.taskBodies, isEmpty);
      final paneDivider = find.bySemanticsLabel('调整预览面板宽度');
      final initialLeft = tester.getTopLeft(pane).dx;
      await tester.drag(paneDivider, const Offset(-60, 0));
      await tester.pumpAndSettle();
      expect(tester.getTopLeft(pane).dx, lessThan(initialLeft));
      expect(find.text('研究产物', findRichText: true), findsOneWidget);
      await tester.binding.setSurfaceSize(const Size(900, 880));
      await tester.pumpAndSettle();
      expect(paneDivider, findsNothing);
      expect(pane, findsNothing);
      expect(composer.hitTestable(), findsOneWidget);
      final outputsRow = find.byKey(
        const ValueKey('agent-overview-row-outputs'),
      );
      if (outputsRow.evaluate().isEmpty) {
        await tester.tap(find.byKey(const ValueKey('agent-overview-trigger')));
        await tester.pumpAndSettle();
      }
      await tester.tap(outputsRow);
      await tester.pumpAndSettle();
      expect(composer.hitTestable(), findsNothing);
      expect(find.text('研究产物', findRichText: true), findsOneWidget);
      await tester.sendKeyEvent(LogicalKeyboardKey.escape);
      await tester.pumpAndSettle();
      expect(pane, findsNothing);
      expect(field.focusNode!.hasFocus, isTrue);
      await tester.pumpWidget(const SizedBox.shrink());
      await api.events.close();
      await tester.pump(const Duration(seconds: 31));
    },
  );

  testWidgets(
    'workspace article insert stays local until send and uses the chosen document revision',
    (tester) async {
      await tester.binding.setSurfaceSize(const Size(900, 950));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      final api = OutputActionApi();
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(body: AgentScreen(api: api)),
        ),
      );
      await tester.pump();
      await tester.tap(find.text('测试会话'));
      await tester.pumpAndSettle();

      final input = find.byWidgetPredicate(
        (widget) =>
            widget is TextField &&
            (widget.decoration?.hintText?.startsWith('向 Agent 提问') ?? false),
      );
      await tester.enterText(input, '保留这段要求');
      Future<void> openPicker() async {
        await tester.tap(
          find.byKey(const ValueKey('agent-artifact-card-output')),
        );
        await tester.pumpAndSettle();
        await tapLabel(tester, '写入文章');
        await tapLabel(tester, '插入到已有文章…');
      }

      await openPicker();
      expect(find.text('选择目标文章'), findsOneWidget);
      await tapLabel(tester, '关闭');
      expect(find.text('来源 · research.md · v3'), findsNothing);
      expect(api.taskBodies, isEmpty);

      await tapLabel(tester, '写入文章');
      await tapLabel(tester, '插入到已有文章…');
      final search = find.widgetWithText(TextField, '搜索页面标题或内容');
      await tester.enterText(search, '页面甲');
      await tester.testTextInput.receiveAction(TextInputAction.done);
      await tester.pumpAndSettle();
      await tester.tap(find.widgetWithText(InkWell, '页面甲'));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('agent-workspace-pane')), findsNothing);
      expect(find.text('来源 · research.md · v3'), findsOneWidget);
      expect(find.text('目标 · 页面甲 · r7'), findsOneWidget);
      expect(api.taskBodies, isEmpty);
      expect(tester.widget<TextField>(input).focusNode!.hasFocus, isTrue);

      final value = tester.widget<TextField>(input).controller!.value;
      expect(value.text, '保留这段要求');
      expect(value.selection.extentOffset, value.text.length);
      await tester.tap(find.byTooltip('发送'));
      await tester.pumpAndSettle();
      final body = api.taskBodies.single as Map;
      expect(body['content'], value.text);
      expect(body['contextRefs'], [
        {
          'refType': 'output',
          'sourceTaskId': 'output-task',
          'outputId': 'output',
          'version': 3,
          'sha256': '5bf9bea31a36ea7b1b5f88fb51fcb48d3bb585942e173c09ff8bab0e64f05fa2',
          'relativePath': 'outputs/research.md',
        },
      ]);
      expect(body['documentDraft'], {
        'kind': 'insert',
        'documentId': 'd',
        'baseRevision': 7,
      });
      expect(body.containsKey('targetRef'), isFalse);
      expect(find.text('来源 · research.md · v3'), findsNothing);

      await tester.pumpWidget(const SizedBox.shrink());
      await api.events.close();
      await tester.pump(const Duration(seconds: 31));
    },
  );

  testWidgets(
    'workspace create sends the selected version after explicit send',
    (tester) async {
      final api = OutputActionApi();
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(body: AgentScreen(api: api)),
        ),
      );
      await tester.pump();
      await tapLabel(tester, '测试会话');

      final input = find.byWidgetPredicate(
        (widget) =>
            widget is TextField &&
            (widget.decoration?.hintText?.startsWith('向 Agent 提问') ?? false),
      );
      await tester.enterText(input, '保留写作补充说明');

      Future<void> attach() async {
        await tester.tap(
          find.byKey(const ValueKey('agent-artifact-card-output')),
        );
        await tester.pumpAndSettle();
        await tapLabel(tester, '写入文章');
        await tapLabel(tester, '生成新文章');
      }

      await attach();
      expect(api.taskBodies, isEmpty);
      await tester.tap(find.byTooltip('移除文章目标'));
      await tester.pumpAndSettle();
      expect(find.text('目标 · 新文章草稿'), findsNothing);
      expect(find.text('来源 · research.md · v3'), findsOneWidget);
      await attach();
      await tester.tap(find.byTooltip('移除产物来源'));
      await tester.pumpAndSettle();
      expect(find.text('目标 · 新文章草稿'), findsNothing);
      expect(find.text('来源 · research.md · v3'), findsNothing);

      await attach();
      expect(api.taskBodies, isEmpty);
      await tester.tap(find.byTooltip('发送'));
      await tester.pumpAndSettle();
      final body = api.taskBodies.single as Map;
      expect(body['documentDraft'], {'kind': 'create'});
      expect(body['content'], isNot(contains('outputs/research.md')));
      expect(body['contextRefs'], [
        {
          'refType': 'output',
          'sourceTaskId': 'output-task',
          'outputId': 'output',
          'version': 3,
          'sha256': '5bf9bea31a36ea7b1b5f88fb51fcb48d3bb585942e173c09ff8bab0e64f05fa2',
          'relativePath': 'outputs/research.md',
        },
      ]);
      expect(body.containsKey('targetRef'), isFalse);
      await tester.pumpWidget(const SizedBox.shrink());
      await api.events.close();
      await tester.pump(const Duration(seconds: 31));
    },
  );

  testWidgets(
    'workspace output copies verified text or its path, and inputs have no output actions',
    (tester) async {
      final clipboard = <String>[];
      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
          .setMockMethodCallHandler(SystemChannels.platform, (call) async {
            if (call.method == 'Clipboard.setData') {
              clipboard.add((call.arguments as Map)['text'] as String);
            }
            return null;
          });
      addTearDown(
        () => TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
            .setMockMethodCallHandler(SystemChannels.platform, null),
      );
      await tester.binding.setSurfaceSize(const Size(1200, 950));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      final api = OutputActionApi();
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(body: AgentScreen(api: api)),
        ),
      );
      await tester.pump();
      await tester.tap(find.text('测试会话'));
      await tester.pumpAndSettle();

      await tester.tap(
        find.byKey(const ValueKey('agent-artifact-card-output')),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.byTooltip('更多产物操作'));
      await tester.pumpAndSettle();
      await tapLabel(tester, '复制文本内容');
      expect(clipboard.single, '## 研究产物');
      await tester.tap(find.byKey(const ValueKey('agent-canvas-tab-files')));
      await tester.pumpAndSettle();
      await tester.tap(find.text('input.md').last);
      await tester.pumpAndSettle();
      expect(find.text('写入文章'), findsNothing);
      expect(find.byTooltip('更多产物操作'), findsNothing);
      await tester.tap(find.byTooltip('关闭预览'));
      await tester.pumpAndSettle();

      AgentAssetMemoryCache.clearForApi(api);
      api.corruptOutput = true;
      await tester.tap(
        find.byKey(const ValueKey('agent-artifact-card-output')),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.byTooltip('更多产物操作'));
      await tester.pumpAndSettle();
      await tapLabel(tester, '复制工作区路径');
      expect(clipboard.last, 'outputs/research.md');
      api.corruptOutput = false;
      await tapLabel(tester, '重试预览');
      await tester.tap(find.byTooltip('更多产物操作'));
      await tester.pumpAndSettle();
      await tapLabel(tester, '复制文本内容');
      expect(clipboard.last, '## 研究产物');

      await tester.pumpWidget(const SizedBox.shrink());
      await api.events.close();
      await tester.pump(const Duration(seconds: 31));
    },
  );

  testWidgets('ASK can be answered inline and reopened after a lost reply', (
    tester,
  ) async {
    await tester.binding.setSurfaceSize(const Size(1200, 950));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    final api = UserInputApi()..loseReply = true;
    await openAskConversation(tester, api);
    expect(find.text('第 1 / 2 题'), findsOneWidget);
    expect(find.text('推荐'), findsOneWidget);
    expect(find.text('附件'), findsNothing);
    await tapLabel(tester, '下一题 →');
    expect(find.text('第 2 / 2 题'), findsOneWidget);
    await tapLabel(tester, '提交回复并继续');
    expect(find.text('第 1 / 2 题'), findsOneWidget);
    expect(find.textContaining('请先完成第 1 题'), findsOneWidget);
    expect(api.decisions, isEmpty);
    await tapLabel(tester, '全部文章');
    await tapLabel(tester, '近期文章');
    final input = find.byKey(const ValueKey('scope'));
    await tester.ensureVisible(input);
    await tester.enterText(input, '  只看发布过的  ');
    await tapLabel(tester, '下一题 →');
    await tapLabel(tester, '提交回复并继续');
    expect(
      tester
          .widget<ShadButton>(find.widgetWithText(ShadButton, '提交回复并继续'))
          .onPressed,
      isNull,
    );
    expect(api.decisions.single.data['answers'], [
      {
        'questionId': 'scope',
        'selectedOptionIds': ['recent'],
        'customText': '只看发布过的',
      },
    ]);
    await tapLabel(tester, '核实结果');
    expect(find.text('近期文章 · 只看发布过的'), findsOneWidget);
    expect(find.text('未作答'), findsOneWidget);
    expect(api.decisions, hasLength(1));
    expect(find.text('提交回复并继续'), findsNothing);
    await tester.pumpWidget(const SizedBox.shrink());
    await openAskConversation(tester, api);
    expect(find.text('近期文章 · 只看发布过的'), findsOneWidget);
    expect(find.text('取消任务'), findsNothing);
    await tester.pumpWidget(const SizedBox.shrink());
    await api.events.close();
    await tester.pump(const Duration(seconds: 31));
  });

  testWidgets('ASK retries the same operation and keeps multiple selections', (
    tester,
  ) async {
    await tester.binding.setSurfaceSize(const Size(1200, 950));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    final api = UserInputApi()..loseFirstRequest = true;
    await openAskConversation(tester, api);
    await tapLabel(tester, '展开全部');
    expect(find.text('逐题作答'), findsOneWidget);
    await tapLabel(tester, '近期文章');
    await tapLabel(tester, '附件');
    await tapLabel(tester, '笔记');
    await tapLabel(tester, '提交回复并继续');
    expect(api.response, isNull);
    await tapLabel(tester, '重试原操作');
    expect(api.decisions, hasLength(2));
    expect(api.decisions.last.data, api.decisions.first.data);
    expect(find.text('附件、笔记'), findsOneWidget);
    expect(find.text('提交回复并继续'), findsNothing);
    await tester.pumpWidget(const SizedBox.shrink());
    await api.events.close();
    await tester.pump(const Duration(seconds: 31));
  });

  for (final (label, endpoint) in [
    ('跳过，由助手决定', 'respond'),
    ('取消任务', 'reject'),
  ]) {
    testWidgets('ASK can use $endpoint from the conversation', (tester) async {
      await tester.binding.setSurfaceSize(const Size(1200, 950));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      final api = UserInputApi();
      await openAskConversation(tester, api);
      await tapLabel(tester, label);
      final decision = api.decisions.single;
      expect(decision.path, '/api/v1/agent/proposals/question/$endpoint');
      if (endpoint == 'respond') {
        expect(decision.data['skipped'], isTrue);
        expect(decision.data['answers'], isEmpty);
        expect(find.textContaining('已跳过确认'), findsOneWidget);
      } else {
        expect(find.text('已取消任务'), findsOneWidget);
      }
      expect(find.text('提交回复并继续'), findsNothing);
      await tester.pumpWidget(const SizedBox.shrink());
      await api.events.close();
      await tester.pump(const Duration(seconds: 31));
    });
  }

  testWidgets('a tree handle drags a page reference into the Agent composer', (
    tester,
  ) async {
    await tester.binding.setSurfaceSize(const Size(1250, 860));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    final api = QuickApi();
    final opened = <String>[];
    final prepareSend = Completer<bool>();
    Object? account = 'account';
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: Row(
            children: [
              Expanded(
                child: DocumentsScreen(
                  api: api,
                  onOpenDocument: opened.add,
                  onOpenAgent: (_) {},
                  authenticatedScope: () => 'account',
                ),
              ),
              SizedBox(
                width: 390,
                child: AgentScreen(
                  api: api,
                  onClose: () {},
                  authenticatedScope: () => account,
                  submissionStore: _TestSubmissionStore(),
                  beforeSend: () => prepareSend.future,
                ),
              ),
            ],
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.byTooltip('新对话'));
    await tester.pumpAndSettle();
    final composer = find.descendant(
      of: find.byType(AgentScreen),
      matching: find.byType(TextField),
    );
    await tester.enterText(composer, '发送时保留这段问题');
    tester.widget<TextField>(composer).focusNode!.unfocus();
    await tester.pump();
    final mouse = await tester.createGesture(kind: PointerDeviceKind.mouse);
    addTearDown(mouse.removePointer);
    await mouse.addPointer();
    await mouse.moveTo(tester.getCenter(find.text('页面树引用 0').first));
    await tester.pumpAndSettle();
    await tester.tap(find.byTooltip('拖拽到 Agent 输入框引用页面：页面树引用 0'));
    await tester.pumpAndSettle();
    expect(opened, isEmpty);
    Future<void> drag(
      int index, {
      VoidCallback? beforeDrop,
      bool accepted = true,
    }) async {
      await mouse.moveTo(tester.getCenter(find.text('页面树引用 $index').first));
      await tester.pumpAndSettle();
      final grip = find.byTooltip('拖拽到 Agent 输入框引用页面：页面树引用 $index');
      final gesture = await tester.startGesture(
        tester.getCenter(grip),
        kind: PointerDeviceKind.mouse,
      );
      await gesture.moveBy(const Offset(24, 0));
      await tester.pump();
      await gesture.moveTo(tester.getCenter(composer));
      await tester.pump();
      expect(find.text('松开以引用页面'), accepted ? findsOneWidget : findsNothing);
      expect(find.text('移到根目录'), findsNothing);
      beforeDrop?.call();
      await gesture.up();
      await tester.pumpAndSettle();
    }

    Finder chip(int index) => find.byTooltip('移除页面：页面树引用 $index');
    await drag(0, beforeDrop: () => account = 'another account');
    expect(chip(0), findsNothing);
    account = 'account';
    await drag(0);
    expect(
      tester.widget<TextField>(composer).focusNode!.hasPrimaryFocus,
      isTrue,
    );
    await drag(0);
    expect(chip(0), findsOneWidget);
    for (var index = 1; index < 5; index++) {
      await drag(index);
      expect(chip(index), findsOneWidget);
    }
    await drag(5);
    expect(chip(5), findsNothing);
    expect(find.textContaining('最多添加 5 个页面或收集'), findsOneWidget);
    expect(opened, isEmpty);
    expect(tester.widget<TextField>(composer).controller!.text, '发送时保留这段问题');
    await tester.pump(const Duration(seconds: 5));
    await tester.pumpAndSettle();
    await tester.tap(find.byTooltip('发送'));
    await tester.pump();
    await drag(5, accepted: false);
    expect(chip(0), findsNothing);
    expect(
      find.descendant(
        of: find.byType(AgentComposerCard),
        matching: find.text('页面树引用 0'),
      ),
      findsOneWidget,
    );
    expect(api.taskBodies, isEmpty);
    prepareSend.complete(true);
    await tester.pumpAndSettle();
    expect((api.taskBodies.single as Map)['contextRefs'], [
      for (var i = 0; i < 5; i++)
        {'refType': 'document', 'documentId': 'tree-$i', 'revision': 0},
    ]);
    expect((api.taskBodies.single as Map)['content'], '发送时保留这段问题');
    await tester.pumpWidget(const SizedBox.shrink());
    await api.events.close();
    await tester.pump(const Duration(seconds: 31));
  });

  testWidgets(
    'narrow Agent sidebar keeps model picker and send action in bounds',
    (tester) async {
      final api = QuickApi(modelName: '很长的预设模型名称用于验证侧栏显示不会溢出');
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: Align(
              alignment: Alignment.topLeft,
              child: SizedBox(
                width: 350,
                child: AgentScreen(api: api, onClose: () {}),
              ),
            ),
          ),
        ),
      );
      await tester.tap(find.byTooltip('新对话'));
      await tester.pump(const Duration(milliseconds: 200));
      await tester.pump();
      expect(find.byKey(const ValueKey('agent-model-picker')), findsOneWidget);
      expect(find.byTooltip('发送').hitTestable(), findsOneWidget);
      expect(tester.takeException(), isNull);
      await tester.pumpWidget(const SizedBox.shrink());
      await api.events.close();
      await tester.pump(const Duration(seconds: 31));
    },
  );

  testWidgets(
    'capture starts a scoped workflow and can supply source text on a block',
    (tester) async {
      await tester.binding.setSurfaceSize(const Size(560, 900));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      final api = QuickApi();
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: AgentScreen(api: api, captureId: 'capture', onClose: () {}),
          ),
        ),
      );
      await tester.pump();
      await tester.tap(find.text('按卡片生成文章'));
      await tester.pumpAndSettle();
      expect(api.taskBodies, isEmpty);
      await tester.tap(find.byTooltip('发送'));
      await tester.pump();
      expect((api.taskBodies.single as Map)['workflow'], {
        'type': 'organize_capture',
        'captureId': 'capture',
        'captureRevision': 3,
        'sourceMode': 'auto',
      });
      expect(
        (api.taskBodies.single as Map).containsKey('contextRefs'),
        isFalse,
      );
      final event = jsonEncode({
        'schemaVersion': 2,
        'sequence': 1,
        'eventId': 'blocked',
        'kind': 'task',
        'conversationId': 'c',
        'taskId': 'task-1',
        'payload': {
          'task': {
            'id': 'task-1',
            'conversationId': 'c',
            'goalRevision': 1,
            'status': 'blocked',
            'goal': '围绕这张卡片起草一篇文章',
            'blocker': 'capture_source_unavailable',
            'workflow': {'type': 'organize_capture', 'captureId': 'capture'},
          },
        },
      });
      api.events.add(utf8.encode('event: task\ndata: $event\n\n'));
      await tester.pumpAndSettle();
      api.captureRevision = 4;
      final supplement = find.text('补充正文');
      await tester.ensureVisible(supplement);
      await tester.pumpAndSettle();
      await tester.tap(supplement);
      await tester.pumpAndSettle();
      final input = find.descendant(
        of: find.byType(AlertDialog),
        matching: find.byType(TextField),
      );
      expect(tester.widget<TextField>(input).controller!.text, '');
      await tester.enterText(input, '这段正文用于重新生成');
      await tester.pump();
      expect(
        tester
            .widget<ShadButton>(find.widgetWithText(ShadButton, '用这段正文生成'))
            .onPressed,
        isNotNull,
      );
      await tester.tap(find.text('用这段正文生成'));
      await tester.pumpAndSettle();
      expect((api.taskBodies.last as Map)['workflow'], {
        'type': 'organize_capture',
        'captureId': 'capture',
        'captureRevision': 4,
        'sourceMode': 'provided_text',
        'providedText': '这段正文用于重新生成',
      });
      expect(api.taskBodies, hasLength(2));
      await tester.pumpWidget(const SizedBox.shrink());
      await api.events.close();
      await tester.pump(const Duration(seconds: 31));
    },
  );

  testWidgets('diagram composer sends the chosen block and document revision', (
    tester,
  ) async {
    final api = QuickApi();
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: AgentScreen(
            api: api,
            documentId: 'doc',
            onClose: () {},
            workflow: const ReplaceArticleDiagram('doc', 9, 'chart-1'),
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(api.taskBodies, isEmpty);
    final prompt = find.byWidgetPredicate(
      (widget) =>
          widget is TextField && widget.decoration?.hintText == '描述你想怎样修改这张图…',
    );
    await tester.enterText(prompt, '改成从左向右');
    await tester.tap(find.byTooltip('发送'));
    await tester.pump();
    expect((api.taskBodies.single as Map)['workflow'], {
      'type': 'replace_article_diagram',
      'documentId': 'doc',
      'baseRevision': 9,
      'blockId': 'chart-1',
    });
    expect((api.taskBodies.single as Map).containsKey('contextRefs'), isFalse);
    await tester.pumpWidget(const SizedBox.shrink());
    await api.events.close();
    await tester.pump(const Duration(seconds: 31));
  });

  testWidgets(
    'blank article writing opens and prefills Agent without a quote',
    (tester) async {
      final api = QuickApi();
      Widget screen(AgentExcerpt excerpt) => MaterialApp(
        home: Scaffold(
          body: AgentScreen(
            api: api,
            documentId: 'article',
            onClose: () {},
            excerpt: excerpt,
          ),
        ),
      );
      final field = find.byWidgetPredicate(
        (widget) =>
            widget is TextField &&
            (widget.decoration?.hintText?.contains('@ 引用') ?? false),
      );
      await tester.pumpWidget(screen(const AgentExcerpt(text: '')));
      await tester.pump(const Duration(milliseconds: 200));
      expect(tester.widget<TextField>(field).focusNode!.hasFocus, isTrue);
      expect(find.textContaining('选区 ·'), findsNothing);
      expect(api.taskBodies, isEmpty);

      await tester.pumpWidget(
        screen(const AgentExcerpt(text: '', prompt: '请续写')),
      );
      await tester.pump();
      expect(tester.widget<TextField>(field).controller!.text, '请续写');
      expect(find.textContaining('选区 ·'), findsNothing);
      expect(api.taskBodies, isEmpty);
      await tester.tap(find.byTooltip('发送'));
      await tester.pump();
      expect(api.taskBodies.single, containsPair('content', '请续写'));
      expect(
        api.taskBodies.single,
        containsPair('contextRefs', [
          {'refType': 'document', 'documentId': 'article', 'revision': 0},
        ]),
      );
      await tester.pumpWidget(const SizedBox.shrink());
      await api.events.close();
      await tester.pump(const Duration(seconds: 31));
    },
  );

  testWidgets('article selection becomes a removable quote in the Agent task', (
    tester,
  ) async {
    await tester.binding.setSurfaceSize(const Size(560, 900));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    final api = QuickApi()..loseFirstDocumentReply = true;
    var saveChecks = 0;
    (String, AgentInsertMode, int?)? insertion;
    String? opened;
    Widget screen(AgentExcerpt excerpt) => MaterialApp(
      home: Scaffold(
        body: AgentScreen(
          api: api,
          documentId: 'article',
          onClose: () {},
          onOpenDocument: (id) => opened = id,
          excerpt: excerpt,
          onInsertAnswer: (markdown, mode, excerpt) async {
            insertion = (markdown, mode, excerpt?.id);
            return AgentInsertResult.staleSelection;
          },
          beforeSend: () async {
            saveChecks++;
            return true;
          },
        ),
      ),
    );
    final field = find.byWidgetPredicate(
      (w) =>
          w is TextField && (w.decoration?.hintText?.contains('@ 引用') ?? false),
    );
    await tester.pumpWidget(screen(const AgentExcerpt(text: '第一段')));
    await tester.pump(const Duration(milliseconds: 200));
    expect(find.text('选区 · 第一段'), findsOneWidget);
    expect(api.taskBodies, isEmpty);
    await tester.enterText(field, '我正在输入');
    await tester.pumpWidget(
      screen(
        const AgentExcerpt(text: '新选区\r\n第二行', prompt: '请总结', autoSend: true),
      ),
    );
    await tester.pump();
    expect(tester.widget<TextField>(field).controller!.text, '我正在输入');
    expect(api.taskBodies, isEmpty);
    await tester.tap(find.byTooltip('发送'));
    await tester.pump();
    expect(
      api.taskBodies.single,
      containsPair('content', '> 新选区\n> 第二行\n\n我正在输入'),
    );
    expect(
      api.taskBodies.single,
      containsPair('contextRefs', [
        {'refType': 'document', 'documentId': 'article', 'revision': 0},
      ]),
    );
    expect(saveChecks, 1);
    expect(find.textContaining('选区 ·'), findsNothing);
    await tester.pumpWidget(
      screen(
        const AgentExcerpt(text: '第三段', prompt: '请总结', autoSend: true, id: 42),
      ),
    );
    await tester.pump();
    expect(api.taskBodies.last, containsPair('content', '> 第三段\n\n请总结'));
    expect(api.taskBodies.length, 2);
    expect(saveChecks, 2);
    final result = jsonEncode({
      'schemaVersion': 2,
      'sequence': 1,
      'eventId': 'result-1',
      'kind': 'result',
      'conversationId': 'c',
      'taskId': 'task-2',
      'payload': {
        'task': {
          'id': 'task-2',
          'conversationId': 'c',
          'goalRevision': 1,
          'status': 'completed',
          'answer': '**摘要**',
          'goal': '请总结',
        },
      },
    });
    api.events.add(utf8.encode('event: result\ndata: $result\n\n'));
    await tester.pump(const Duration(milliseconds: 200));
    await tester.pump();
    final replace = find.text('替换选区');
    await tester.ensureVisible(replace);
    await tester.pumpAndSettle();
    await tester.tap(replace);
    await tester.pump();
    expect(insertion, ('**摘要**', AgentInsertMode.replace, 42));
    expect(replace, findsNothing);
    expect(find.text('追加文末'), findsOneWidget);
    await tester.tap(find.byTooltip('存为新页'));
    await tester.pumpAndSettle();
    expect(opened, isNull);
    await tester.tap(find.byTooltip('存为新页'));
    await tester.pumpAndSettle();
    expect(api.documentBodies.first, containsPair('title', '摘要'));
    expect(api.documentBodies, [
      api.documentBodies.first,
      api.documentBodies.first,
    ]);
    expect(opened, 'answer-doc');
    await tester.tap(find.byTooltip('打开新页'));
    await tester.pumpAndSettle();
    expect(api.documentBodies.length, 2);
    await tester.pumpWidget(const SizedBox.shrink());
    await api.events.close();
    await tester.pump(const Duration(seconds: 31));
  });

  testWidgets(
    'keyboard chooses a capture without losing text around the caret',
    (tester) async {
      final api = QuickApi();
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(body: AgentScreen(api: api)),
        ),
      );
      await tester.pump();
      await tester.tap(find.text('测试会话'));
      await tester.pump(const Duration(milliseconds: 200));
      final field = find.byWidgetPredicate(
        (w) =>
            w is TextField &&
            (w.decoration?.hintText?.contains('@ 引用') ?? false),
      );
      await tester.tap(field);
      tester.testTextInput.updateEditingValue(
        const TextEditingValue(
          text: '前 @条 后',
          selection: TextSelection.collapsed(offset: 4),
        ),
      );
      await tester.pump(const Duration(milliseconds: 200));
      await tester.pump();
      expect(find.text('页面甲'), findsOneWidget);
      expect(find.text('收集乙'), findsOneWidget);
      await tester.sendKeyEvent(LogicalKeyboardKey.arrowDown);
      await tester.sendKeyEvent(LogicalKeyboardKey.enter);
      await tester.pump();
      final text = tester.widget<TextField>(field).controller!.value;
      expect(text.text, '前 后');
      expect(text.selection.baseOffset, 2);
      expect(find.text('收集乙'), findsOneWidget);
      await tester.pumpWidget(const SizedBox.shrink());
      await api.events.close();
      await tester.pump(const Duration(seconds: 31));
    },
  );
  testWidgets(
    'slash alone picks a skill and leaves the caret in the current draft',
    (tester) async {
      final api = QuickApi();
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(body: AgentScreen(api: api)),
        ),
      );
      await tester.pump();
      await tester.tap(find.text('测试会话'));
      await tester.pump(const Duration(milliseconds: 200));
      expect(find.byTooltip('使用技能'), findsNothing);
      final attachments = find.byTooltip('添加上下文');
      await tester.tap(attachments);
      await tester.pumpAndSettle();
      expect(find.text('添加本地文件'), findsOneWidget);
      expect(find.text('使用技能'), findsNothing);
      await tester.tap(attachments);
      await tester.pumpAndSettle();
      final field = find.byWidgetPredicate(
        (w) =>
            w is TextField &&
            (w.decoration?.hintText?.contains('@ 引用') ?? false),
      );
      await tester.tap(field);
      tester.testTextInput.updateEditingValue(
        const TextEditingValue(
          text: '请 /write 保留',
          selection: TextSelection.collapsed(offset: 8),
        ),
      );
      await tester.pump(const Duration(milliseconds: 200));
      await tester.pump();
      expect(find.text('write-skill'), findsOneWidget);
      await tester.sendKeyEvent(LogicalKeyboardKey.escape);
      await tester.pump();
      expect(find.text('write-skill'), findsNothing);
      expect(tester.widget<TextField>(field).controller!.text, '请 /write 保留');
      tester.testTextInput.updateEditingValue(
        const TextEditingValue(
          text: '请 /writex 保留',
          selection: TextSelection.collapsed(offset: 9),
        ),
      );
      await tester.pump(const Duration(milliseconds: 200));
      await tester.pump();
      tester.testTextInput.updateEditingValue(
        const TextEditingValue(
          text: '请 /write 保留',
          selection: TextSelection.collapsed(offset: 8),
        ),
      );
      await tester.pump(const Duration(milliseconds: 200));
      await tester.pump();
      // Dismissal persists for the same token until the caret leaves it.
      expect(find.text('write-skill'), findsNothing);
      tester.testTextInput.updateEditingValue(
        const TextEditingValue(
          text: '请 /write 保留',
          selection: TextSelection.collapsed(offset: 0),
        ),
      );
      await tester.pump();
      tester.testTextInput.updateEditingValue(
        const TextEditingValue(
          text: '请 /write 保留',
          selection: TextSelection.collapsed(offset: 8),
        ),
      );
      await tester.pump(const Duration(milliseconds: 200));
      await tester.pump();
      expect(find.text('write-skill'), findsOneWidget);
      await tester.tap(find.text('write-skill'));
      await tester.pump();
      final input = tester.widget<TextField>(field);
      expect(input.focusNode!.hasFocus, isTrue);
      expect(input.controller!.text, '请 保留');
      expect(
        input.controller!.selection,
        const TextSelection.collapsed(offset: 2),
      );
      expect(find.text('write-skill'), findsOneWidget);
      expect(find.byType(AlertDialog), findsNothing);
      expect(api.taskBodies, isEmpty);
      tester.testTextInput.updateEditingValue(
        const TextEditingValue(
          text: '请 先保留',
          selection: TextSelection.collapsed(offset: 3),
        ),
      );
      await tester.pump();
      await tester.tap(find.byTooltip('发送'));
      await tester.pump();
      expect(api.taskBodies.single, containsPair('skillIds', ['skill']));
      await tester.pumpWidget(const SizedBox.shrink());
      await api.events.close();
      await tester.pump(const Duration(seconds: 31));
    },
  );
  testWidgets('switching conversations keeps each unsent text in memory', (
    tester,
  ) async {
    final api = QuickApi(two: true);
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(body: AgentScreen(api: api)),
      ),
    );
    await tester.pump();
    await tester.tap(find.text('测试会话'));
    await tester.pump(const Duration(milliseconds: 200));
    final field = find.byWidgetPredicate(
      (w) =>
          w is TextField && (w.decoration?.hintText?.contains('@ 引用') ?? false),
    );
    await tester.enterText(field, '第一份草稿');
    await tester.tap(find.text('第二会话'));
    await tester.pump(const Duration(milliseconds: 200));
    expect(tester.widget<TextField>(field).controller!.text, '');
    await tester.enterText(field, '第二份草稿');
    await tester.tap(find.text('测试会话'));
    await tester.pump(const Duration(milliseconds: 200));
    expect(tester.widget<TextField>(field).controller!.text, '第一份草稿');
    await tester.tap(find.text('第二会话'));
    await tester.pump(const Duration(milliseconds: 200));
    expect(tester.widget<TextField>(field).controller!.text, '第二份草稿');
    await tester.pumpWidget(const SizedBox.shrink());
    await api.events.close();
    await tester.pump(const Duration(seconds: 31));
  });
  testWidgets('IME composition leaves Enter and shortcut handling untouched', (
    tester,
  ) async {
    final api = QuickApi();
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(body: AgentScreen(api: api)),
      ),
    );
    await tester.pump();
    await tester.tap(find.text('测试会话'));
    await tester.pump(const Duration(milliseconds: 200));
    final field = find.byWidgetPredicate(
      (w) =>
          w is TextField && (w.decoration?.hintText?.contains('@ 引用') ?? false),
    );
    await tester.tap(field);
    tester.testTextInput.updateEditingValue(
      const TextEditingValue(
        text: '/写',
        selection: TextSelection.collapsed(offset: 2),
        composing: TextRange(start: 1, end: 2),
      ),
    );
    await tester.pump(const Duration(milliseconds: 200));
    expect(find.text('write-skill'), findsNothing);
    await tester.sendKeyEvent(LogicalKeyboardKey.escape);
    await tester.sendKeyEvent(LogicalKeyboardKey.enter);
    await tester.pump();
    expect(api.postCount, 0);
    expect(tester.widget<TextField>(field).controller!.text, startsWith('/写'));
    await tester.pumpWidget(const SizedBox.shrink());
    await api.events.close();
    await tester.pump(const Duration(seconds: 31));
  });

  testWidgets(
    'ASK progressive step navigation, expand all, inline custom input, and keyboard shortcuts',
    (tester) async {
      await tester.binding.setSurfaceSize(const Size(1200, 950));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      final api = UserInputApi();
      await openAskConversation(tester, api);

      // Default progressive step mode for multi-question ASK.
      expect(find.text('第 1 / 2 题'), findsOneWidget);
      expect(find.text('展开全部'), findsOneWidget);
      expect(find.text('下一题 →'), findsOneWidget);
      expect(find.text('其他要求或补充说明…'), findsOneWidget);
      expect(find.text('附件'), findsNothing);

      // Type inline custom input on step 1, then toggle 展开全部 and back to 逐题作答.
      await tester.enterText(find.byKey(const ValueKey('scope')), '保留草稿说明');
      await tester.pump();
      await tapLabel(tester, '展开全部');
      expect(find.text('共 2 题'), findsOneWidget);
      expect(find.text('逐题作答'), findsOneWidget);
      expect(find.text('附件'), findsOneWidget);
      expect(
        tester
            .widget<TextField>(find.byKey(const ValueKey('scope')))
            .controller!
            .text,
        '保留草稿说明',
      );

      // Toggle back to step mode and select option 1 via tap, then navigate with keyboard Enter.
      await tapLabel(tester, '逐题作答');
      expect(find.text('第 1 / 2 题'), findsOneWidget);
      await tapLabel(tester, '近期文章');
      await tester.sendKeyEvent(LogicalKeyboardKey.enter);
      await tester.pumpAndSettle();
      expect(find.text('第 2 / 2 题'), findsOneWidget);
      expect(find.text('上一题'), findsOneWidget);
      expect(find.text('提交回复并继续'), findsOneWidget);

      // Keyboard digit shortcut selects option 2 ('笔记') on step 2, then Enter submits.
      await tester.sendKeyEvent(LogicalKeyboardKey.digit2);
      await tester.pumpAndSettle();
      await tester.sendKeyEvent(LogicalKeyboardKey.enter);
      await tester.pumpAndSettle();

      expect(api.decisions, hasLength(1));
      expect(api.decisions.single.data['answers'], [
        {
          'questionId': 'scope',
          'selectedOptionIds': ['recent'],
          'customText': '保留草稿说明',
        },
        {
          'questionId': 'extras',
          'selectedOptionIds': ['notes'],
        },
      ]);
      expect(find.text('近期文章 · 保留草稿说明'), findsOneWidget);
      expect(find.text('笔记'), findsOneWidget);
      await tester.pumpWidget(const SizedBox.shrink());
      await api.events.close();
      await tester.pump(const Duration(seconds: 31));
    },
  );

  testWidgets(
    'Artifact entry cards, +N -M proposal card, and collapsed timeline render without chrome noise',
    (tester) async {
      final api = LiveExecutionApi()..history.complete({'items': []});
      final controller = AgentController(api);
      addTearDown(controller.dispose);
      String? openedOutput;
      String? openedFile;
      Map<String, dynamic>? shownProposal;
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: SingleChildScrollView(
              padding: const EdgeInsets.all(16),
              child: AgentRunView(
                api: api,
                controller: controller,
                task: {
                  'id': 'output-task',
                  'goal': '整理报告',
                  'status': 'completed',
                  'goalRevision': 1,
                  'toolCalls': 2,
                  'activeMillis': 4200,
                  'plan': '核对来源，复查产物。',
                  'sandboxCommands': [
                    {
                      'callId': 'cmd-1',
                      'state': 'succeeded',
                      'command': 'python render.py',
                      'exitCode': 0,
                    },
                  ],
                  'liveExecutionItems': [
                    {
                      'id': 'exec-1',
                      'taskId': 'output-task',
                      'callId': 'cmd-1',
                      'kind': 'tool',
                      'name': 'execute',
                      'status': 'completed',
                      'preview': r'$ python render.py',
                      'startedAt': '2026-11-23T08:00:00Z',
                    },
                    {
                      'id': 'file-1',
                      'taskId': 'output-task',
                      'callId': 'file-call',
                      'kind': 'tool',
                      'name': 'write_file',
                      'status': 'completed',
                      'preview': '写入 · /workspace/outputs/chart.svg',
                      'startedAt': '2026-11-23T08:00:01Z',
                    },
                  ],
                  'proposals': [
                    {
                      'id': 'prop-1',
                      'taskId': 'output-task',
                      'kind': 'document_edit',
                      'baseRevision': 4,
                      'summary': '更新章节总结',
                      'status': 'pending',
                      'preview': '+新增结论一\n+新增结论二\n-旧结论',
                    },
                  ],
                  'workspaceOutputs': [
                    {
                      'id': 'art-1',
                      'fileName': 'architecture.svg',
                      'relativePath': 'outputs/architecture.svg',
                      'role': 'output',
                      'sourceKind': 'explicit',
                      'contentType': 'image/svg+xml',
                      'size': 24576,
                    },
                  ],
                  'materials': [
                    {'id': 'candidate', 'title': '未采用材料'},
                  ],
                  'usedSources': [
                    {
                      'sourceTaskId': 'output-task',
                      'material': {'id': 'm-1', 'title': '设计文档'},
                    },
                  ],
                },
                canEditQueuedGoal: false,
                canChooseSendMode: false,
                standaloneMode: true,
                workflowProgress: null,
                workflowRecovery: const <Widget>[],
                completedAnswerActions: const Text('复制回答'),
                onOpenWorkspace: () {},
                onOpenWorkspaceFile: (path) => openedFile = path,
                onOpenWorkspaceOutput: (item) =>
                    openedOutput = item['id'] as String,
                onLoadHistory: () {},
                onEditQueuedGoal: () {},
                onCancelTask: () {},
                onResumeTask: () {},
                onShowProposal: (proposal) => shownProposal = proposal,
                onShowMaterial: (_) {},
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      // Zero per-task chrome noise.
      expect(find.text('已完成'), findsNothing);
      expect(find.text('工作台'), findsNothing);

      // Auto-collapsed single-line Thought & Action trigger.
      expect(find.text('等待确认 · 更新章节总结'), findsOneWidget);
      expect(find.text('python render.py'), findsNothing);
      await tester.tap(find.byKey(const ValueKey('agent-execution-toggle')));
      await tester.pumpAndSettle();
      expect(find.text('运行代码'), findsOneWidget);
      final log = find.byType(AgentTaskExecution);
      expect(
        find.descendant(of: log, matching: find.text('运行代码')),
        findsOneWidget,
      );
      expect(
        find.descendant(of: log, matching: find.text(r'$ python render.py')),
        findsOneWidget,
      );
      expect(
        find.descendant(of: log, matching: find.text('写入文件')),
        findsOneWidget,
      );
      await tester.tap(find.text('执行计划'));
      await tester.pumpAndSettle();
      expect(find.text('核对来源，复查产物。', findRichText: true), findsOneWidget);
      await tapLabel(tester, '写入文件');
      await tapLabel(tester, 'outputs/chart.svg');
      expect(openedFile, 'outputs/chart.svg');

      // Compact +N -M document proposal summary card.
      expect(find.text('更新章节总结'), findsOneWidget);
      expect(find.text('v4'), findsOneWidget);
      expect(find.text('+2'), findsOneWidget);
      expect(find.text('-1'), findsOneWidget);
      await tapLabel(tester, '查看差异');
      expect(shownProposal?['id'], 'prop-1');

      // Explicit artifact renders directly as a compact card without folder chrome.
      expect(find.text('任务文件（1）'), findsNothing);
      expect(find.text('architecture.svg'), findsOneWidget);
      expect(find.text('SVG 矢量图'), findsOneWidget);
      await tester.tap(find.byKey(const ValueKey('agent-artifact-card-art-1')));
      await tester.pumpAndSettle();
      expect(openedOutput, 'art-1');

      // Quiet collapsible reference sources beside answer actions.
      expect(find.text('设计文档'), findsNothing);
      await tapLabel(tester, '本回答引用了 1 份来源');
      expect(find.text('设计文档'), findsOneWidget);

      await tester.pumpWidget(const SizedBox.shrink());
      await api.events.close();
    },
  );

  testWidgets(
    'AgentProposalReview shows split diff header, version pill, diff counts, and sticky actions',
    (tester) async {
      final api = WorkspaceReviewApi();
      final controller = AgentController(api);
      addTearDown(controller.dispose);
      var adjusted = false;
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: AgentProposalReview(
              controller: controller,
              proposal: api.review,
              isScopeCurrent: () => true,
              beforeDocumentWrite: (_) async => true,
              onClose: () {},
              onAdjust: () => adjusted = true,
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('研究备忘'), findsOneWidget);
      expect(find.text('v4'), findsOneWidget);
      expect(find.text('+1'), findsOneWidget);
      expect(find.text('-1'), findsOneWidget);
      expect(find.text('差异对比'), findsOneWidget);
      expect(find.text('全文预览'), findsOneWidget);
      expect(find.text('让助手调整…'), findsOneWidget);
      expect(find.text('放弃提案'), findsOneWidget);
      expect(find.text('确认写入文章'), findsOneWidget);
      expect(find.textContaining('工作台'), findsNothing);

      await tapLabel(tester, '差异对比');
      expect(find.text('原始研究结论'), findsOneWidget);
      expect(find.text('新的研究结论'), findsOneWidget);

      await tapLabel(tester, '让助手调整…');
      expect(adjusted, isTrue);

      await tester.pumpWidget(const SizedBox.shrink());
      await api.events.close();
    },
  );

  testWidgets(
    'companion attachment cannot stage an article after the account changes',
    (tester) async {
      await tester.binding.setSurfaceSize(const Size(440, 820));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      final api = OutputActionApi();
      var owner = 'owner-a';
      String? unitOpenedOutput;
      final controller = AgentController(api);
      addTearDown(controller.dispose);

      // Direct unit check with standaloneMode: false.
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: AgentRunView(
              api: api,
              controller: controller,
              task: {
                'id': 'output-task',
                'goal': '生成研究材料',
                'status': 'completed',
                'goalRevision': 1,
                'workspaceOutputs': [api.output],
              },
              canEditQueuedGoal: false,
              canChooseSendMode: false,
              standaloneMode: false,
              workflowProgress: null,
              workflowRecovery: const <Widget>[],
              completedAnswerActions: null,
              onOpenWorkspace: () {},
              onOpenWorkspaceFile: (_) {},
              onOpenWorkspaceOutput: (item) =>
                  unitOpenedOutput = item['id'] as String,
              onLoadHistory: () {},
              onEditQueuedGoal: () {},
              onCancelTask: () {},
              onResumeTask: () {},
              onShowProposal: (_) {},
              onShowMaterial: (_) {},
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      await tester.tap(
        find.byKey(const ValueKey('agent-artifact-card-output')),
      );
      await tester.pumpAndSettle();
      expect(unitOpenedOutput, 'output');

      // Integration check inside Companion Side Panel (AgentScreen with onClose).
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: SizedBox(
              width: 390,
              child: AgentScreen(
                api: api,
                onClose: () {},
                authenticatedScope: () => owner,
                submissionStore: _TestSubmissionStore(),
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
      await tapLabel(tester, '测试会话');
      final composerInput = find.byWidgetPredicate(
        (widget) =>
            widget is TextField &&
            (widget.decoration?.hintText?.startsWith('向 Agent 提问') ?? false),
      );
      await tester.enterText(composerInput, '保留未发草稿');
      await tester.tap(
        find.byKey(const ValueKey('agent-artifact-card-output')),
      );
      await tester.pumpAndSettle();
      expect(find.byType(Dialog), findsOneWidget);
      expect(find.text('研究产物', findRichText: true), findsOneWidget);

      await tapLabel(tester, '写入文章');
      await tapLabel(tester, '生成新文章');
      expect(find.text('来源 · research.md · v3'), findsOneWidget);
      expect(find.text('目标 · 新文章草稿'), findsOneWidget);
      await tester.tap(find.byTooltip('移除产物来源'));
      await tester.pumpAndSettle();

      await tester.tap(
        find.byKey(const ValueKey('agent-artifact-card-output')),
      );
      await tester.pumpAndSettle();
      await tapLabel(tester, '写入文章');
      await tapLabel(tester, '插入到已有文章…');
      final search = find.widgetWithText(TextField, '搜索页面标题或内容');
      await tester.enterText(search, '页面甲');
      await tester.testTextInput.receiveAction(TextInputAction.done);
      await tester.pumpAndSettle();

      final detail = Completer<Map<String, Object>>();
      api.pendingDocumentDetail = detail.future;
      await tester.tap(find.widgetWithText(InkWell, '页面甲'));
      await tester.pumpAndSettle();
      owner = 'owner-b';
      detail.complete({'id': 'd', 'title': '页面甲', 'revision': 7});
      await tester.pumpAndSettle();
      expect(find.text('来源 · research.md · v3'), findsNothing);
      expect(find.text('目标 · 页面甲 · r7'), findsNothing);
      expect(api.taskBodies, isEmpty);

      await tester.pumpWidget(const SizedBox.shrink());
      await api.events.close();
      await tester.pump(const Duration(seconds: 31));
    },
  );

  testWidgets(
    'AgentScreen attaches all selected captureIds and submits them together',
    (tester) async {
      await tester.binding.setSurfaceSize(const Size(600, 820));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      final api = QuickApi();
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: AgentScreen(
              api: api,
              onClose: () {},
              authenticatedScope: () => 'owner-a',
              captureIds: const ['cap-1', 'cap-2'],
              submissionStore: _TestSubmissionStore(),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('收集卡片'), findsNWidgets(2));
      final composerInput = find.byWidgetPredicate(
        (widget) =>
            widget is TextField &&
            (widget.decoration?.hintText?.startsWith('向 Agent 提问') ?? false),
      );
      await tester.enterText(composerInput, '请一起整理这两张卡片');
      await tester.tap(find.byTooltip('发送'));
      await tester.pumpAndSettle();

      expect(api.taskBodies, hasLength(1));
      final body = api.taskBodies.single as Map;
      expect(body['contextRefs'], [
        {'refType': 'capture', 'captureId': 'cap-1', 'revision': 0},
        {'refType': 'capture', 'captureId': 'cap-2', 'revision': 0},
      ]);

      await tester.pumpWidget(const SizedBox.shrink());
      await api.events.close();
      await tester.pump(const Duration(seconds: 31));
    },
  );
}
