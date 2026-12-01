import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:uuid/uuid.dart';

import '../../data/api_client.dart';
import 'agent_feedback.dart';
import 'agent_model_profiles.dart';
import 'agent_protocol.dart';

class AgentConversationModelSelection {
  AgentConversationModelSelection({
    required this.api,
    required this.accountScoped,
    required this.onChanged,
    required this.feedback,
  });

  final ApiClient api;
  final bool accountScoped;
  final VoidCallback onChanged;
  final AgentFeedback feedback;
  final _uuid = const Uuid();
  bool busy = false;
  Completer<void>? _modelFlight;
  bool _lastModelSuccess = true;
  Map<String, dynamic>? catalog;
  Map<String, dynamic>? conversationModel;
  Map<String, dynamic>? _pendingModel;
  String? _pendingModelConversation;
  Object? _pendingModelOwner;
  bool loaded = false;

  void resetConversation() {
    conversationModel = null;
    invalidate();
  }

  void invalidate() {
    loaded = false;
  }

  Future<void> load(
    String? conversationId,
    ({Object? owner, bool Function() isCurrent}) scope,
  ) async {
    if (conversationId == null) return;
    try {
      final results = await Future.wait([
        readAgentModelCatalog(api),
        api.get('/api/v1/agent/conversations/$conversationId/model'),
      ]);
      final models = results[0] as AgentModelCatalog;
      final model = results[1];
      if (!scope.isCurrent()) return;
      catalog = models.forPicker();
      final fresh = model == null ? null : agentMap(model);
      final currentRevision = conversationModel?['revision'] as int? ?? 0;
      final freshRevision = fresh?['revision'] as int? ?? 0;
      if (freshRevision >= currentRevision) conversationModel = fresh;
      loaded = true;
      feedback.set(AgentFeedbackSource.modelCatalog, null);
      onChanged();
    } catch (e) {
      if (scope.isCurrent()) {
        feedback.set(
          AgentFeedbackSource.modelCatalog,
          '加载模型失败：$e',
          retry: () async {
            if (scope.isCurrent()) await load(conversationId, scope);
          },
        );
        onChanged();
      }
    }
  }

  Future<void> choose(
    String? conversationId,
    ({Object? owner, bool Function() isCurrent}) scope,
    String profileId, {
    required bool retry,
  }) async {
    final currentCatalog = catalog;
    final owner = scope.owner;
    if (_pendingModel != null && accountScoped && _pendingModelOwner != owner) {
      _pendingModel = null;
      _pendingModelConversation = null;
    }
    if (conversationId == null || currentCatalog == null || !loaded || busy) {
      return;
    }
    if (_pendingModel != null &&
        (!retry || _pendingModelConversation != conversationId)) {
      feedback.set(AgentFeedbackSource.modelSelection, '上次模型切换结果未知，请先重试原操作。');
      onChanged();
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
    busy = true;
    _lastModelSuccess = false;
    final flight = Completer<void>();
    _modelFlight = flight;
    onChanged();
    try {
      final result = await api.put(
        '/api/v1/agent/conversations/$conversationId/model',
        data: body,
      );
      if (result == null) throw StateError('未返回模型选择结果');
      _pendingModel = null;
      _pendingModelConversation = null;
      if (scope.isCurrent()) {
        conversationModel = agentMap(result);
        _lastModelSuccess = true;
        feedback.set(AgentFeedbackSource.modelSelection, null);
      }
    } catch (e) {
      if (scope.isCurrent()) {
        if (e is ApiException &&
            e.statusCode != null &&
            e.statusCode! >= 400 &&
            e.statusCode! < 500 &&
            ![408, 429].contains(e.statusCode) &&
            e.code != 'operation_conflict') {
          _pendingModel = null;
          _pendingModelConversation = null;
          feedback.set(AgentFeedbackSource.modelSelection, '模型切换未成功，请重新选择：$e');
          unawaited(load(conversationId, scope));
        } else {
          feedback.set(
            AgentFeedbackSource.modelSelection,
            '模型切换结果未知，请重试原操作：$e',
          );
        }
      }
    } finally {
      busy = false;
      if (!flight.isCompleted) flight.complete();
      if (identical(_modelFlight, flight)) _modelFlight = null;
      onChanged();
    }
  }

  Future<bool> waitFor(bool Function() hasPendingSelection) async {
    await _modelFlight?.future;
    return loaded && !hasPendingSelection() && _lastModelSuccess;
  }

  bool hasPending(String? conversationId, Object? owner) =>
      _pendingModel != null &&
      _pendingModelConversation == conversationId &&
      (!accountScoped || owner == _pendingModelOwner);
}
