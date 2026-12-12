// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';

export 'agent_mobile_composer_row.dart';

/// Live state and callbacks backing the mobile single-row composer pill and
/// its `[+]` Control Bottom Sheet.
class AgentMobileComposerConfig {
  const AgentMobileComposerConfig({
    required this.modelSummary,
    required this.bypassApproval,
    required this.contextPct,
    required this.hasContextSnapshot,
    required this.inActiveConversation,
    this.autoCompacting = false,
    required this.onOpenModelSheet,
    required this.onOpenApprovalSheet,
    required this.onOpenContextSheet,
    required this.onApplySkill,
    this.onOpenQuickCapture,
    this.onFillQuickCapturePrompt,
  });

  final String modelSummary;
  final bool bypassApproval;
  final double contextPct;
  final bool hasContextSnapshot;
  final bool inActiveConversation;
  final bool autoCompacting;
  final VoidCallback onOpenModelSheet;
  final VoidCallback onOpenApprovalSheet;
  final VoidCallback onOpenContextSheet;
  final VoidCallback onApplySkill;
  final VoidCallback? onOpenQuickCapture;
  final VoidCallback? onFillQuickCapturePrompt;
}

/// Opens the thumb-friendly native `[+]` Control Bottom Sheet for compact
/// mobile and foldable Agent composers.
Future<void> showAgentMobileComposerSheet(
  BuildContext context, {
  required AgentMobileComposerConfig config,
  required bool canAttachContext,
  bool readOnly = false,
  VoidCallback? onToggleReadOnly,
  required VoidCallback onPickFiles,
  required ValueChanged<String> onPickContext,
  VoidCallback? onOrganizeCapture,
}) {
  return showKbBottomSheet<void>(
    context: context,
    builder: (sheetContext) {
      final kb = sheetContext.kb;
      void runAfterClose(VoidCallback action) {
        if (sheetContext.mounted) {
          Navigator.of(sheetContext).pop();
        }
        action();
      }

      final actions =
          <
            ({
              Key key,
              IconData icon,
              String label,
              bool accent,
              bool enabled,
              VoidCallback onTap,
            })
          >[
            (
              key: const ValueKey('agent-composer-sheet-quick-capture'),
              icon: LucideIcons.sparkles,
              label: '随手记卡片',
              accent: true,
              enabled:
                  config.onOpenQuickCapture != null ||
                  config.onFillQuickCapturePrompt != null,
              onTap: () => runAfterClose(
                config.onOpenQuickCapture ?? config.onFillQuickCapturePrompt!,
              ),
            ),
            (
              key: const ValueKey('agent-composer-sheet-files'),
              icon: LucideIcons.imagePlus,
              label: '选择图片/文件',
              accent: false,
              enabled: canAttachContext,
              onTap: () => runAfterClose(onPickFiles),
            ),
            (
              key: const ValueKey('agent-composer-sheet-document'),
              icon: LucideIcons.fileText,
              label: '引用文档 (@)',
              accent: false,
              enabled: canAttachContext,
              onTap: () => runAfterClose(() => onPickContext('document')),
            ),
            (
              key: const ValueKey('agent-composer-sheet-capture'),
              icon: LucideIcons.inbox,
              label: '引用收集卡片',
              accent: false,
              enabled: canAttachContext,
              onTap: () => runAfterClose(() => onPickContext('capture')),
            ),
            (
              key: const ValueKey('agent-composer-sheet-skill'),
              icon: LucideIcons.wandSparkles,
              label: '应用技能 (/)',
              accent: false,
              enabled: canAttachContext,
              onTap: () => runAfterClose(config.onApplySkill),
            ),
            if (onOrganizeCapture != null)
              (
                key: const ValueKey('agent-composer-sheet-organize'),
                icon: LucideIcons.filePenLine,
                label: '按卡片生成文章',
                accent: false,
                enabled: canAttachContext,
                onTap: () => runAfterClose(onOrganizeCapture),
              ),
          ];

      final pctLabel = config.hasContextSnapshot
          ? '${(config.contextPct * 100).round()}%'
          : '尚未开始';

      return SafeArea(
        top: false,
        child: SingleChildScrollView(
          padding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
          child: Column(
            key: const ValueKey('agent-mobile-composer-sheet'),
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: <Widget>[
              const KbSheetGrabber(),
              LayoutBuilder(
                builder: (ctx, constraints) {
                  const gap = 10.0;
                  final tileWidth = (constraints.maxWidth - gap * 2) / 3;
                  return Wrap(
                    spacing: gap,
                    runSpacing: gap,
                    children: <Widget>[
                      for (final action in actions)
                        SizedBox(
                          width: tileWidth,
                          child: _SheetActionTile(
                            key: action.key,
                            icon: action.icon,
                            label: action.label,
                            accent: action.accent,
                            enabled: action.enabled,
                            onTap: action.onTap,
                          ),
                        ),
                    ],
                  );
                },
              ),
              const SizedBox(height: 14),
              Container(
                decoration: BoxDecoration(
                  color: kb.well.withValues(alpha: 0.55),
                  borderRadius: kb.borderRadiusTile,
                ),
                clipBehavior: Clip.antiAlias,
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: <Widget>[
                    _SheetSettingRow(
                      key: const ValueKey('agent-composer-sheet-model'),
                      icon: LucideIcons.cpu,
                      label: '模型与思考力度',
                      value: config.modelSummary,
                      onTap: () => runAfterClose(config.onOpenModelSheet),
                    ),
                    Divider(
                      height: 0.5,
                      thickness: 0.5,
                      indent: 48,
                      color: kb.hairline,
                    ),
                    if (onToggleReadOnly != null)
                      _SheetSettingRow(
                        key: const ValueKey('agent-composer-sheet-readonly'),
                        icon: LucideIcons.eye,
                        iconColor: kb.ink2,
                        label: '本次只读',
                        value: readOnly ? '已开启' : '关闭',
                        valueColor: kb.ink2,
                        onTap: () => runAfterClose(onToggleReadOnly),
                      ),
                    if (!readOnly)
                      _SheetSettingRow(
                        key: const ValueKey('agent-composer-sheet-approval'),
                        icon: config.bypassApproval
                            ? LucideIcons.zap
                            : LucideIcons.shieldCheck,
                        iconColor: config.bypassApproval ? kb.amber : kb.ink2,
                        label: '审批模式',
                        value: config.bypassApproval ? 'Bypass 免审批' : '默认审批',
                        valueColor: config.bypassApproval ? kb.amber : kb.ink2,
                        onTap: () => runAfterClose(config.onOpenApprovalSheet),
                      ),
                    Divider(
                      height: 0.5,
                      thickness: 0.5,
                      indent: 48,
                      color: kb.hairline,
                    ),
                    _SheetSettingRow(
                      key: const ValueKey('agent-composer-sheet-context'),
                      icon: LucideIcons.gauge,
                      label: '上下文用量与压缩',
                      value: pctLabel,
                      valueColor: config.contextPct >= 0.9
                          ? kb.danger
                          : config.contextPct >= 0.7
                          ? kb.amber
                          : kb.ink2,
                      onTap: () => runAfterClose(config.onOpenContextSheet),
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
      );
    },
  );
}

class _SheetActionTile extends StatelessWidget {
  const _SheetActionTile({
    super.key,
    required this.icon,
    required this.label,
    required this.accent,
    required this.enabled,
    required this.onTap,
  });

  final IconData icon;
  final String label;
  final bool accent;
  final bool enabled;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Material(
      color: kb.well.withValues(alpha: 0.65),
      borderRadius: kb.borderRadiusTile,
      child: InkWell(
        borderRadius: kb.borderRadiusTile,
        onTap: enabled ? onTap : null,
        child: Container(
          height: 74,
          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 10),
          child: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            children: <Widget>[
              Icon(
                icon,
                size: 20,
                color: !enabled
                    ? kb.ink3
                    : accent
                    ? kb.amber
                    : kb.ink2,
              ),
              const SizedBox(height: 6),
              Text(
                label,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                textAlign: TextAlign.center,
                style: kb.uiTextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w500,
                  color: enabled ? kb.ink : kb.ink3,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _SheetSettingRow extends StatelessWidget {
  const _SheetSettingRow({
    super.key,
    required this.icon,
    required this.label,
    required this.value,
    required this.onTap,
    this.iconColor,
    this.valueColor,
  });

  final IconData icon;
  final String label;
  final String value;
  final VoidCallback onTap;
  final Color? iconColor;
  final Color? valueColor;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return InkWell(
      onTap: onTap,
      child: ConstrainedBox(
        constraints: const BoxConstraints(minHeight: 52),
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
          child: Row(
            children: <Widget>[
              Icon(icon, size: 18, color: iconColor ?? kb.ink2),
              const SizedBox(width: 14),
              Expanded(
                child: Text(
                  label,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: kb.uiTextStyle(
                    fontSize: 14.5,
                    fontWeight: FontWeight.w500,
                    color: kb.ink,
                  ),
                ),
              ),
              const SizedBox(width: 8),
              Flexible(
                child: Text(
                  value,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  textAlign: TextAlign.right,
                  style: kb.tabularTextStyle(
                    fontSize: 13.5,
                    color: valueColor ?? kb.ink2,
                  ),
                ),
              ),
              const SizedBox(width: 4),
              Icon(LucideIcons.chevronRight, size: 15, color: kb.ink3),
            ],
          ),
        ),
      ),
    );
  }
}
