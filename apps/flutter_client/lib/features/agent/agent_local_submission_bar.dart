// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';

/// Compact inline failure status and recovery actions rendered directly under
/// an unconfirmed or rejected user message bubble.
class AgentLocalSubmissionBar extends StatelessWidget {
  const AgentLocalSubmissionBar({
    super.key,
    required this.localStatus,
    required this.maxWidth,
    this.errorReason,
    this.actionHint,
    this.operationId,
    this.onRetry,
    this.onEdit,
    this.onDiscard,
    this.onOpenSettings,
  });

  final String localStatus;
  final double maxWidth;
  final String? errorReason;
  final String? actionHint;
  final String? operationId;
  final ValueChanged<String>? onRetry;
  final ValueChanged<String>? onEdit;
  final ValueChanged<String>? onDiscard;
  final VoidCallback? onOpenSettings;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final isUnconfirmed = localStatus == 'unconfirmed';
    final trimmedReason = errorReason?.trim();
    final reason = trimmedReason != null && trimmedReason.isNotEmpty
        ? trimmedReason
        : (isUnconfirmed ? '未能确认是否送达' : '服务器未受理此次发送');
    final statusText = isUnconfirmed ? '发送未确认 · $reason' : '发送失败 · $reason';
    final opId = operationId;

    Widget actionButton(
      String label,
      VoidCallback onPressed, {
      required Color color,
      FontWeight fontWeight = FontWeight.w500,
    }) => TextButton(
      style: TextButton.styleFrom(
        tapTargetSize: MaterialTapTargetSize.shrinkWrap,
        minimumSize: const Size(0, 24),
        padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
        visualDensity: VisualDensity.compact,
        foregroundColor: color,
      ),
      onPressed: onPressed,
      child: Text(
        label,
        style: kb.uiTextStyle(
          fontSize: 12,
          fontWeight: fontWeight,
          color: color,
        ),
      ),
    );

    final buttons = <Widget>[
      if (isUnconfirmed && opId != null && onRetry != null)
        actionButton(
          '重试',
          () => onRetry!(opId),
          color: kb.accentFg,
          fontWeight: FontWeight.w600,
        ),
      if (!isUnconfirmed &&
          actionHint == 'model_settings' &&
          onOpenSettings != null)
        actionButton(
          '配置模型',
          onOpenSettings!,
          color: kb.accentFg,
          fontWeight: FontWeight.w600,
        ),
      if (opId != null && onEdit != null)
        actionButton(
          isUnconfirmed ? '编辑' : '编辑重发',
          () => onEdit!(opId),
          color: isUnconfirmed ? kb.ink2 : kb.accentFg,
          fontWeight: isUnconfirmed ? FontWeight.w500 : FontWeight.w600,
        ),
      if (opId != null && onDiscard != null)
        actionButton('删除', () => onDiscard!(opId), color: kb.fgMuted),
    ];

    return Padding(
      padding: const EdgeInsets.only(top: 6),
      child: ConstrainedBox(
        key: opId == null ? null : ValueKey('agent-local-submission-bar-$opId'),
        constraints: BoxConstraints(maxWidth: maxWidth),
        child: Wrap(
          alignment: WrapAlignment.end,
          crossAxisAlignment: WrapCrossAlignment.center,
          spacing: 6,
          runSpacing: 2,
          children: <Widget>[
            Row(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.center,
              children: <Widget>[
                Icon(LucideIcons.circleAlert, size: 13, color: kb.danger),
                const SizedBox(width: 5),
                Flexible(
                  child: Text(
                    statusText,
                    style: kb.uiTextStyle(
                      fontSize: 12,
                      height: 1.4,
                      color: kb.danger,
                    ),
                  ),
                ),
              ],
            ),
            if (buttons.isNotEmpty)
              Wrap(
                alignment: WrapAlignment.end,
                crossAxisAlignment: WrapCrossAlignment.center,
                spacing: 2,
                runSpacing: 2,
                children: buttons,
              ),
          ],
        ),
      ),
    );
  }
}
