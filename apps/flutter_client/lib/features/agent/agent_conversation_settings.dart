import 'package:flutter/foundation.dart';

import '../../data/api_client.dart';
import 'agent_effort_options.dart';
import 'agent_protocol.dart';

typedef AgentConversationScopeCheck = ({
  Object? owner,
  bool Function() isCurrent,
});

/// Manages conversation-scoped and draft-level approval mode & reasoning effort
/// settings for [AgentController].
class AgentConversationSettingsCoordinator {
  AgentConversationSettingsCoordinator({
    required this.api,
    required this.goalOwner,
    required this.isDisposed,
    required this.currentId,
    required this.hasCurrentConversation,
    required this.scopeFor,
    required this.readSnapshot,
    required this.writeSnapshot,
    required this.readConversations,
    required this.writeConversations,
    required this.bumpWorkspaceVersion,
    required this.notifyChanged,
  });

  final ApiClient api;
  final Object? Function()? goalOwner;
  final bool Function() isDisposed;
  final String? Function() currentId;
  final bool Function() hasCurrentConversation;
  final AgentConversationScopeCheck Function(String? conversationId) scopeFor;
  final AgentSnapshot? Function() readSnapshot;
  final void Function(AgentSnapshot? next) writeSnapshot;
  final List<Map<String, dynamic>> Function() readConversations;
  final void Function(List<Map<String, dynamic>> next) writeConversations;
  final VoidCallback bumpWorkspaceVersion;
  final VoidCallback notifyChanged;

  Map<String, dynamic>? approvalSettings;
  String? draftApprovalOverride;
  bool approvalModeBusy = false;
  String? approvalModeError;
  bool reasoningEffortBusy = false;
  String? reasoningEffortError;

  bool get hasApprovalConfig =>
      draftApprovalOverride != null || approvalSettings != null;

  String get approvalMode {
    if (hasCurrentConversation()) {
      return readSnapshot()?.conversation['approvalMode'] == 'bypass'
          ? 'bypass'
          : 'default';
    }
    return draftApprovalOverride ??
        (approvalSettings?['defaultMode'] == 'bypass' ? 'bypass' : 'default');
  }

  String? get reasoningEffort =>
      hasCurrentConversation() ? readSnapshot()?.reasoningEffort : null;

  void resetConversation() {
    approvalModeBusy = false;
    approvalModeError = null;
    reasoningEffortBusy = false;
    reasoningEffortError = null;
  }

  Future<bool> setReasoningEffort(String? nextEffort) async {
    final normalized = normalizeAgentEffort(nextEffort);
    if (normalized != null && !isCanonicalAgentEffort(normalized)) {
      return false;
    }
    final conversationId = currentId();
    if (!hasCurrentConversation() || conversationId == null) return false;
    if (reasoningEffortBusy) return false;
    final scope = scopeFor(conversationId);
    reasoningEffortBusy = true;
    reasoningEffortError = null;
    notifyChanged();
    try {
      final updated = agentMap(
        await api.put(
          '/api/v1/agent/conversations/${Uri.encodeComponent(conversationId)}/reasoning-effort',
          data: <String, Object?>{'reasoningEffort': normalized},
        ),
      );
      if (!scope.isCurrent()) return false;
      final rawEffort = updated['reasoningEffort'];
      final resolved = rawEffort is String && isCanonicalAgentEffort(rawEffort)
          ? normalizeAgentEffort(rawEffort)
          : null;
      if (readSnapshot() case final current?) {
        writeSnapshot(
          current.withConversation({
            ...current.conversation,
            ...updated,
            'reasoningEffort': resolved,
          }),
        );
      }
      writeConversations([
        for (final item in readConversations())
          if (item['id'] == conversationId)
            {...item, ...updated, 'reasoningEffort': resolved}
          else
            item,
      ]);
      return true;
    } catch (e) {
      if (scope.isCurrent()) {
        reasoningEffortError = switch (e) {
          ApiException(:final message) when message.trim().isNotEmpty =>
            message.trim(),
          _ => '切换思考强度失败：$e',
        };
      }
      return false;
    } finally {
      reasoningEffortBusy = false;
      if (!isDisposed()) notifyChanged();
    }
  }

  Future<void> loadApprovalSettings() async {
    final owner = goalOwner?.call();
    try {
      final data = agentMap(await api.get('/api/v1/agent/approval-settings'));
      if (isDisposed() || goalOwner?.call() != owner || data.isEmpty) return;
      approvalSettings = data;
      notifyChanged();
    } catch (_) {
      // Keep silent if endpoint is absent or fails during background fetch.
    }
  }

  Future<bool> setApprovalMode(String nextMode) async {
    if (nextMode != 'default' && nextMode != 'bypass') return false;
    final conversationId = currentId();
    if (!hasCurrentConversation() || conversationId == null) {
      draftApprovalOverride = nextMode;
      approvalModeError = null;
      bumpWorkspaceVersion();
      notifyChanged();
      return true;
    }
    if (approvalModeBusy) return false;
    final scope = scopeFor(conversationId);
    approvalModeBusy = true;
    approvalModeError = null;
    notifyChanged();
    try {
      final updated = agentMap(
        await api.put(
          '/api/v1/agent/conversations/${Uri.encodeComponent(conversationId)}/approval-mode',
          data: {'approvalMode': nextMode},
        ),
      );
      if (!scope.isCurrent()) return false;
      final mode = updated['approvalMode'] == 'bypass' ? 'bypass' : 'default';
      if (readSnapshot() case final current?) {
        writeSnapshot(
          current.withConversation({
            ...current.conversation,
            ...updated,
            'approvalMode': mode,
          }),
        );
      }
      writeConversations([
        for (final item in readConversations())
          if (item['id'] == conversationId)
            {...item, ...updated, 'approvalMode': mode}
          else
            item,
      ]);
      return true;
    } catch (e) {
      if (scope.isCurrent()) {
        approvalModeError = '切换审批模式失败：$e';
      }
      return false;
    } finally {
      approvalModeBusy = false;
      if (!isDisposed()) notifyChanged();
    }
  }
}
