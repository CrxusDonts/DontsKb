import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:uuid/uuid.dart';

import '../../data/api_client.dart';
import 'agent_protocol.dart';

typedef _DecisionKey = ({String proposalId, String action, Object? digest});

class _PendingDecision {
  const _PendingDecision(this.operationId, {this.fingerprint, this.payload});

  final String operationId;
  final String? fingerprint;
  final Map<String, dynamic>? payload;
}

/// Holds the original operation and payload until the server confirms a result.
class AgentProposalDecisions {
  AgentProposalDecisions(this.api, this.onDecision);

  final ApiClient api;
  final ValueChanged<String?> onDecision;
  final _uuid = const Uuid();
  final _pending = <_DecisionKey, _PendingDecision>{};

  bool hasPending(String proposalId) =>
      _pending.keys.any((key) => key.proposalId == proposalId);

  Future<Map<String, dynamic>> read(String id) async =>
      agentMap(await api.get('/api/v1/agent/proposals/$id'));

  Future<Map<String, dynamic>> retry(Map<String, dynamic> proposal) async {
    final id = proposal['id'] as String;
    final matches = _pending.entries
        .where(
          (entry) => entry.key.proposalId == id && entry.value.payload != null,
        )
        .toList();
    if (matches.length != 1) throw StateError('没有可重试的原操作。');
    final entry = matches.single;
    final result = await _send(entry.key, entry.value);
    if (_settled(result)) _pending.remove(entry.key);
    return check(proposal);
  }

  Future<Map<String, dynamic>> check(Map<String, dynamic> proposal) async {
    final id = proposal['id'] as String;
    final entries = _pending.entries
        .where((entry) => entry.key.proposalId == id)
        .toList();
    for (final entry in entries) {
      try {
        await api.get('/api/v1/agent/operations/${entry.value.operationId}');
      } catch (_) {}
    }
    final detail = await read(id);
    if (_settled(agentMap(detail['proposal']))) {
      for (final entry in entries) {
        _pending.remove(entry.key);
      }
    }
    return detail;
  }

  Future<bool> decide(
    Map<String, dynamic> proposal,
    String action, {
    List<Map<String, dynamic>>? answers,
    bool skipped = false,
    String? connectionId,
    String? resource,
  }) async {
    final id = proposal['id'] as String;
    final digest = proposal['digest'] as String;
    final key = (proposalId: id, action: action, digest: digest);
    final fingerprint = jsonEncode([skipped, answers, connectionId, resource]);
    final pending = _pending[key];
    if (pending?.fingerprint != null && pending!.fingerprint != fingerprint) {
      onDecision('上一次操作结果未知，请先核实原操作，不能用不同答案重试。');
      return false;
    }
    final operationId = pending?.operationId ?? _uuid.v4();
    final operation = _PendingDecision(
      operationId,
      fingerprint: fingerprint,
      payload: {
        'operationId': operationId,
        'digest': digest,
        if (action == 'authorize-mcp') ...{
          'connectionId': connectionId,
          'resource': resource,
        },
        if (action == 'respond') ...{
          'skipped': skipped,
          'answers': answers ?? [],
        },
      },
    );
    _pending[key] = operation;
    try {
      final result = await _send(key, operation);
      if (_settled(result)) _pending.remove(key);
      onDecision(null);
      return _applied(result);
    } on ApiException catch (failure) {
      if (action == 'authorize-mcp' &&
          failure.code != 'invalid_response' &&
          const {400, 401, 403, 404, 409, 413}.contains(failure.statusCode)) {
        _pending.remove(key);
        onDecision(failure.message);
        return false;
      }
      onDecision('操作结果可能未知，请重新打开提案核实后重试：$failure');
      return false;
    } catch (e) {
      onDecision('操作结果可能未知，请重新打开提案核实后重试：$e');
      return false;
    }
  }

  Future<Map<String, dynamic>> _send(
    _DecisionKey key,
    _PendingDecision operation,
  ) async => agentMap(
    await api.post(
      '/api/v1/agent/proposals/${key.proposalId}/${key.action}',
      data: operation.payload,
    ),
  );

  bool _applied(Map<String, dynamic> proposal) =>
      proposal['status'] == 'applied' && proposal['receipt'] is Map;

  bool _settled(Map<String, dynamic> proposal) =>
      _applied(proposal) ||
      const [
        'rejected',
        'expired',
        'cancelled',
        'conflicted',
      ].contains(proposal['status']);
}
