// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';
import 'agent_context_meter.dart';
import 'agent_mobile_composer_sheet.dart';
import 'agent_slash_commands.dart';

/// Conditional slim top status strip rendered on mobile ONLY when `Bypass`
/// mode is enabled, context usage >= 60%, or a steer/supplement button is live.
class AgentMobileComposerStatusStrip extends StatelessWidget {
  const AgentMobileComposerStatusStrip({
    super.key,
    required this.config,
    this.supplementButton,
  });

  final AgentMobileComposerConfig config;
  final Widget? supplementButton;

  bool get _visible =>
      config.bypassApproval ||
      config.autoCompacting ||
      (config.hasContextSnapshot && config.contextPct >= 0.60) ||
      supplementButton != null;

  @override
  Widget build(BuildContext context) {
    if (!_visible) return const SizedBox.shrink();
    final kb = context.kb;
    final pctInt = (config.contextPct * 100).round();

    return Padding(
      key: const ValueKey('agent-mobile-composer-status-strip'),
      padding: const EdgeInsets.fromLTRB(12, 8, 10, 2),
      child: Row(
        children: <Widget>[
          Expanded(
            child: Wrap(
              spacing: 6,
              runSpacing: 4,
              crossAxisAlignment: WrapCrossAlignment.center,
              children: <Widget>[
                if (config.bypassApproval)
                  InkWell(
                    key: const ValueKey('agent-mobile-status-bypass'),
                    borderRadius: kb.borderRadiusFull,
                    onTap: config.onOpenApprovalSheet,
                    child: Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 8,
                        vertical: 3,
                      ),
                      decoration: BoxDecoration(
                        color: kb.warningTint,
                        borderRadius: kb.borderRadiusFull,
                      ),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: <Widget>[
                          Icon(LucideIcons.zap, size: 12, color: kb.amber),
                          const SizedBox(width: 4),
                          Text(
                            'Bypass 免审批',
                            style: kb.uiTextStyle(
                              fontSize: 11.5,
                              fontWeight: FontWeight.w600,
                              color: kb.accentFg,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                if (config.autoCompacting ||
                    (config.hasContextSnapshot && config.contextPct >= 0.60))
                  InkWell(
                    key: const ValueKey('agent-mobile-status-context'),
                    borderRadius: kb.borderRadiusFull,
                    onTap: config.onOpenContextSheet,
                    child: Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 8,
                        vertical: 3,
                      ),
                      decoration: BoxDecoration(
                        color: kb.well,
                        borderRadius: kb.borderRadiusFull,
                      ),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: <Widget>[
                          SizedBox.square(
                            dimension: 14,
                            child: config.autoCompacting
                                ? Center(
                                    child: KbSpinner(
                                      size: 12,
                                      color: kb.amber,
                                      label: '正在自动压缩上下文',
                                    ),
                                  )
                                : TweenAnimationBuilder<double>(
                                    tween: Tween<double>(end: config.contextPct),
                                    duration: KbMotion.panelOf(context),
                                    curve: KbMotion.easeOut,
                                    builder: (context, animatedPct, _) =>
                                        CustomPaint(
                                          painter: AgentContextMeterRingPainter(
                                            pct: animatedPct,
                                            trackColor: kb.fgMuted.withValues(
                                              alpha: 0.2,
                                            ),
                                            progressColor:
                                                agentContextMeterColor(
                                                  kb,
                                                  animatedPct,
                                                ),
                                          ),
                                        ),
                                  ),
                          ),
                          const SizedBox(width: 5),
                          Text(
                            config.autoCompacting
                                ? '正在自动压缩上下文…'
                                : '上下文 $pctInt%',
                            style: kb.tabularTextStyle(
                              fontSize: 11.5,
                              fontWeight: FontWeight.w500,
                              color: !config.autoCompacting &&
                                      config.contextPct >= 0.9
                                  ? kb.danger
                                  : kb.ink2,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
              ],
            ),
          ),
          ?supplementButton,
        ],
      ),
    );
  }
}

/// Strictly single-row pill composer row for compact mobile (`< 720dp`) and
/// `FoldableWide` (`>= 720dp` touch, with optional inline slim model pill).
class AgentMobileComposerRow extends StatelessWidget {
  const AgentMobileComposerRow({
    super.key,
    required this.value,
    required this.textField,
    required this.hasSendableContentWithoutText,
    required this.canSend,
    required this.sendLabel,
    required this.onSend,
    required this.activeRunningTask,
    required this.onStopRunningTask,
    required this.stopLabel,
    required this.busy,
    required this.preparingSend,
    required this.hasUnresolvedSubmission,
    required this.compacting,
    required this.onOpenSheet,
    this.inlineModelControl,
  });

  final TextEditingValue value;
  final Widget textField;
  final bool hasSendableContentWithoutText;
  final bool canSend;
  final String sendLabel;
  final VoidCallback onSend;
  final bool activeRunningTask;
  final VoidCallback? onStopRunningTask;
  final String stopLabel;
  final bool busy;
  final bool preparingSend;
  final bool hasUnresolvedSubmission;
  final bool compacting;
  final VoidCallback onOpenSheet;
  final Widget? inlineModelControl;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final hasText = value.text.trim().isNotEmpty;
    final parsedCompact = parseAgentSlashCommand(value.text);
    final isCompactCommand = parsedCompact != null;
    final hasDraft = hasText || hasSendableContentWithoutText;
    final composing = value.composing.isValid && !value.composing.isCollapsed;
    final enabled = isCompactCommand
        ? !composing && !compacting && !parsedCompact.isTooLong
        : canSend && !composing && (hasDraft || !hasUnresolvedSubmission);
    final showStop =
        !hasDraft && activeRunningTask && onStopRunningTask != null;

    final Widget actionButton = showStop
        ? SizedBox(
            width: 36,
            height: 36,
            child: IconButton(
              key: const ValueKey('agent-mobile-composer-stop'),
              tooltip: stopLabel,
              style: IconButton.styleFrom(
                tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                fixedSize: const Size(36, 36),
                minimumSize: const Size(36, 36),
                padding: EdgeInsets.zero,
                backgroundColor: kb.dangerTint,
                foregroundColor: kb.danger,
                shape: const CircleBorder(),
              ),
              onPressed: onStopRunningTask,
              icon: const Icon(LucideIcons.square, size: 14),
            ),
          )
        : SizedBox(
            width: 36,
            height: 36,
            child: IconButton.filled(
              key: const ValueKey('agent-mobile-composer-send'),
              tooltip: sendLabel,
              style: IconButton.styleFrom(
                tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                fixedSize: const Size(36, 36),
                minimumSize: const Size(36, 36),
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
                  : const Icon(LucideIcons.arrowUp, size: 17),
            ),
          );

    return Padding(
      key: const ValueKey('agent-mobile-composer-row'),
      padding: const EdgeInsets.fromLTRB(6, 5, 6, 5),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.end,
        children: <Widget>[
          SizedBox(
            width: 40,
            height: 40,
            child: IconButton(
              key: const ValueKey('agent-mobile-composer-plus'),
              tooltip: '更多选项与上下文',
              style: IconButton.styleFrom(
                tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                fixedSize: const Size(40, 40),
                minimumSize: const Size(40, 40),
                padding: EdgeInsets.zero,
                backgroundColor: kb.well,
                foregroundColor: kb.ink,
                shape: const CircleBorder(),
              ),
              onPressed: onOpenSheet,
              icon: const Icon(LucideIcons.plus, size: 18),
            ),
          ),
          if (inlineModelControl != null) ...<Widget>[
            const SizedBox(width: 6),
            Padding(
              padding: const EdgeInsets.only(bottom: 6),
              child: Container(
                key: const ValueKey('agent-foldable-inline-model-pill'),
                decoration: BoxDecoration(
                  color: kb.well,
                  borderRadius: kb.borderRadiusFull,
                ),
                padding: const EdgeInsets.symmetric(horizontal: 4),
                child: inlineModelControl!,
              ),
            ),
          ],
          Expanded(child: textField),
          Padding(
            padding: const EdgeInsets.only(bottom: 2),
            child: actionButton,
          ),
        ],
      ),
    );
  }
}
