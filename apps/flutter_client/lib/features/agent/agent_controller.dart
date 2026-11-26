import 'dart:async';
import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';
import 'package:uuid/uuid.dart';

import '../../data/api_client.dart';
import 'agent_goal_operation.dart';
import 'agent_protocol.dart';
import 'agent_model_profiles.dart';
import 'agent_workflow.dart';
import 'agent_submission_store.dart';

typedef _GoalScope = ({String origin, Object? owner, String conversation});

class AgentController extends ChangeNotifier {
  AgentController(this.api, {this.goalOwner, this.submissionStore});
  final ApiClient api;
  final Object? Function()? goalOwner;
  final AgentSubmissionStore? submissionStore;
  final _uuid = const Uuid();
  List<Map<String, dynamic>> conversations = [];
  AgentSnapshot? snapshot;
  int executionHistoryVersion = 0;
  String? error;
  bool busy = false;
  bool recoveringSubmissions = false;
  bool modelBusy = false;
  Completer<void>? _modelFlight;
  bool _lastModelSuccess = true;
  Map<String, dynamic>? catalog;
  Map<String, dynamic>? conversationModel;
  Map<String, dynamic>? _pendingModel;
  String? _pendingModelConversation;
  Object? _pendingModelOwner;
  bool modelLoaded = false;
  bool _disposed = false;
  int _generation = 0;
  CancelToken? _observation;
  Timer? _listRefreshTimer;
  final Map<String, String> _operations = {};
  final Map<String, String> _operationBodies = {};
  final Map<String, Map<String, dynamic>> _decisionPayloads = {};
  final Map<String, Map<String, dynamic>> _pendingSubmissions = {};
  String? _pendingSubmissionKey;
  String? _pendingSubmissionConversation;
  Object? _pendingSubmissionOwner;
  String? _confirmedSubmissionOperation;
  final List<Future<void> Function()> _queuedSubmissions = [];
  bool get canQueueSubmission =>
      busy && _pendingSubmissionKey != null && pendingSteer == null;
  // The app's authenticated client is shared when the Agent view is reopened.
  static final _goalOperationsByClient =
      Expando<Map<_GoalScope, List<AgentGoalOperation>>>();
  late final _goalOperations = _goalOperationsByClient[api] ??= {};
  _GoalScope? _selectedGoalScope;
  bool get hasPendingTaskSubmission => _pendingSubmissionKey != null;
  bool get hasUnresolvedSubmission =>
      hasPendingTaskSubmission || pendingSteer != null;
  String? get id => snapshot?.conversation['id'] as String?;
  void _notify() {
    if (!_disposed) notifyListeners();
  }

  Future<void> loadList() async {
    try {
      conversations = agentList(await api.get('/api/v1/agent/conversations'));
      error = null;
    } catch (e) {
      error = '$e';
    }
    _notify();
  }

  Future<void> create({Map<String, Object?>? initialModelSelection}) async {
    try {
      final data = agentMap(
        await api.post(
          '/api/v1/agent/conversations',
          data: {
            'operationId': _uuid.v4(),
            'initialModelSelection': ?initialModelSelection,
          },
        ),
      );
      if (data['id'] is String) await select(data['id'] as String);
      unawaited(loadList());
    } catch (e) {
      error = '$e';
      _notify();
    }
  }

  Future<void> select(String conversationId) async {
    final generation = ++_generation;
    final goalScope = _goalScope(conversationId);
    _observation?.cancel();
    snapshot = null;
    _selectedGoalScope = null;
    conversationModel = null;
    modelLoaded = false;
    error = null;
    _notify();
    try {
      final fresh = AgentSnapshot.fromJson(
        await api.get('/api/v1/agent/conversations/$conversationId/snapshot'),
      );
      if (generation != _generation) return;
      _selectedGoalScope = goalScope;
      snapshot = fresh;
      recoveringSubmissions = submissionStore != null;
      _notify();
      await _restoreSubmissions(conversationId, generation);
      if (generation != _generation) return;
      unawaited(loadModels());
      unawaited(_observe(conversationId, generation));
    } catch (e) {
      if (generation == _generation) {
        error = '$e';
        _notify();
      }
    }
  }

  Future<void> _removeStored(
    String conversation,
    Object? owner,
    String operation,
  ) async {
    if (submissionStore == null || owner is! String) return;
    try {
      await submissionStore!.remove(api.origin, owner, conversation, operation);
    } catch (_) {
      /* The server receipt makes a later replay safe. */
    }
  }

  Future<void> _restoreSubmissions(String conversation, int generation) async {
    if (submissionStore == null) return;
    final owner = goalOwner?.call();
    if (owner is! String || owner.isEmpty) {
      if (generation == _generation) {
        error = '账号不可用，无法恢复待发送消息。';
        _notify();
      }
      return;
    }
    try {
      final records = await submissionStore!.list(
        api.origin,
        owner,
        conversation,
      );
      if (_disposed ||
          generation != _generation ||
          goalOwner?.call() != owner ||
          snapshot == null) {
        return;
      }
      for (final record in records) {
        final body = Map<String, dynamic>.from(record)
          ..remove('_localCreatedAt');
        final operation = body['operationId'] as String;
        if (snapshot!.messages.any(
          (m) => m['operationId'] == operation && m['_localPending'] != true,
        )) {
          unawaited(_removeStored(conversation, owner, operation));
          continue;
        }
        final key = 'restored:$operation';
        snapshot = snapshot!.withPendingMessage({
          'id': 'pending:$operation',
          'operationId': operation,
          'conversationId': conversation,
          'role': 'user',
          'kind': 'user_input',
          'content': body['content'],
          'createdAt': record['_localCreatedAt'],
          '_localPending': true,
          '_localQueued': true,
        });
        if (_pendingSubmissionKey == null) {
          _pendingSubmissionKey = key;
          _pendingSubmissions[key] = body;
          _pendingSubmissionConversation = conversation;
          _pendingSubmissionOwner = owner;
          error = '有未确认的消息，请核实并重试。';
        } else {
          _queuedSubmissions.add(() async {
            if (_disposed || id != conversation || goalOwner?.call() != owner) {
              return;
            }
            _pendingSubmissionKey = key;
            _pendingSubmissions[key] = body;
            _pendingSubmissionConversation = conversation;
            _pendingSubmissionOwner = owner;
            await _sendPending(key, body, conversation);
          });
        }
      }
      recoveringSubmissions = false;
      _notify();
    } catch (_) {
      if (!_disposed && generation == _generation) {
        error = '无法读取待发送消息，请重新打开会话后重试。';
        _notify();
      }
    }
  }

  void _confirmObservedSubmission() {
    final key = _pendingSubmissionKey;
    final body = key == null ? null : _pendingSubmissions[key];
    final operation = body?['operationId'];
    if (key == null || operation is! String || snapshot == null) return;
    final confirmed = snapshot!.messages.any(
      (message) =>
          message['operationId'] == operation &&
          message['_localPending'] != true,
    );
    if (!confirmed) return;
    _confirmedSubmissionOperation = operation;
    unawaited(_removeStored(id!, _pendingSubmissionOwner, operation));
    _pendingSubmissions.remove(key);
    _pendingSubmissionKey = null;
    _pendingSubmissionConversation = null;
    if (!busy && _queuedSubmissions.isNotEmpty) {
      unawaited(_queuedSubmissions.removeAt(0)());
    }
  }

  Future<void> _observe(String conversationId, int generation) async {
    final scope = _goalScope(conversationId);
    bool current() =>
        !_disposed &&
        generation == _generation &&
        _goalScope(conversationId) == scope;
    while (current()) {
      final token = CancelToken();
      _observation = token;
      try {
        final stream = api.stream(
          '/api/v1/agent/conversations/$conversationId/events',
          query: {'after': snapshot!.sequence},
          cancelToken: token,
        );
        await for (final event in parseAgentEvents(
          stream,
          conversationId,
        ).timeout(const Duration(seconds: 30))) {
          if (!current()) return;
          snapshot = snapshot!.apply(event);
          _confirmObservedSubmission();
          if ([
            'task',
            'result',
            'approval',
            'error',
            'message',
            'delivery',
          ].contains(event.kind)) {
            _listRefreshTimer?.cancel();
            _listRefreshTimer = Timer(const Duration(milliseconds: 500), () {
              if (!_disposed) loadList();
            });
          }
          if (!recoveringSubmissions) error = null;
          _notify();
        }
        if (_disposed || generation != _generation) return;
        await Future<void>.delayed(const Duration(milliseconds: 250));
      } catch (e) {
        if (_disposed || generation != _generation) return;
        if (e is ResyncRequired || (e is ApiException && e.statusCode == 409)) {
          try {
            final fresh = AgentSnapshot.fromJson(
              await api.get(
                '/api/v1/agent/conversations/$conversationId/snapshot',
              ),
            );
            if (generation != _generation) return;
            snapshot = fresh.retainingActivityFrom(snapshot!);
            _confirmObservedSubmission();
            executionHistoryVersion++;
            error = null;
            _notify();
          } catch (e) {
            if (generation != _generation) return;
            error = '同步失败：$e';
            _notify();
          }
        } else {
          error = '连接中断，正在重试';
          _notify();
        }
        await Future<void>.delayed(const Duration(seconds: 2));
      }
    }
  }

  Future<bool> submit(
    String content, {
    String action = 'auto',
    String? documentId,
    String? captureId,
    List<String> documentIds = const [],
    List<String> captureIds = const [],
    List<Map<String, dynamic>> contextRefs = const [],
    Map<String, dynamic>? targetRef,
    AgentDocumentDraft? documentDraft,
    bool rework = false,
    List<String> skillIds = const [],
    List<String> inputAssetIds = const [],
    AgentWorkflow? workflow,
    ValueChanged<String>? onAcceptedTask,
    ValueChanged<String>? onQueued,
    String? queuedOperationId,
  }) async {
    final conversationId = id;
    final trimmed = content.trim();
    if (conversationId == null || trimmed.isEmpty || recoveringSubmissions) {
      return false;
    }
    final queueing = busy;
    if (queueing && !canQueueSubmission) return false;
    if (pendingSteer != null) return false;
    if (trimmed.length > 18000) {
      error = '发送内容最多 18000 个字符（含选区）。请缩短问题或移除选区。';
      _notify();
      return false;
    }
    final docs = <String>{?documentId, ...documentIds};
    docs.remove(documentDraft?.documentId);
    final captures = <String>{?captureId, ...captureIds};
    final refs = <Map<String, dynamic>>[];
    final seenRefKeys = <String>{};
    void addRef(Map<String, dynamic> ref) {
      final key = agentWorkRefKey(ref);
      if (key == null || seenRefKeys.add(key)) {
        refs.add(ref);
      }
    }

    for (final ref in contextRefs) {
      addRef(Map<String, dynamic>.from(ref));
    }
    for (final ref in [...refs, ?targetRef]) {
      switch (ref['refType']) {
        case 'document':
          docs.remove(ref['documentId']);
        case 'capture':
          captures.remove(ref['captureId']);
      }
    }
    for (final docId in docs) {
      addRef({'refType': 'document', 'documentId': docId, 'revision': 0});
    }
    for (final capId in captures) {
      addRef({'refType': 'capture', 'captureId': capId, 'revision': 0});
    }
    final skills = skillIds.toSet().toList();
    final assets = inputAssetIds.toSet().toList();
    if (workflow != null &&
        (refs.isNotEmpty ||
            targetRef != null ||
            documentDraft != null ||
            skills.isNotEmpty ||
            assets.isNotEmpty)) {
      error = '专用流程仅使用选定的卡片或图表。请先移除其他上下文、技能和附件。';
      _notify();
      return false;
    }
    final workflowPayload = workflow?.toJson();
    final documentDraftPayload = documentDraft?.toJson();
    if (docs.length + captures.length > 5 ||
        refs.length > 10 ||
        skills.length > 5 ||
        assets.length > 5) {
      error = '最多添加 5 个页面或收集，以及 5 个技能。';
      _notify();
      return false;
    }
    final fingerprint = jsonEncode([
      conversationId,
      action,
      trimmed,
      refs,
      targetRef,
      rework,
      skills,
      assets,
      workflowPayload,
      documentDraftPayload,
    ]);
    if (!queueing &&
        _pendingSubmissionKey != null &&
        _pendingSubmissionKey != fingerprint) {
      error = '上次发送结果未知，请返回原会话并使用原内容重试。';
      _notify();
      return false;
    }
    final body = !queueing && _pendingSubmissions.containsKey(fingerprint)
        ? _pendingSubmissions[fingerprint]!
        : <String, dynamic>{
            'operationId': queuedOperationId ?? _uuid.v4(),
            'content': trimmed,
            'action': action,
            if (modelLoaded)
              'expectedSelectionRevision': conversationModel?['revision'] ?? 0,
            if (workflowPayload != null)
              'workflow': workflowPayload
            else ...{
              if (refs.isNotEmpty) 'contextRefs': refs,
              'targetRef': ?targetRef,
              'documentDraft': ?documentDraftPayload,
              if (rework) 'rework': true,
            },
            if (skills.isNotEmpty) 'skillIds': skills,
            if (assets.isNotEmpty) 'executionInputs': {'inputAssetIds': assets},
          };
    final owner = goalOwner?.call();
    if (submissionStore != null &&
        queuedOperationId == null &&
        !_pendingSubmissions.containsKey(fingerprint)) {
      if (owner is! String || owner.isEmpty) {
        error = '当前账号不可用，消息仍保留在输入框。';
        _notify();
        return false;
      }
      try {
        await submissionStore!.write(api.origin, owner, conversationId, {
          ...body,
          '_localCreatedAt': DateTime.now().toUtc().toIso8601String(),
        });
      } catch (_) {
        error = '无法保存待发送消息，内容仍保留在输入框。';
        _notify();
        return false;
      }
      if (_disposed || id != conversationId || goalOwner?.call() != owner) {
        return false;
      }
    }
    if (queueing) {
      final operation = body['operationId'] as String;
      final queued = Completer<bool>();
      snapshot = snapshot?.withPendingMessage({
        'id': 'pending:$operation',
        'operationId': operation,
        'conversationId': conversationId,
        'role': 'user',
        'kind': 'user_input',
        'content': trimmed,
        'createdAt': DateTime.now().toUtc().toIso8601String(),
        '_localPending': true,
        '_localQueued': true,
      });
      onQueued?.call(operation);
      _notify();
      _queuedSubmissions.add(() async {
        if (_disposed ||
            id != conversationId ||
            (goalOwner != null && goalOwner!() != owner)) {
          queued.complete(false);
          return;
        }
        _pendingSubmissionKey = fingerprint;
        _pendingSubmissions[fingerprint] = body;
        _pendingSubmissionConversation = conversationId;
        _pendingSubmissionOwner = owner;
        if (snapshot != null) {
          snapshot = snapshot!.withPendingMessage({
            'id': 'pending:$operation',
            'operationId': operation,
            'conversationId': conversationId,
            'role': 'user',
            'kind': 'user_input',
            'content': trimmed,
            'createdAt': DateTime.now().toUtc().toIso8601String(),
            '_localPending': true,
            '_localQueued': false,
          });
        }
        final result = await _sendPending(
          fingerprint,
          body,
          conversationId,
          onAcceptedTask: onAcceptedTask,
        );
        queued.complete(result);
      });
      if (!busy &&
          _pendingSubmissionKey == null &&
          _queuedSubmissions.isNotEmpty) {
        unawaited(_queuedSubmissions.removeAt(0)());
      }
      return queued.future;
    }
    _pendingSubmissionKey = fingerprint;
    _pendingSubmissions[fingerprint] = body;
    _pendingSubmissionConversation = conversationId;
    _pendingSubmissionOwner = goalOwner?.call();
    if (snapshot != null) {
      snapshot = snapshot!.withPendingMessage({
        'id': 'pending:${body['operationId']}',
        'operationId': body['operationId'],
        'conversationId': conversationId,
        'role': 'user',
        'kind': 'user_input',
        'content': trimmed,
        'createdAt': DateTime.now().toUtc().toIso8601String(),
        '_localPending': true,
        '_localQueued': false,
      });
    }
    onQueued?.call('${body['operationId']}');
    return _sendPending(
      fingerprint,
      body,
      conversationId,
      onAcceptedTask: onAcceptedTask,
    );
  }

  Future<bool> retryPendingSubmission() async {
    final key = _pendingSubmissionKey;
    final conversation = _pendingSubmissionConversation;
    final body = key == null ? null : _pendingSubmissions[key];
    if (key == null ||
        conversation == null ||
        body == null ||
        busy ||
        id != conversation ||
        (goalOwner != null && goalOwner!() != _pendingSubmissionOwner)) {
      return false;
    }
    return _sendPending(key, body, conversation);
  }

  Future<bool> _sendPending(
    String fingerprint,
    Map<String, dynamic> body,
    String conversationId, {
    ValueChanged<String>? onAcceptedTask,
  }) async {
    final owner = _pendingSubmissionOwner;
    bool current() =>
        !_disposed &&
        id == conversationId &&
        (goalOwner == null || goalOwner!() == owner);
    busy = true;
    _notify();
    try {
      final path =
          '/api/v1/agent/conversations/${Uri.encodeComponent(conversationId)}/messages';
      final accepted = agentMap(
        body['action'] == 'auto'
            ? await api.postAgentMessage(path, data: body)
            : await api.post(path, data: body),
      );
      unawaited(_removeStored(conversationId, owner, '${body['operationId']}'));
      _pendingSubmissions.remove(fingerprint);
      if (_pendingSubmissionKey == fingerprint) {
        _pendingSubmissionKey = null;
        _pendingSubmissionConversation = null;
      }
      if (current() && snapshot != null) {
        final user = agentMap(accepted['userMessage']);
        if (user.isNotEmpty) {
          accepted['userMessage'] = {
            ...user,
            'operationId': body['operationId'],
          };
        }
        snapshot = snapshot!.withAcceptedMessages(accepted);
        error = null;
      }
      final acceptedTask = agentMap(accepted['task']);
      final taskId = acceptedTask['id'];
      if (current() && taskId is String && taskId.isNotEmpty) {
        onAcceptedTask?.call(taskId);
      }
      if (current() &&
          conversationModel == null &&
          taskId is String &&
          taskId.isNotEmpty) {
        modelLoaded = false;
        await loadModels();
      }
      return true;
    } catch (e) {
      if (_confirmedSubmissionOperation == body['operationId']) return true;
      final rejected =
          e is ApiException &&
          e.statusCode != null &&
          e.statusCode! >= 400 &&
          e.statusCode! < 500 &&
          ![408, 429].contains(e.statusCode) &&
          (e.statusCode != 409 ||
              (e.code != null && e.code != 'operation_conflict'));
      if (rejected) {
        if (current()) {
          unawaited(
            _removeStored(conversationId, owner, '${body['operationId']}'),
          );
        }
        _pendingSubmissions.remove(fingerprint);
        if (_pendingSubmissionKey == fingerprint) {
          _pendingSubmissionKey = null;
          _pendingSubmissionConversation = null;
        }
        if (current()) {
          snapshot = snapshot?.markMessageFailed('${body['operationId']}');
          if (e.code == 'document_revision_conflict') {
            error = '目标文章已更新。请重新选择目标文章后再发送。';
          } else if (e.code == 'revision_conflict') {
            error = '会话模型选择已变化。请确认模型后重新发送。';
            unawaited(loadModels());
          } else {
            error = '发送未被受理：$e';
          }
        }
      } else if (current()) {
        error = '发送结果尚未确认，请重试原消息：$e';
      }
      return false;
    } finally {
      busy = false;
      _notify();
      if (!_disposed &&
          _pendingSubmissionKey == null &&
          _queuedSubmissions.isNotEmpty) {
        unawaited(_queuedSubmissions.removeAt(0)());
      }
    }
  }

  Future<List<Map<String, dynamic>>> searchReferences({
    String? query,
    String? type,
    int limit = 50,
  }) async {
    final conversationId = id;
    if (conversationId == null) return const [];
    final trimmed = query?.trim();
    return agentList(
      await api.get(
        '/api/v1/agent/conversations/${Uri.encodeComponent(conversationId)}/references',
        query: {
          if (trimmed != null && trimmed.isNotEmpty) 'q': trimmed,
          if (type != null && type.isNotEmpty) 'type': type,
          'limit': limit.clamp(1, 100),
        },
      ),
    );
  }

  _GoalScope? _goalScope(String conversationId) {
    final owner = goalOwner?.call();
    if (goalOwner != null && owner == null) return null;
    return (origin: api.origin, owner: owner, conversation: conversationId);
  }

  List<AgentGoalOperation> get _currentGoalOperations {
    final conversation = id;
    if (conversation == null ||
        _selectedGoalScope != _goalScope(conversation)) {
      return const [];
    }
    return _goalOperations[_selectedGoalScope] ?? const [];
  }

  AgentGoalOperation? get pendingSteer => _currentGoalOperations
      .where((operation) => operation.kind == AgentGoalKind.steer)
      .firstOrNull;

  AgentGoalOperation? pendingEdit(String taskId) => _currentGoalOperations
      .where(
        (operation) =>
            operation.kind == AgentGoalKind.edit &&
            operation.target.taskId == taskId,
      )
      .firstOrNull;

  AgentGoalTarget? get steerableGoal {
    final conversation = id;
    if (conversation == null ||
        _selectedGoalScope == null ||
        _selectedGoalScope != _goalScope(conversation)) {
      return null;
    }
    final tasks = snapshot?.tasks ?? const [];
    final active =
        tasks
            .where((task) => ['running', 'stopping'].contains(task['status']))
            .firstOrNull ??
        tasks
            .where((task) => task['status'] == 'waiting_confirmation')
            .firstOrNull;
    if (active == null ||
        active['workflow'] != null ||
        active['status'] == 'stopping') {
      return null;
    }
    return agentGoalTarget(active);
  }

  bool canEditGoal(Map<String, dynamic> task) =>
      task['status'] == 'queued' &&
      task['workflow'] == null &&
      agentGoalTarget(task) != null;

  Future<void> _refreshGoalTasks(
    String conversation,
    bool Function() current,
  ) async {
    try {
      final fresh = AgentSnapshot.fromJson(
        await api.get(
          '/api/v1/agent/conversations/${Uri.encodeComponent(conversation)}/snapshot',
        ),
      );
      final previous = snapshot;
      if (current() &&
          previous != null &&
          fresh.sequence >= previous.sequence) {
        snapshot = fresh.retainingActivityFrom(previous);
        executionHistoryVersion++;
      }
    } catch (_) {
      // The ordered event stream stays active when the snapshot is unavailable.
    }
  }

  Future<AgentGoalOutcome> changeGoal(
    AgentGoalKind kind,
    AgentGoalTarget target,
    String rawInstruction,
  ) async {
    final conversation = id, scope = _selectedGoalScope;
    final generation = _generation;
    bool current() =>
        !_disposed &&
        generation == _generation &&
        id == conversation &&
        conversation != null &&
        _goalScope(conversation) == scope;
    final instruction = rawInstruction.trim();
    if (busy ||
        conversation == null ||
        scope == null ||
        !current() ||
        instruction.isEmpty ||
        instruction.length > agentGoalLimit ||
        _pendingSubmissionKey != null) {
      return AgentGoalOutcome.rejected;
    }
    final pending = kind == AgentGoalKind.steer
        ? pendingSteer
        : pendingEdit(target.taskId);
    if (pending != null &&
        (pending.target != target || pending.instruction != instruction)) {
      return AgentGoalOutcome.unknown;
    }
    if (pending == null) {
      final allowed = kind == AgentGoalKind.steer
          ? steerableGoal == target
          : snapshot!.tasks.any(
              (task) => canEditGoal(task) && agentGoalTarget(task) == target,
            );
      if (!allowed) {
        error = '任务状态或目标版本已变化，输入已保留。';
        _notify();
        return AgentGoalOutcome.rejected;
      }
    }
    final operation =
        pending ??
        AgentGoalOperation(
          kind: kind,
          target: target,
          operationId: _uuid.v4(),
          instruction: instruction,
        );
    if (pending == null) {
      (_goalOperations[scope] ??= []).add(operation);
    }
    busy = true;
    error = null;
    _notify();
    try {
      if (!current()) return AgentGoalOutcome.unknown;
      var result = AgentGoalOutcome.acknowledged;
      try {
        final Map<String, dynamic> taskReply;
        if (kind == AgentGoalKind.steer) {
          final accepted = agentMap(
            await api.post(
              '/api/v1/agent/conversations/${Uri.encodeComponent(conversation)}/messages',
              data: operation.toSteerMessageRequest(),
            ),
          );
          taskReply = agentMap(accepted['task']);
        } else {
          taskReply = agentMap(
            await api.patch(
              '/api/v1/agent/tasks/${Uri.encodeComponent(target.taskId)}',
              data: operation.toRequest(),
            ),
          );
        }
        final revision = taskReply['goalRevision'];
        if (taskReply['id'] != target.taskId ||
            revision is! int ||
            revision <= target.revision) {
          throw const FormatException('任务操作缺少确认回执');
        }
      } catch (failure) {
        result =
            failure is ApiException &&
                failure.code != 'invalid_response' &&
                ([400, 404, 409, 413].contains(failure.statusCode) ||
                    [
                      'agent_model_unavailable',
                      'agent_sandbox_unavailable',
                    ].contains(failure.code))
            ? AgentGoalOutcome.rejected
            : AgentGoalOutcome.unknown;
      }
      if (!current()) return AgentGoalOutcome.unknown;
      if (result == AgentGoalOutcome.unknown) {
        error = '任务操作尚未确认。输入已保留，重试将沿用同一操作标识。';
        return result;
      }
      final remaining = _goalOperations[scope];
      remaining?.remove(operation);
      if (remaining?.isEmpty == true) _goalOperations.remove(scope);
      await _refreshGoalTasks(conversation, current);
      if (!current()) return AgentGoalOutcome.unknown;
      if (result == AgentGoalOutcome.rejected) {
        error = '服务端未受理操作。请检查任务状态和目标版本，输入已保留。';
      }
      return result;
    } finally {
      busy = false;
      _notify();
    }
  }

  Future<void> loadModels() async {
    final conversationId = id;
    if (conversationId == null) return;
    final generation = _generation;
    final owner = goalOwner?.call();
    bool current() =>
        !_disposed &&
        id == conversationId &&
        _generation == generation &&
        (goalOwner == null || goalOwner!() == owner);
    try {
      final results = await Future.wait([
        readAgentModelCatalog(api),
        api.get('/api/v1/agent/conversations/$conversationId/model'),
      ]);
      final models = results[0] as AgentModelCatalog;
      final model = results[1];
      if (!current()) return;
      catalog = models.forPicker();
      final fresh = model == null ? null : agentMap(model);
      final currentRevision = conversationModel?['revision'] as int? ?? 0;
      final freshRevision = fresh?['revision'] as int? ?? 0;
      if (freshRevision >= currentRevision) conversationModel = fresh;
      modelLoaded = true;
      _notify();
    } catch (e) {
      if (current()) {
        error = '加载模型失败：$e';
        _notify();
      }
    }
  }

  Future<void> chooseModel(String profileId, {bool retry = false}) async {
    final conversationId = id, currentCatalog = catalog;
    final generation = _generation;
    final owner = goalOwner?.call();
    bool current() =>
        !_disposed &&
        id == conversationId &&
        _generation == generation &&
        (goalOwner == null || goalOwner!() == owner);
    if (_pendingModel != null &&
        goalOwner != null &&
        _pendingModelOwner != owner) {
      _pendingModel = null;
      _pendingModelConversation = null;
    }
    if (conversationId == null ||
        currentCatalog == null ||
        !modelLoaded ||
        modelBusy) {
      return;
    }
    if (_pendingModel != null &&
        (!retry || _pendingModelConversation != conversationId)) {
      error = '上次模型切换结果未知，请先重试原操作。';
      _notify();
      return;
    }
    Map<String, dynamic>? body = _pendingModel;
    if (body == null) {
      final matches = agentList(currentCatalog['items']).where(
        (p) =>
            p['id'] == profileId &&
            p['enabled'] == true &&
            p['archived'] != true,
      );
      if (matches.isEmpty) return;
      final profile = matches.first;
      body = {
        'operationId': _uuid.v4(),
        'baseSelectionRevision': conversationModel?['revision'] ?? 0,
        'selection': {
          'source': 'personal',
          'profileId': profile['id'],
          'expectedModelVersion': profile['configurationVersionId'],
          'expectedRevision': profile['revision'],
          'catalogRevision': currentCatalog['revision'],
        },
      };
      _pendingModel = body;
      _pendingModelConversation = conversationId;
      _pendingModelOwner = owner;
    }
    modelBusy = true;
    _lastModelSuccess = false;
    final flight = Completer<void>();
    _modelFlight = flight;
    _notify();
    try {
      final result = await api.put(
        '/api/v1/agent/conversations/$conversationId/model',
        data: body,
      );
      if (result == null) throw StateError('未返回模型选择结果');
      _pendingModel = null;
      _pendingModelConversation = null;
      if (current()) {
        conversationModel = agentMap(result);
        _lastModelSuccess = true;
        error = null;
      }
    } catch (e) {
      if (current()) {
        if (e is ApiException &&
            e.statusCode != null &&
            e.statusCode! >= 400 &&
            e.statusCode! < 500 &&
            ![408, 429].contains(e.statusCode) &&
            e.code != 'operation_conflict') {
          _pendingModel = null;
          _pendingModelConversation = null;
          error = '模型切换未成功，请重新选择：$e';
          unawaited(loadModels());
        } else {
          error = '模型切换结果未知，请重试原操作：$e';
        }
      }
    } finally {
      modelBusy = false;
      if (!flight.isCompleted) flight.complete();
      if (identical(_modelFlight, flight)) _modelFlight = null;
      _notify();
    }
  }

  Future<bool> waitForModel() async {
    await _modelFlight?.future;
    return modelLoaded && !hasPendingModel && _lastModelSuccess;
  }

  bool get hasPendingModel =>
      _pendingModel != null &&
      _pendingModelConversation == id &&
      (goalOwner == null || goalOwner!() == _pendingModelOwner);

  bool hasPendingDecision(String proposalId) =>
      _operations.keys.any((key) => key.startsWith('$proposalId:'));
  Future<Map<String, dynamic>> retryDecision(
    Map<String, dynamic> proposal,
  ) async {
    final proposalId = proposal['id'] as String;
    final matches = _decisionPayloads.keys
        .where((key) => key.startsWith('$proposalId:'))
        .toList();
    if (matches.length != 1) throw StateError('没有可重试的原操作。');
    final key = matches.single, action = key.split(':')[1];
    final result = agentMap(
      await api.post(
        '/api/v1/agent/proposals/$proposalId/$action',
        data: _decisionPayloads[key],
      ),
    );
    if ([
          'rejected',
          'expired',
          'cancelled',
          'conflicted',
        ].contains(result['status']) ||
        (result['status'] == 'applied' && result['receipt'] is Map)) {
      _operations.remove(key);
      _operationBodies.remove(key);
      _decisionPayloads.remove(key);
    }
    return checkDecision(proposal);
  }

  Future<Map<String, dynamic>> checkDecision(
    Map<String, dynamic> proposal, {
    bool reconcile = false,
  }) async {
    final proposalId = proposal['id'] as String;
    final entries = _operations.entries
        .where((entry) => entry.key.startsWith('$proposalId:'))
        .toList();
    for (final entry in entries) {
      try {
        await api.get('/api/v1/agent/operations/${entry.value}');
      } catch (_) {}
    }
    if (reconcile) {
      final key = '$proposalId:reconcile:${proposal['digest']}';
      final op = _operations.putIfAbsent(key, _uuid.v4);
      await api.post(
        '/api/v1/agent/proposals/$proposalId/reconcile',
        data: {'operationId': op, 'digest': proposal['digest']},
      );
      _operations.remove(key);
    }
    final detail = await this.proposal(proposalId);
    final current = agentMap(detail['proposal']);
    if ([
          'rejected',
          'expired',
          'cancelled',
          'conflicted',
        ].contains(current['status']) ||
        (current['status'] == 'applied' && current['receipt'] is Map)) {
      for (final entry in entries) {
        _operations.remove(entry.key);
        _operationBodies.remove(entry.key);
        _decisionPayloads.remove(entry.key);
      }
    }
    return detail;
  }

  Future<void> cancelTask(Map<String, dynamic> task) async {
    final taskId = task['id'];
    if (taskId is! String || taskId.isEmpty) return;
    try {
      await api.post(
        '/api/v1/agent/tasks/${Uri.encodeComponent(taskId)}/cancel',
      );
    } catch (e) {
      error = '$e';
      _notify();
    }
  }

  Future<void> resumeTask(Map<String, dynamic> task) async {
    final conversationId = id;
    final target = agentGoalTarget(task);
    if (conversationId == null || target == null) return;
    try {
      final accepted = agentMap(
        await api.post(
          '/api/v1/agent/conversations/${Uri.encodeComponent(conversationId)}/messages',
          data: {
            'operationId': _uuid.v4(),
            'action': 'resume',
            'targetTaskId': target.taskId,
            'expectedGoalRevision': target.revision,
          },
        ),
      );
      if (!_disposed && id == conversationId && snapshot != null) {
        snapshot = snapshot!.withAcceptedMessages(accepted);
        error = null;
        _notify();
      }
    } catch (e) {
      error = '$e';
      _notify();
    }
  }

  Future<Map<String, dynamic>> proposal(String id) async =>
      agentMap(await api.get('/api/v1/agent/proposals/$id'));
  Future<bool> decide(
    Map<String, dynamic> proposal,
    String action, {
    List<Map<String, dynamic>>? answers,
    bool skipped = false,
  }) async {
    final id = proposal['id'] as String, digest = proposal['digest'] as String;
    final key = '$id:$action:$digest';
    final fingerprint = jsonEncode({'skipped': skipped, 'answers': answers});
    if (_operationBodies.containsKey(key) &&
        _operationBodies[key] != fingerprint) {
      error = '上一次操作结果未知，请先核实原操作，不能用不同答案重试。';
      _notify();
      return false;
    }
    final op = _operations.putIfAbsent(key, _uuid.v4);
    _operationBodies[key] = fingerprint;
    _decisionPayloads[key] = {
      'operationId': op,
      'digest': digest,
      if (action == 'respond') ...{
        'skipped': skipped,
        'answers': answers ?? [],
      },
    };
    try {
      final result = agentMap(
        await api.post(
          '/api/v1/agent/proposals/$id/$action',
          data: _decisionPayloads[key],
        ),
      );
      final applied = result['status'] == 'applied' && result['receipt'] is Map;
      if (applied ||
          [
            'rejected',
            'expired',
            'cancelled',
            'conflicted',
          ].contains(result['status'])) {
        _operations.remove(key);
        _operationBodies.remove(key);
        _decisionPayloads.remove(key);
      }
      error = null;
      _notify();
      return applied;
    } catch (e) {
      error = '操作结果可能未知，请重新打开提案核实后重试：$e';
    }
    _notify();
    return false;
  }

  Future<void> loadHistory(Map<String, dynamic> task) async {
    final original = snapshot;
    final history = agentMap(task['messageHistory']);
    final cursor = history['nextCursor'];
    if (original == null || cursor is! String) return;
    try {
      final page = agentMap(
        await api.get(
          '/api/v1/agent/tasks/${task['id']}/messages',
          query: {'cursor': cursor},
        ),
      );
      if (snapshot?.conversation['id'] != original.conversation['id']) return;
      final current = snapshot!;
      final tasks = current.tasks.map((item) {
        if (item['id'] != task['id']) return item;
        final h = agentMap(item['messageHistory']);
        if (h['nextCursor'] != cursor) return item;
        final merged = <String, Map<String, dynamic>>{};
        for (final m in [
          ...agentList(page['items']),
          ...agentList(h['items']),
        ]) {
          if (m['id'] is String) merged[m['id'] as String] = m;
        }
        return {
          ...item,
          'messageHistory': {
            ...h,
            'items': merged.values.toList(),
            'nextCursor': page['nextCursor'],
          },
        };
      }).toList();
      snapshot = AgentSnapshot(
        current.conversation,
        tasks,
        current.sequence,
        messages: current.messages,
        visibleRefs: current.visibleRefs,
      );
      _notify();
    } catch (e) {
      error = '加载历史失败：$e';
      _notify();
    }
  }

  @override
  void dispose() {
    _disposed = true;
    _generation++;
    _observation?.cancel();
    _listRefreshTimer?.cancel();
    for (final queued in _queuedSubmissions) {
      unawaited(queued());
    }
    _queuedSubmissions.clear();
    super.dispose();
  }
}
