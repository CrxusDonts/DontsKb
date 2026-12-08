import 'dart:math' as math;
import 'dart:ui' show SemanticsRole;

// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../app/responsive_layout.dart';
import '../../ui/core/ui_core.dart';
import 'agent_controller.dart';
import 'agent_conversation_draft.dart';
import 'agent_goal_operation.dart';
import 'agent_proposal_review.dart';
import 'agent_protocol.dart';
import 'agent_system_action_card.dart';
import 'agent_ui_kit.dart';
import 'agent_user_input_card.dart';
import 'agent_mcp_access_card.dart';

typedef AgentProposalReviewActions = ({
  Future<bool> Function(String)? beforeDocumentWrite,
  ValueChanged<String>? onOpenDocument,
  VoidCallback? onBusinessApplied,
});

class AgentProposalFlow {
  AgentProposalFlow({
    required this._controller,
    required this._draft,
    required this._isScopeCurrent,
    required this._openInWorkspace,
    required this._reviewActions,
    required this._canAdjust,
    required this._onNotice,
    required this._focusComposer,
    this.onOpenCapture,
    this.onOpenWorkRef,
  });

  final AgentController _controller;
  final AgentConversationDraft _draft;
  final bool Function(String?, Object?) _isScopeCurrent;
  final Future<void> Function(String taskId, String proposalId)
  _openInWorkspace;
  final AgentProposalReviewActions Function() _reviewActions;
  final bool Function() _canAdjust;
  final ValueChanged<String> _onNotice;
  final VoidCallback _focusComposer;
  final ValueChanged<String>? onOpenCapture;
  final ValueChanged<Map<String, dynamic>>? onOpenWorkRef;

  Future<void> open(
    BuildContext context,
    Map<String, dynamic> proposal, {
    required String? conversationId,
    required Object? account,
  }) async {
    final id = proposal['id'];
    bool current() => _isScopeCurrent(conversationId, account);
    if (id is! String || !current()) return;

    final task = _controller.snapshot?.tasks
        .where(
          (task) => agentList(task['proposals']).any(
            (item) =>
                item['id'] == id &&
                (item['kind'] == 'document_edit' ||
                    item['kind'] == 'document_create'),
          ),
        )
        .firstOrNull;
    if (task?['id'] case final String taskId) {
      await _openInWorkspace(taskId, id);
      return;
    }

    await showKbDialog<void>(
      context: context,
      containsPlatformView: true,
      builder: (context) => ensureKbShadTheme(
        context,
        child: KbAsyncView<Map<String, dynamic>>(
          load: () async {
            if (!current()) throw StateError('当前会话已变化。');
            final detail = await _controller.proposal(id);
            if (!current() || agentMap(detail['proposal'])['id'] != id) {
              throw StateError('提案已变更。');
            }
            return detail;
          },
          loadingLabel: '正在加载提案…',
          errorLabel: '无法加载提案',
          pendingFrame: (context, body) => ShadDialog(
            constraints: const BoxConstraints(maxWidth: 640, maxHeight: 500),
            title: const Text('提案'),
            actions: [
              ShadButton.ghost(
                onPressed: () => Navigator.pop(context),
                child: const Text('关闭'),
              ),
            ],
            child: body,
          ),
          builder: (context, detail) {
            final candidate = agentMap(detail['proposal']);
            final viewport = MediaQuery.sizeOf(context);
            final compact = isCompactViewport(context);
            final insetPadding = compact
                ? const EdgeInsets.all(12)
                : const EdgeInsets.symmetric(horizontal: 24, vertical: 24);
            if (candidate['kind'] == 'user_input' ||
                candidate['kind'] == 'mcp_access' ||
                candidate['kind'] == 'system_action') {
              final actions = _reviewActions();
              return Dialog(
                insetPadding: insetPadding,
                semanticsRole: SemanticsRole.alertDialog,
                child: ConstrainedBox(
                  constraints: BoxConstraints(
                    maxWidth: math.min(
                      math.max(0.0, viewport.width - 24),
                      648.0,
                    ),
                  ),
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Flexible(
                        child: SingleChildScrollView(
                          padding: EdgeInsets.fromLTRB(
                            compact ? 16 : 24,
                            20,
                            compact ? 16 : 24,
                            20,
                          ),
                          child: candidate['kind'] == 'mcp_access'
                              ? AgentMcpAccessCard(
                                  controller: _controller,
                                  proposal: candidate,
                                  initialDetail: detail,
                                )
                              : candidate['kind'] == 'system_action'
                              ? AgentSystemActionCard(
                                  controller: _controller,
                                  proposal: candidate,
                                  initialDetail: detail,
                                  onOpenDocument: actions.onOpenDocument,
                                  onOpenCapture: onOpenCapture,
                                  onOpenWorkRef: onOpenWorkRef,
                                  onApplied: (_) =>
                                      actions.onBusinessApplied?.call(),
                                )
                              : AgentUserInputCard(
                                  controller: _controller,
                                  proposal: candidate,
                                  initialDetail: detail,
                                ),
                        ),
                      ),
                      Padding(
                        padding: EdgeInsets.fromLTRB(
                          compact ? 16 : 24,
                          0,
                          compact ? 16 : 24,
                          20,
                        ),
                        child: Align(
                          alignment: Alignment.centerRight,
                          child: ShadButton.ghost(
                            onPressed: () => Navigator.pop(context),
                            child: const Text('关闭'),
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              );
            }
            return Dialog(
              insetPadding: insetPadding,
              child: ConstrainedBox(
                constraints: BoxConstraints(
                  maxWidth: math.min(math.max(0.0, viewport.width - 24), 680.0),
                  maxHeight: math.min(
                    math.max(0.0, viewport.height * 0.86),
                    680.0,
                  ),
                ),
                child: buildReview(
                  candidate,
                  () => Navigator.pop(context),
                  conversationId: conversationId,
                  account: account,
                  initial: detail,
                ),
              ),
            );
          },
        ),
      ),
    );
  }

  AgentProposalReview buildReview(
    Map<String, dynamic> proposal,
    VoidCallback close, {
    required String? conversationId,
    required Object? account,
    Map<String, dynamic>? initial,
    bool embedded = false,
    VoidCallback? closeForAdjustment,
  }) {
    Map<String, dynamic>? owner() => _controller.snapshot?.tasks
        .where(
          (task) =>
              task['id'] == proposal['taskId'] &&
              task['goalRevision'] == proposal['goalRevision'],
        )
        .firstOrNull;
    bool current() => _isScopeCurrent(conversationId, account);
    final task = owner();
    final workflow = agentMap(task?['workflow']);
    final blockId = workflow['blockId'];
    final actions = _reviewActions();

    return AgentProposalReview(
      controller: _controller,
      proposal: proposal,
      initialDetail: initial,
      isScopeCurrent: current,
      beforeDocumentWrite: actions.beforeDocumentWrite,
      onOpenDocument: actions.onOpenDocument,
      onBusinessApplied: actions.onBusinessApplied,
      onClose: close,
      embedded: embedded,
      diagramBlockId:
          workflow['type'] == 'replace_article_diagram' && blockId is String
          ? blockId
          : null,
      onAdjust: task != null && task['workflow'] == null
          ? () {
              if (!current()) return;
              final latest = owner();
              if (latest == null || latest['workflow'] != null) return;
              if (!_appendAdjustment(
                latest['status'] == 'waiting_confirmation'
                    ? agentGoalTarget(latest)
                    : null,
              )) {
                return;
              }
              (closeForAdjustment ?? close)();
              WidgetsBinding.instance.addPostFrameCallback((_) {
                if (current()) _focusComposer();
              });
            }
          : null,
    );
  }

  bool _appendAdjustment(AgentGoalTarget? target) {
    final value = _draft.input.value;
    if (!_canAdjust() ||
        (value.composing.isValid && !value.composing.isCollapsed)) {
      _onNotice('请先完成当前输入或发送，再调整要求。');
      return false;
    }
    const prompt = '请调整：';
    final text = value.text.isEmpty ? prompt : '${value.text}\n\n$prompt';
    if ((_draft.excerpt?.quoteWith(text) ?? text).trim().length >
        agentGoalLimit) {
      _onNotice('调整要求会超过 18,000 字符上限，请缩短草稿。原稿已保留。');
      return false;
    }
    _draft.adjustmentTarget = target;
    _draft.input.value = TextEditingValue(
      text: text,
      selection: TextSelection.collapsed(offset: text.length),
    );
    _focusComposer();
    return true;
  }
}
