import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:uuid/uuid.dart';

import '../../data/api_client.dart';
import 'agent_protocol.dart';

class AgentPolicyController extends ChangeNotifier {
  AgentPolicyController(this.api, {this.conversationId});
  final ApiClient api;
  final String? conversationId;
  final _uuid = const Uuid();
  Map<String, dynamic>? budget, _pendingBudget;
  List<Map<String, dynamic>> grants = [];
  String? error, _grantOperation;
  bool busy = false, _disposed = false;
  void _notify() {
    if (!_disposed) notifyListeners();
  }

  bool get budgetPending => _pendingBudget != null;
  bool get grantPending => _grantOperation != null;
  Future<void> loadBudget() async {
    budget = agentMap(await api.get('/api/v1/agent/execution-settings'));
    _notify();
  }

  Future<void> loadGrants() async {
    final id = conversationId;
    if (id == null) {
      grants = [];
      _notify();
      return;
    }
    grants = agentList(
      await api.get(
        '/api/v1/agent/conversations/${Uri.encodeComponent(id)}/capture-grants',
      ),
    );
    _notify();
  }

  Future<bool> saveBudget(Map<String, dynamic> requested) async {
    if (busy || budget == null) return false;
    final pending = _pendingBudget;
    if (pending != null &&
        jsonEncode(pending['requested']) != jsonEncode(requested)) {
      error = '上次保存结果未知，请以原值重试。';
      _notify();
      return false;
    }
    final bounds = agentMap(budget!['deploymentBounds']);
    for (final entry in {
      'activeMillis': 60000,
      'modelRequests': 1,
      'toolCalls': 1,
      'outputTokens': 16384,
    }.entries) {
      final value = requested[entry.key], max = bounds[entry.key];
      if (value is! int ||
          max is! int ||
          value < entry.value ||
          value > max ||
          (entry.key != 'activeMillis' && value > 2147483647)) {
        error = '执行限制超出允许范围。';
        _notify();
        return false;
      }
    }
    final body = _pendingBudget ??= {
      'operationId': _uuid.v4(),
      'baseRevision': budget!['revision'],
      'requested': Map<String, dynamic>.from(requested),
    };
    busy = true;
    error = null;
    _notify();
    try {
      final result = await api.put(
        '/api/v1/agent/execution-settings',
        data: body,
      );
      if (result is! Map) throw StateError('服务器未返回设置');
      budget = agentMap(result);
      _pendingBudget = null;
      return true;
    } catch (e) {
      if (e is ApiException &&
          e.statusCode != null &&
          e.statusCode! >= 400 &&
          e.statusCode! < 500 &&
          ![408, 429].contains(e.statusCode) &&
          (e.statusCode != 409 ||
              (e.code != null && e.code != 'operation_conflict'))) {
        _pendingBudget = null;
        error = '服务器未接受设置，请重新读取：$e';
      } else {
        error = '保存结果未知，请以原值重试：$e';
      }
      return false;
    } finally {
      busy = false;
      _notify();
    }
  }

  Future<bool> grant() async {
    final id = conversationId;
    if (id == null || busy) return false;
    final op = _grantOperation ??= _uuid.v4();
    busy = true;
    error = null;
    _notify();
    try {
      await api.post(
        '/api/v1/agent/conversations/${Uri.encodeComponent(id)}/capture-grants',
        data: {'operationId': op, 'seconds': 3600},
      );
      _grantOperation = null;
      try {
        await loadGrants();
      } catch (e) {
        error = '授权已提交，但列表读取失败：$e';
      }
      return true;
    } catch (e) {
      if (e is ApiException &&
          e.statusCode != null &&
          e.statusCode! >= 400 &&
          e.statusCode! < 500 &&
          ![408, 409, 429].contains(e.statusCode)) {
        _grantOperation = null;
      }
      error = '授权结果未知或未接受，请重新读取后重试：$e';
      return false;
    } finally {
      busy = false;
      _notify();
    }
  }

  Future<void> revoke(String id) async {
    if (busy) return;
    busy = true;
    error = null;
    _notify();
    try {
      await api.delete(
        '/api/v1/agent/capture-grants/${Uri.encodeComponent(id)}',
      );
      await loadGrants();
    } catch (e) {
      error = '撤销尚未确认，请重新读取：$e';
    } finally {
      busy = false;
      _notify();
    }
  }

  @override
  void dispose() {
    _disposed = true;
    super.dispose();
  }
}
