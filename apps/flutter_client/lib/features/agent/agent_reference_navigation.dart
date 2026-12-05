import 'dart:async';

import 'package:flutter/widgets.dart';
import 'package:go_router/go_router.dart';

import '../../data/api_client.dart';
import '../../ui/core/ui_core.dart';
import '../documents/document_reference.dart';
import '../documents/document_reference_dialog.dart';
import 'agent_controller.dart';
import 'agent_conversation_navigation.dart';
import 'agent_material_viewer.dart';
import 'agent_proposal_flow.dart';
import 'agent_protocol.dart';
import 'agent_workspace_data.dart';

/// Routes task links to the workspace, document, material or approval view.
class AgentReferenceNavigation {
  AgentReferenceNavigation({
    required this._api,
    required this._controller,
    required this._navigation,
    required this._proposals,
    required this._openWorkspace,
    required this._openDocument,
    required this._scrollToTask,
  });

  final ApiClient Function() _api;
  final AgentController _controller;
  final AgentConversationNavigation _navigation;
  final AgentProposalFlow _proposals;
  final Future<void> Function(
    String, {
    String? outputId,
    AgentOutputVersion? outputVersion,
    String? filePath,
  })
  _openWorkspace;
  final ValueChanged<String>? Function() _openDocument;
  final ValueChanged<String> _scrollToTask;

  Future<void> locateAttention(
    BuildContext context,
    String conversationId,
    Map<String, dynamic> target,
  ) async {
    final owner = _navigation.account();
    if (_controller.id != conversationId &&
        !await _navigation.select(conversationId)) {
      return;
    }
    if (!context.mounted || !_navigation.matchesScope(conversationId, owner)) {
      return;
    }
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!context.mounted ||
          !_navigation.matchesScope(conversationId, owner)) {
        return;
      }
      if (target['taskId'] case final String taskId) _scrollToTask(taskId);
      if (target['kind'] == 'approval' && target['proposalId'] is String) {
        unawaited(openProposal(context, {'id': target['proposalId']}));
      }
    });
  }

  Future<void> openSent(BuildContext context, Map<String, dynamic> ref) async {
    if (ref['refType'] != 'document' || ref['documentId'] is! String) {
      open(context, ref);
      return;
    }
    final owner = _navigation.account();
    final target = await showKbDialog<DocumentReference>(
      context: context,
      containsPlatformView: true,
      builder: (_) => DocumentReferenceDialog(
        api: _api(),
        target: (documentId: ref['documentId'] as String, blockId: null),
        pathFor: (_) => '知识库',
        authenticatedScope: _controller.goalOwner,
      ),
    );
    if (context.mounted && owner == _navigation.account() && target != null) {
      _openDocument()?.call(target.documentId);
    }
  }

  void open(BuildContext context, Map<String, dynamic> ref) {
    switch (ref['refType']) {
      case 'output':
        final sourceTaskId = ref['sourceTaskId'];
        final outputId = ref['outputId'];
        if (sourceTaskId is String && sourceTaskId.isNotEmpty) {
          unawaited(
            _openWorkspace(
              sourceTaskId,
              outputId: outputId is String ? outputId : null,
              outputVersion: workspaceOutputVersion(ref),
              filePath: outputId == null && ref['relativePath'] is String
                  ? ref['relativePath'] as String
                  : null,
            ),
          );
        }
      case 'document':
        if (ref['documentId'] case final String id when id.isNotEmpty) {
          _openDocument()?.call(id);
        }
      case 'capture':
        if (ref['captureId'] case final String id when id.isNotEmpty) {
          GoRouter.maybeOf(
            context,
          )?.go(Uri(path: '/captures', queryParameters: {'id': id}).toString());
        }
      case 'material':
        final sourceTaskId = ref['sourceTaskId'];
        final materialId = ref['materialId'];
        if (sourceTaskId is String &&
            sourceTaskId.isNotEmpty &&
            materialId is String &&
            materialId.isNotEmpty) {
          Map<String, dynamic>? matched;
          for (final task
              in _controller.snapshot?.tasks ??
                  const <Map<String, dynamic>>[]) {
            for (final item in agentList(task['materials'])) {
              if (item['id'] == materialId) {
                matched = item;
                break;
              }
            }
            if (matched != null) break;
          }
          unawaited(
            openMaterial(
              context,
              sourceTaskId,
              matched ?? {'id': materialId, 'title': '参考材料'},
            ),
          );
        }
      case 'proposal':
        final proposalId = ref['proposalId'];
        if (proposalId is String && proposalId.isNotEmpty) {
          unawaited(openProposal(context, {'id': proposalId}));
        }
      case 'task':
        final taskId = ref['taskId'];
        if (taskId is String && taskId.isNotEmpty) {
          _scrollToTask(taskId);
        }
      default:
        break;
    }
  }

  Future<void> openMaterial(
    BuildContext context,
    String taskId,
    Map<String, dynamic> material, {
    bool exactSource = false,
  }) {
    final conversation = _controller.id;
    final account = _navigation.account();
    final sourceTaskId = exactSource
        ? taskId
        : agentMaterialSourceTaskId(
            taskId,
            material,
            _controller.snapshot?.visibleRefs ?? const [],
          );
    return showAgentMaterial(
      context,
      repository: AgentWorkspaceRepository(_api()),
      taskId: sourceTaskId,
      material: material,
      isScopeCurrent: () => _navigation.matchesScope(conversation, account),
      onOpenDocument: _openDocument(),
    );
  }

  Future<void> openProposal(
    BuildContext context,
    Map<String, dynamic> proposal,
  ) => _proposals.open(
    context,
    proposal,
    conversationId: _controller.id,
    account: _navigation.account(),
  );
}
