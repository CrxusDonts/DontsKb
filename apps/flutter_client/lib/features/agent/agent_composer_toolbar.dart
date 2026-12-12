// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../app/responsive_layout.dart';
import '../../ui/core/ui_core.dart';
import 'agent_composer_context_menu.dart';
import 'agent_composer_model.dart';
import 'agent_slash_commands.dart';

class AgentComposerCompactCommandBar extends StatelessWidget {
  const AgentComposerCompactCommandBar({
    super.key,
    required this.text,
    required this.canCompact,
    required this.compacting,
    required this.compactDisabledReason,
  });

  final String text;
  final bool canCompact;
  final bool compacting;
  final String? compactDisabledReason;

  @override
  Widget build(BuildContext context) {
    final parsed = parseAgentSlashCommand(text);
    final kb = context.kb;
    if (parsed == null) {
      final visual = parseAgentVisualSlashCommand(text);
      if (visual == null) return const SizedBox.shrink();
      final modeLabel = visual.command.modeLabel ?? visual.command.title;
      final hint = visual.argument.isEmpty
          ? '$modeLabel · 输入主题或直接发送整理上一轮回答'
          : '$modeLabel · Enter 发送生成';
      return Container(
        key: const ValueKey('agent-visual-command-bar'),
        margin: const EdgeInsets.fromLTRB(12, 10, 12, 0),
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
        decoration: BoxDecoration(
          color: kb.well.withValues(alpha: 0.65),
          borderRadius: kb.borderRadiusRibbon,
        ),
        child: Row(
          children: <Widget>[
            Icon(
              agentSlashCommandIcon(visual.command.id),
              size: 13.5,
              color: kb.amber,
            ),
            const SizedBox(width: 7),
            Expanded(
              child: Text(
                hint,
                maxLines: 2,
                overflow: TextOverflow.ellipsis,
                style: kb.uiTextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w500,
                  color: kb.ink2,
                ),
              ),
            ),
          ],
        ),
      );
    }
    final Widget leading;
    final String message;
    final Color textColor;
    final String? trailingCounter;

    if (compacting) {
      leading = KbSpinner(color: kb.amber, label: '正在压缩较早上下文');
      message = '正在压缩较早上下文…';
      textColor = kb.ink2;
      trailingCounter = null;
    } else if (!canCompact) {
      leading = Icon(LucideIcons.minimize2, size: 13.5, color: kb.ink3);
      message = compactDisabledReason ?? '当前暂不可压缩上下文';
      textColor = kb.ink2;
      trailingCounter = null;
    } else if (parsed.isTooLong) {
      leading = Icon(LucideIcons.circleAlert, size: 13.5, color: kb.danger);
      message =
          '保留重点最多 $agentCompactInstructionMaxCodePoints 字（当前 ${parsed.instructionCodePoints} / $agentCompactInstructionMaxCodePoints）';
      textColor = kb.danger;
      trailingCounter = null;
    } else {
      leading = Icon(LucideIcons.minimize2, size: 13.5, color: kb.amber);
      message = '压缩上下文 · Enter 立即执行';
      textColor = kb.ink2;
      trailingCounter = parsed.instructionCodePoints > 0
          ? '${parsed.instructionCodePoints} / $agentCompactInstructionMaxCodePoints'
          : null;
    }

    return Container(
      key: const ValueKey('agent-compact-command-bar'),
      margin: const EdgeInsets.fromLTRB(12, 10, 12, 0),
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
      decoration: BoxDecoration(
        color: parsed.isTooLong && canCompact && !compacting
            ? kb.dangerTint
            : kb.well.withValues(alpha: 0.65),
        borderRadius: kb.borderRadiusRibbon,
      ),
      child: Row(
        children: <Widget>[
          leading,
          const SizedBox(width: 7),
          Expanded(
            child: Text(
              message,
              maxLines: 2,
              overflow: TextOverflow.ellipsis,
              style: kb.uiTextStyle(
                fontSize: 12,
                fontWeight: FontWeight.w500,
                color: textColor,
              ),
            ),
          ),
          if (trailingCounter != null) ...<Widget>[
            const SizedBox(width: 8),
            Text(
              trailingCounter,
              style: kb.tabularTextStyle(fontSize: 11.5, color: kb.ink2),
            ),
          ],
        ],
      ),
    );
  }
}

class AgentComposerToolbar extends StatelessWidget {
  const AgentComposerToolbar({
    super.key,
    required this.value,
    required this.composerWidth,
    required this.hasSendableContentWithoutText,
    required this.onSupplement,
    required this.supplementLabel,
    required this.canAttachContext,
    required this.captureId,
    required this.busy,
    required this.preparingSend,
    required this.hasUnresolvedSubmission,
    required this.canSend,
    required this.sendLabel,
    required this.onSend,
    required this.activeRunningTask,
    required this.onStopRunningTask,
    required this.stopLabel,
    required this.onPickFiles,
    required this.onPasteImage,
    required this.onOrganizeCapture,
    required this.onPickContext,
    this.readOnly = false,
    this.onToggleReadOnly,
    required this.approvalControl,
    required this.modelControl,
    required this.contextMeterControl,
    required this.compacting,
  });

  final TextEditingValue value;
  final double composerWidth;
  final bool hasSendableContentWithoutText;
  final VoidCallback? onSupplement;
  final String supplementLabel;
  final bool canAttachContext;
  final String? captureId;
  final bool busy;
  final bool preparingSend;
  final bool hasUnresolvedSubmission;
  final bool canSend;
  final String sendLabel;
  final VoidCallback onSend;
  final bool activeRunningTask;
  final VoidCallback? onStopRunningTask;
  final String stopLabel;
  final VoidCallback onPickFiles;
  final VoidCallback onPasteImage;
  final VoidCallback? onOrganizeCapture;
  final ValueChanged<String> onPickContext;
  final bool readOnly;
  final VoidCallback? onToggleReadOnly;
  final Widget? approvalControl;
  final Widget modelControl;
  final Widget? contextMeterControl;
  final bool compacting;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final compact = isCompactViewport(context);
    const actionDim = 32.0;
    final hasText = value.text.trim().isNotEmpty;
    final parsedCompact = parseAgentSlashCommand(value.text);
    final isCompactCommand = parsedCompact != null;
    final hasDraft = hasText || hasSendableContentWithoutText;
    final composing = value.composing.isValid && !value.composing.isCollapsed;
    final enabled = isCompactCommand
        ? !composing && !compacting && !parsedCompact.isTooLong
        : canSend && !composing && (hasDraft || !hasUnresolvedSubmission);
    final showSupplement = hasText && !isCompactCommand && onSupplement != null;
    final supplementButton = showSupplement
        ? TextButton(
            style: TextButton.styleFrom(
              tapTargetSize: MaterialTapTargetSize.shrinkWrap,
              minimumSize: const Size(0, 28),
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 3),
              visualDensity: VisualDensity.compact,
              backgroundColor: kb.accentSoft,
              shape: const StadiumBorder(),
            ),
            onPressed: composing ? null : onSupplement,
            child: Text(
              supplementLabel,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: kb.uiTextStyle(
                fontSize: 12,
                fontWeight: FontWeight.w600,
                color: kb.accentFg,
              ),
            ),
          )
        : null;
    final showStop =
        !hasDraft && activeRunningTask && onStopRunningTask != null;
    final showSend = hasDraft || !activeRunningTask;

    final stopButton = showStop
        ? SizedBox(
            width: actionDim,
            height: actionDim,
            child: IconButton(
              tooltip: stopLabel,
              style: IconButton.styleFrom(
                tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                fixedSize: const Size(actionDim, actionDim),
                minimumSize: const Size(actionDim, actionDim),
                padding: EdgeInsets.zero,
                backgroundColor: kb.dangerTint,
                foregroundColor: kb.danger,
                shape: const CircleBorder(),
              ),
              onPressed: onStopRunningTask,
              icon: const Icon(LucideIcons.square, size: 13),
            ),
          )
        : null;
    final sendButton = showSend
        ? SizedBox(
            width: actionDim,
            height: actionDim,
            child: IconButton.filled(
              tooltip: sendLabel,
              style: IconButton.styleFrom(
                tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                fixedSize: const Size(actionDim, actionDim),
                minimumSize: const Size(actionDim, actionDim),
                padding: EdgeInsets.zero,
                backgroundColor: kb.glow,
                foregroundColor: kb.onGlow,
                disabledBackgroundColor: kb.well,
                disabledForegroundColor: kb.ink3,
                shape: CircleBorder(
                  side: BorderSide(color: kb.rimFlat, width: 0.5),
                ),
              ),
              onPressed: enabled ? onSend : null,
              icon:
                  preparingSend ||
                      (busy && !enabled) ||
                      (isCompactCommand && compacting)
                  ? KbSpinner(
                      color: enabled ? kb.onGlow : kb.ink2,
                      label: isCompactCommand && compacting
                          ? '正在压缩上下文'
                          : '正在准备发送',
                    )
                  : const Icon(LucideIcons.arrowUp, size: 16),
            ),
          )
        : null;

    final toolbarRow = AgentComposerLayoutScope(
      composerWidth: composerWidth,
      hasSupplementButton: !compact && supplementButton != null,
      child: LayoutBuilder(
        builder: (context, constraints) {
          final ultraNarrow =
              constraints.hasBoundedWidth && constraints.maxWidth < 220;
          return Row(
            crossAxisAlignment: CrossAxisAlignment.center,
            children: <Widget>[
              AgentComposerContextMenu(
                enabled: canAttachContext,
                onOrganizeCapture: captureId == null ? null : onOrganizeCapture,
                onPickFiles: onPickFiles,
                onPasteImage: onPasteImage,
                onPickContext: onPickContext,
                readOnly: readOnly,
                onToggleReadOnly: onToggleReadOnly,
              ),
              const SizedBox(width: 4),
              if (ultraNarrow)
                Expanded(
                  child: Align(
                    alignment: Alignment.centerRight,
                    child: SingleChildScrollView(
                      scrollDirection: Axis.horizontal,
                      reverse: true,
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        crossAxisAlignment: CrossAxisAlignment.center,
                        children: <Widget>[
                          if (approvalControl case final approval?) ...[
                            approval,
                            const SizedBox(width: 4),
                          ],
                          modelControl,
                          if (contextMeterControl case final meter?) ...[
                            const SizedBox(width: 4),
                            meter,
                          ],
                        ],
                      ),
                    ),
                  ),
                )
              else
                Expanded(
                  child: Row(
                    mainAxisAlignment: MainAxisAlignment.end,
                    crossAxisAlignment: CrossAxisAlignment.center,
                    children: <Widget>[
                      if (approvalControl case final approval?) ...<Widget>[
                        approval,
                        const SizedBox(width: 4),
                      ],
                      Flexible(child: modelControl),
                      if (contextMeterControl case final meter?) ...<Widget>[
                        const SizedBox(width: 4),
                        meter,
                      ],
                      if (!compact && supplementButton != null) ...<Widget>[
                        const SizedBox(width: 4),
                        supplementButton,
                      ],
                    ],
                  ),
                ),
              if (stopButton != null || sendButton != null)
                const SizedBox(width: 6),
              ?stopButton,
              if (stopButton != null && sendButton != null)
                const SizedBox(width: 4),
              ?sendButton,
            ],
          );
        },
      ),
    );

    return Padding(
      padding: const EdgeInsets.fromLTRB(8, 2, 8, 8),
      child: compact && supplementButton != null
          ? Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.end,
              children: <Widget>[
                Padding(
                  padding: const EdgeInsets.only(bottom: 4),
                  child: supplementButton,
                ),
                toolbarRow,
              ],
            )
          : toolbarRow,
    );
  }
}

class AgentReadOnlyBanner extends StatelessWidget {
  const AgentReadOnlyBanner({super.key, required this.onCancel});

  final VoidCallback? onCancel;

  @override
  Widget build(BuildContext context) => Align(
    alignment: Alignment.centerLeft,
    child: TextButton.icon(
      icon: const Icon(LucideIcons.eye, size: 15),
      onPressed: onCancel,
      label: const Text('本次只读 · 仅查询和回答　×'),
    ),
  );
}
