// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';
import 'agent_excerpt.dart';
import 'agent_input_uploads.dart';
import 'agent_replace_task_support.dart';
import 'agent_workflow.dart';

class AgentComposerReplaceBanner extends StatelessWidget {
  const AgentComposerReplaceBanner({
    super.key,
    required this.target,
    required this.disabled,
    required this.onCancel,
  });

  final AgentReplaceTaskTarget target;
  final bool disabled;
  final VoidCallback? onCancel;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Container(
      key: const ValueKey('agent-composer-replace-banner'),
      margin: const EdgeInsets.fromLTRB(12, 10, 12, 0),
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
      decoration: BoxDecoration(
        color: kb.accentSoft.withValues(alpha: 0.7),
        borderRadius: kb.borderRadiusRibbon,
        border: Border.all(color: kb.rimFlat, width: 0.5),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          Row(
            children: <Widget>[
              Icon(LucideIcons.pencil, size: 13, color: kb.amber),
              const SizedBox(width: 6),
              Expanded(
                child: Text(
                  '正在修改上一条消息',
                  style: kb.uiTextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w600,
                    color: kb.ink,
                  ),
                ),
              ),
              TextButton(
                key: const ValueKey('agent-composer-replace-cancel'),
                style: TextButton.styleFrom(
                  tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                  minimumSize: const Size(0, 24),
                  padding: const EdgeInsets.symmetric(
                    horizontal: 8,
                    vertical: 2,
                  ),
                  visualDensity: VisualDensity.compact,
                ),
                onPressed: disabled ? null : onCancel,
                child: Text(
                  '取消',
                  style: kb.uiTextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w500,
                    color: disabled ? kb.fgFaint : kb.fgMuted,
                  ),
                ),
              ),
            ],
          ),
          if (target.hasSideEffects)
            Padding(
              padding: const EdgeInsets.only(top: 4),
              child: Text(
                agentReplaceSideEffectNotice,
                key: const ValueKey(
                  'agent-composer-replace-side-effect-notice',
                ),
                style: kb.uiTextStyle(
                  fontSize: 11.5,
                  height: 1.45,
                  color: kb.fgMuted,
                ),
              ),
            ),
        ],
      ),
    );
  }
}

class AgentComposerChipTray extends StatelessWidget {
  const AgentComposerChipTray({
    super.key,
    required this.uploads,
    required this.selectedDocuments,
    required this.selectedCaptures,
    required this.selectedSkills,
    required this.documentId,
    required this.captureId,
    required this.attachedExcerpt,
    required this.workflow,
    required this.targetRefLabel,
    required this.articleSourceLabel,
    required this.articleTargetLabel,
    required this.busy,
    required this.preparingSend,
    required this.hasUnresolvedSubmission,
    required this.canSend,
    required this.canRemoveContext,
    required this.onRemoveWorkflow,
    required this.onRemoveExcerpt,
    required this.onRemoveDocument,
    required this.onOpenDocument,
    required this.onRemoveCapture,
    required this.onRemoveSkill,
    required this.onRemoveTargetRef,
    required this.onRemoveArticleSource,
    required this.onRemoveArticleTarget,
  });

  final AgentInputUploads uploads;
  final Map<String, String> selectedDocuments;
  final Map<String, String> selectedCaptures;
  final Map<String, String> selectedSkills;
  final String? documentId;
  final String? captureId;
  final AgentExcerpt? attachedExcerpt;
  final AgentWorkflow? workflow;
  final String? targetRefLabel;
  final String? articleSourceLabel;
  final String? articleTargetLabel;
  final bool busy;
  final bool preparingSend;
  final bool hasUnresolvedSubmission;
  final bool canSend;
  final bool canRemoveContext;
  final VoidCallback onRemoveWorkflow;
  final VoidCallback onRemoveExcerpt;
  final ValueChanged<String> onRemoveDocument;
  final ValueChanged<String>? onOpenDocument;
  final ValueChanged<String> onRemoveCapture;
  final ValueChanged<String> onRemoveSkill;
  final VoidCallback? onRemoveTargetRef;
  final VoidCallback? onRemoveArticleSource;
  final VoidCallback? onRemoveArticleTarget;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final disableDelete =
        preparingSend ||
        (busy && !canSend) ||
        (hasUnresolvedSubmission && !canSend);

    return Padding(
      padding: const EdgeInsets.fromLTRB(14, 10, 14, 0),
      child: Wrap(
        spacing: 6,
        runSpacing: 6,
        children: <Widget>[
          if (documentId != null && workflow == null)
            const AgentComposerChip(icon: LucideIcons.fileText, label: '当前文章'),
          if (captureId != null && workflow == null)
            const AgentComposerChip(icon: LucideIcons.inbox, label: '当前收集'),
          if (targetRefLabel case final targetLabel?)
            AgentComposerChip(
              icon: LucideIcons.gitBranch,
              label: targetLabel,
              accent: true,
              deleteTooltip: '移除修改目标',
              onDeleted: disableDelete ? null : onRemoveTargetRef,
            ),
          if (articleSourceLabel case final sourceLabel?)
            AgentComposerChip(
              icon: LucideIcons.fileOutput,
              label: sourceLabel,
              tooltip: sourceLabel,
              deleteTooltip: '移除产物来源',
              onDeleted: canRemoveContext ? onRemoveArticleSource : null,
            ),
          if (articleTargetLabel case final targetLabel?)
            AgentComposerChip(
              icon: LucideIcons.filePlus2,
              label: targetLabel,
              tooltip: targetLabel,
              accent: true,
              deleteTooltip: '移除文章目标',
              onDeleted: canRemoveContext ? onRemoveArticleTarget : null,
            ),
          if (workflow case final activeWorkflow?)
            AgentComposerChip(
              icon: LucideIcons.workflow,
              label: activeWorkflow.label,
              accent: true,
              deleteTooltip: '移除专用流程',
              onDeleted: disableDelete ? null : onRemoveWorkflow,
            ),
          if (attachedExcerpt case final excerpt?)
            AgentComposerChip(
              icon: LucideIcons.quote,
              label: '选区 · ${excerpt.text.replaceAll(RegExp(r'\s+'), ' ')}',
              deleteTooltip: '移除选区',
              onDeleted: disableDelete ? null : onRemoveExcerpt,
            ),
          for (final entry in selectedDocuments.entries)
            AgentComposerChip(
              icon: LucideIcons.fileText,
              label: entry.value,
              purpose: '我附带的文章',
              onTap: onOpenDocument == null
                  ? null
                  : () => onOpenDocument!(entry.key),
              deleteTooltip: '移除页面：${entry.value}',
              onDeleted: !canRemoveContext
                  ? null
                  : () => onRemoveDocument(entry.key),
            ),
          for (final entry in selectedCaptures.entries)
            AgentComposerChip(
              icon: LucideIcons.inbox,
              label: entry.value,
              deleteTooltip: '移除收集：${entry.value}',
              onDeleted: !canRemoveContext
                  ? null
                  : () => onRemoveCapture(entry.key),
            ),
          for (final entry in selectedSkills.entries)
            AgentComposerChip(
              icon: LucideIcons.sparkles,
              label: entry.value,
              accent: true,
              deleteTooltip: '移除技能：${entry.value}',
              onDeleted: !canRemoveContext
                  ? null
                  : () => onRemoveSkill(entry.key),
            ),
          for (final attachment in uploads.entries)
            AgentComposerChip(
              leading: attachment.status == AgentUploadStatus.uploading
                  ? KbSpinner(color: kb.primary, label: '正在上传附件')
                  : Icon(
                      attachment.status == AgentUploadStatus.failed
                          ? LucideIcons.circleAlert
                          : LucideIcons.paperclip,
                      size: 13,
                      color: attachment.status == AgentUploadStatus.failed
                          ? kb.danger
                          : kb.fgMuted,
                    ),
              label:
                  '${attachment.filename}${attachment.status == AgentUploadStatus.uploading
                      ? ' · 上传中'
                      : attachment.status == AgentUploadStatus.failed
                      ? ' · 上传失败'
                      : ''}',
              danger: attachment.status == AgentUploadStatus.failed,
              tooltip: attachment.status == AgentUploadStatus.failed
                  ? '上传失败：${attachment.error ?? ''}，点击重试'
                  : attachment.filename,
              onTap:
                  attachment.status == AgentUploadStatus.failed &&
                      !hasUnresolvedSubmission &&
                      !busy
                  ? () => uploads.start(attachment.id)
                  : null,
              deleteTooltip: '移除附件：${attachment.filename}',
              onDeleted: busy || hasUnresolvedSubmission
                  ? null
                  : () => uploads.remove(attachment.id),
            ),
        ],
      ),
    );
  }
}

class AgentComposerChip extends StatelessWidget {
  const AgentComposerChip({
    super.key,
    this.icon,
    this.leading,
    this.purpose,
    required this.label,
    this.accent = false,
    this.danger = false,
    this.tooltip,
    this.deleteTooltip,
    this.onTap,
    this.onDeleted,
  });

  final IconData? icon;
  final Widget? leading;
  final String label;
  final String? purpose;
  final bool accent;
  final bool danger;
  final String? tooltip;
  final String? deleteTooltip;
  final VoidCallback? onTap;
  final VoidCallback? onDeleted;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final bg = danger
        ? kb.dangerTint
        : accent
        ? kb.accentSoft
        : kb.subtle;
    final fg = danger
        ? kb.danger
        : accent
        ? kb.accentFg
        : kb.fg;

    final chipRadius = purpose != null
        ? kb.borderRadiusRibbon
        : kb.borderRadiusFull;
    Widget chip = Container(
      constraints: const BoxConstraints(maxWidth: 220, minHeight: 28),
      padding: EdgeInsets.fromLTRB(10, 4, onDeleted != null ? 5 : 10, 4),
      decoration: BoxDecoration(color: bg, borderRadius: chipRadius),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          if (leading != null) ...<Widget>[
            leading!,
            const SizedBox(width: 5),
          ] else if (icon != null) ...<Widget>[
            Icon(icon, size: 13, color: accent ? kb.amber : kb.ink2),
            const SizedBox(width: 5),
          ],
          Flexible(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                if (purpose != null)
                  Text(
                    purpose!,
                    style: kb.uiTextStyle(fontSize: 10.5, color: kb.ink2),
                  ),
                Text(
                  label,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: kb.uiTextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w500,
                    height: 1.2,
                    color: fg,
                  ),
                ),
              ],
            ),
          ),
          if (onDeleted != null) ...<Widget>[
            const SizedBox(width: 3),
            Tooltip(
              message: deleteTooltip ?? '移除',
              child: InkWell(
                borderRadius: kb.borderRadiusFull,
                onTap: onDeleted,
                child: Padding(
                  padding: const EdgeInsets.all(3),
                  child: Icon(LucideIcons.x, size: 12, color: fg),
                ),
              ),
            ),
          ],
        ],
      ),
    );

    if (onTap != null) {
      chip = InkWell(borderRadius: chipRadius, onTap: onTap, child: chip);
    }
    if (tooltip != null) {
      chip = Tooltip(message: tooltip!, child: chip);
    }
    return chip;
  }
}
