// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';
import 'agent_proposal_review_helpers.dart';

class AgentProposalReviewFooter extends StatelessWidget {
  const AgentProposalReviewFooter({
    super.key,
    required this.proposal,
    required this.status,
    required this.statusMeta,
    required this.pending,
    required this.applied,
    required this.unknown,
    required this.receipt,
    required this.create,
    required this.edit,
    required this.mcpAction,
    required this.native,
    required this.validPreview,
    required this.enabled,
    required this.current,
    required this.reading,
    required this.busy,
    required this.verifyingAssets,
    required this.assetsReady,
    required this.previewReady,
    required this.previewFailed,
    required this.verifyRequired,
    required this.hasArtifactFailures,
    required this.hasBeforeDocumentWrite,
    required this.onClose,
    required this.onOpenDocument,
    required this.onAdjust,
    required this.onRead,
    required this.onDecide,
  });

  final Map<String, dynamic> proposal;
  final Object? status;
  final ({String label, KbStatusTone tone}) statusMeta;
  final bool pending;
  final bool applied;
  final bool unknown;
  final Map<String, dynamic> receipt;
  final bool create;
  final bool edit;
  final bool mcpAction;
  final Map<String, dynamic>? native;
  final bool validPreview;
  final bool enabled;
  final bool current;
  final bool reading;
  final bool busy;
  final bool verifyingAssets;
  final bool assetsReady;
  final bool previewReady;
  final bool previewFailed;
  final bool verifyRequired;
  final bool hasArtifactFailures;
  final bool hasBeforeDocumentWrite;
  final VoidCallback onClose;
  final ValueChanged<String>? onOpenDocument;
  final VoidCallback? onAdjust;
  final VoidCallback onRead;
  final void Function(String action, {bool retry}) onDecide;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final openDocumentButton =
        receipt['targetId'] is String &&
            onOpenDocument != null &&
            (edit || create)
        ? ShadButton.outline(
            size: ShadButtonSize.sm,
            onPressed: !current
                ? null
                : () {
                    onClose();
                    onOpenDocument!(receipt['targetId'] as String);
                  },
            leading: const Icon(LucideIcons.externalLink, size: 13),
            child: const Text('打开文章'),
          )
        : null;

    if (applied && !pending && !unknown) {
      return Container(
        color: kb.readingSurfaceSolid,
        padding: const EdgeInsets.fromLTRB(14, 9, 14, 10),
        child: Row(
          children: <Widget>[
            KbStatusPill(label: statusMeta.label, tone: statusMeta.tone),
            if (receipt.isNotEmpty) ...<Widget>[
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  formatProposalReceiptLabel(
                    receipt,
                    create: create,
                    mcp: mcpAction,
                  ),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted),
                ),
              ),
            ] else
              const Spacer(),
            ?openDocumentButton,
          ],
        ),
      );
    }

    final waitingPreview = native != null && !previewReady && !previewFailed;
    final canConfirm =
        enabled &&
        !verifyRequired &&
        !verifyingAssets &&
        assetsReady &&
        !hasArtifactFailures &&
        validPreview &&
        (!edit || hasBeforeDocumentWrite);

    final String primaryLabel;
    final bool showPrimarySpinner;
    if (busy) {
      primaryLabel = create || edit ? '写入中…' : '执行中…';
      showPrimarySpinner = true;
    } else if (reading) {
      primaryLabel = '读取中…';
      showPrimarySpinner = true;
    } else if (verifyingAssets) {
      primaryLabel = '校验附件…';
      showPrimarySpinner = true;
    } else if (waitingPreview) {
      primaryLabel = '准备预览…';
      showPrimarySpinner = true;
    } else {
      primaryLabel = create || edit ? '确认写入文章' : '确认执行';
      showPrimarySpinner = false;
    }

    return Container(
      color: kb.readingSurfaceSolid,
      padding: const EdgeInsets.fromLTRB(14, 10, 14, 12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          if (!pending || receipt.isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: Row(
                children: <Widget>[
                  KbStatusPill(
                    label: statusMeta.label,
                    tone: statusMeta.tone,
                    showDot: pending,
                  ),
                  if (receipt.isNotEmpty) ...<Widget>[
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        formatProposalReceiptLabel(
                          receipt,
                          create: create,
                          mcp: mcpAction,
                        ),
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted),
                      ),
                    ),
                  ],
                ],
              ),
            ),
          if (mcpAction && status == 'unknown')
            Padding(
              padding: const EdgeInsets.only(bottom: 6),
              child: Text(
                '请到外部服务核对结果。',
                style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted),
              ),
            ),
          if (pending && edit && !hasBeforeDocumentWrite)
            Padding(
              padding: const EdgeInsets.only(bottom: 6),
              child: Text(
                '请从支持文章编辑状态检查的入口确认。',
                style: kb.uiTextStyle(fontSize: 12, color: kb.warning),
              ),
            ),
          Wrap(
            spacing: 8,
            runSpacing: 6,
            alignment: WrapAlignment.spaceBetween,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: <Widget>[
              Wrap(
                spacing: 6,
                runSpacing: 6,
                crossAxisAlignment: WrapCrossAlignment.center,
                children: <Widget>[
                  if ((create || edit) &&
                      onAdjust != null &&
                      (pending || status == 'conflicted'))
                    ShadButton.outline(
                      size: ShadButtonSize.sm,
                      onPressed: enabled && !unknown && !verifyRequired
                          ? onAdjust
                          : null,
                      child: Text(pending ? '让助手调整…' : '重新准备'),
                    ),
                  if (previewFailed)
                    ShadButton.outline(
                      size: ShadButtonSize.sm,
                      onPressed: reading || busy ? null : onRead,
                      child: const Text('重新读取'),
                    ),
                  ?openDocumentButton,
                  if (unknown || status == 'unknown' || status == 'executing')
                    ShadButton.outline(
                      size: ShadButtonSize.sm,
                      onPressed: enabled ? () => onDecide('check') : null,
                      child: const Text('核实结果'),
                    ),
                  if (pending && unknown && proposal['kind'] != 'mcp_action')
                    ShadButton.outline(
                      size: ShadButtonSize.sm,
                      onPressed: enabled
                          ? () => onDecide('check', retry: true)
                          : null,
                      child: const Text('重试原操作'),
                    ),
                ],
              ),
              if (pending && !unknown)
                Wrap(
                  spacing: 6,
                  runSpacing: 6,
                  crossAxisAlignment: WrapCrossAlignment.center,
                  children: <Widget>[
                    ShadButton.ghost(
                      size: ShadButtonSize.sm,
                      onPressed: enabled && !verifyRequired
                          ? () => onDecide('reject')
                          : null,
                      child: Text(
                        '放弃提案',
                        style: kb.uiTextStyle(
                          fontSize: 12.5,
                          fontWeight: FontWeight.w500,
                          color: kb.fgMuted,
                        ),
                      ),
                    ),
                    ShadButton(
                      size: ShadButtonSize.sm,
                      onPressed: canConfirm ? () => onDecide('confirm') : null,
                      leading: showPrimarySpinner
                          ? KbSpinner(
                              size: 13,
                              color: canConfirm ? kb.onGlow : kb.ink3,
                            )
                          : null,
                      child: Text(primaryLabel),
                    ),
                  ],
                ),
            ],
          ),
        ],
      ),
    );
  }
}
