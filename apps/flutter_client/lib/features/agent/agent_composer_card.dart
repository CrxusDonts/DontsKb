import 'package:desktop_drop/desktop_drop.dart';
// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../app/responsive_layout.dart';
import '../../ui/core/ui_core.dart';
import 'agent_composer_context_menu.dart';
import 'agent_composer_quick_results.dart';
import 'agent_excerpt.dart';
import 'agent_input_uploads.dart';
import 'agent_page_reference.dart';
import 'agent_quick_menu.dart';
import 'agent_workflow.dart';

/// Dual-mode Warm Editorial 20px-radius composer card (`hero` for centered
/// empty state, `docked` for active conversation / panel).
class AgentComposerCard extends StatefulWidget {
  const AgentComposerCard({
    super.key,
    required this.inputController,
    required this.focusNode,
    required this.quickMenu,
    required this.uploads,
    required this.selectedDocuments,
    required this.selectedCaptures,
    required this.selectedSkills,
    required this.documentId,
    required this.captureId,
    required this.attachedExcerpt,
    required this.workflow,
    required this.hasPendingSteer,
    required this.hasSendableContentWithoutText,
    this.onSupplement,
    this.supplementLabel = '补充到当前任务',
    required this.canAttachContext,
    required this.canRemoveContext,
    required this.acceptsPageReference,
    required this.onDropPageReference,
    required this.onDropFiles,
    required this.busy,
    required this.preparingSend,
    required this.selectingFiles,
    required this.hasUnresolvedSubmission,
    required this.canSend,
    required this.sendLabel,
    required this.onSend,
    required this.activeRunningTask,
    required this.onStopRunningTask,
    required this.stopLabel,
    required this.onRemoveWorkflow,
    required this.onRemoveExcerpt,
    required this.onRemoveDocument,
    this.onOpenDocument,
    required this.onRemoveCapture,
    required this.onRemoveSkill,
    required this.onPickFiles,
    required this.onPasteImage,
    required this.onOrganizeCapture,
    required this.onPickContext,
    required this.onSelectQuickItem,
    this.approvalControl,
    required this.modelControl,
    this.targetRefLabel,
    this.onRemoveTargetRef,
    this.articleSourceLabel,
    this.onRemoveArticleSource,
    this.articleTargetLabel,
    this.onRemoveArticleTarget,
  });

  final TextEditingController inputController;
  final FocusNode focusNode;
  final AgentQuickMenu quickMenu;
  final AgentInputUploads uploads;
  final Map<String, String> selectedDocuments;
  final Map<String, String> selectedCaptures;
  final Map<String, String> selectedSkills;
  final String? documentId;
  final String? captureId;
  final AgentExcerpt? attachedExcerpt;
  final AgentWorkflow? workflow;
  final bool hasPendingSteer;
  final bool hasSendableContentWithoutText;
  final VoidCallback? onSupplement;
  final String supplementLabel;
  final bool canAttachContext;
  final bool canRemoveContext;
  final bool Function(AgentPageReference) acceptsPageReference;
  final ValueChanged<AgentPageReference> onDropPageReference;
  final ValueChanged<List<DropItem>> onDropFiles;
  final bool busy;
  final bool preparingSend;
  final bool selectingFiles;
  final bool hasUnresolvedSubmission;
  final bool canSend;
  final String sendLabel;
  final VoidCallback onSend;
  final bool activeRunningTask;
  final VoidCallback? onStopRunningTask;
  final String stopLabel;
  final VoidCallback onRemoveWorkflow;
  final VoidCallback onRemoveExcerpt;
  final ValueChanged<String> onRemoveDocument;
  final ValueChanged<String>? onOpenDocument;
  final ValueChanged<String> onRemoveCapture;
  final ValueChanged<String> onRemoveSkill;
  final VoidCallback onPickFiles;
  final VoidCallback onPasteImage;
  final VoidCallback? onOrganizeCapture;
  final ValueChanged<String> onPickContext;
  final ValueChanged<QuickItem> onSelectQuickItem;
  final Widget? approvalControl;
  final Widget modelControl;
  final String? targetRefLabel;
  final VoidCallback? onRemoveTargetRef;
  final String? articleSourceLabel;
  final VoidCallback? onRemoveArticleSource;
  final String? articleTargetLabel;
  final VoidCallback? onRemoveArticleTarget;

  @override
  State<AgentComposerCard> createState() => _AgentComposerCardState();
}

class _AgentComposerCardState extends State<AgentComposerCard> {
  bool _draggingFiles = false;
  bool _focused = false;

  @override
  void initState() {
    super.initState();
    _focused = widget.focusNode.hasFocus;
    widget.focusNode.addListener(_focusChanged);
  }

  @override
  void didUpdateWidget(covariant AgentComposerCard oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.focusNode != widget.focusNode) {
      oldWidget.focusNode.removeListener(_focusChanged);
      _focused = widget.focusNode.hasFocus;
      widget.focusNode.addListener(_focusChanged);
    }
  }

  @override
  void dispose() {
    widget.focusNode.removeListener(_focusChanged);
    super.dispose();
  }

  void _focusChanged() {
    if (mounted && _focused != widget.focusNode.hasFocus) {
      setState(() => _focused = widget.focusNode.hasFocus);
    }
  }

  bool get _hasChips =>
      (widget.documentId != null && widget.workflow == null) ||
      (widget.captureId != null && widget.workflow == null) ||
      widget.selectedDocuments.isNotEmpty ||
      widget.selectedCaptures.isNotEmpty ||
      widget.selectedSkills.isNotEmpty ||
      widget.attachedExcerpt != null ||
      widget.workflow != null ||
      widget.targetRefLabel != null ||
      widget.articleSourceLabel != null ||
      widget.uploads.entries.isNotEmpty;

  @override
  Widget build(BuildContext context) {
    return DragTarget<AgentPageReference>(
      onWillAcceptWithDetails: (details) =>
          widget.acceptsPageReference(details.data),
      onAcceptWithDetails: (details) =>
          widget.onDropPageReference(details.data),
      builder: (context, candidates, rejected) {
        final draggingPage = candidates.whereType<AgentPageReference>().any(
          widget.acceptsPageReference,
        );
        return DropTarget(
          enable:
              widget.workflow == null &&
              widget.canAttachContext &&
              !widget.selectingFiles,
          onDragEntered: (_) => setState(() => _draggingFiles = true),
          onDragExited: (_) => setState(() => _draggingFiles = false),
          onDragDone: (details) {
            setState(() => _draggingFiles = false);
            widget.onDropFiles(details.files);
          },
          child: Center(
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 768),
              child: Padding(
                padding: const EdgeInsets.fromLTRB(16, 6, 16, 16),
                child: _buildCard(context, draggingPage: draggingPage),
              ),
            ),
          ),
        );
      },
    );
  }

  Widget _buildCard(BuildContext context, {required bool draggingPage}) {
    final kb = context.kb;
    final activeDrag = _draggingFiles || draggingPage;
    final surfaceColor = kb.surface;
    final composerRadius = BorderRadius.circular(kb.radiusComposer);
    final innerClipRadius = BorderRadius.circular(kb.radiusComposer - 1);
    return AnimatedContainer(
      duration: KbMotion.fastOf(context),
      curve: KbMotion.curve,
      decoration: BoxDecoration(
        color: surfaceColor,
        borderRadius: composerRadius,
        border: Border.all(
          color: activeDrag || _focused ? kb.ring : kb.control,
        ),
        boxShadow: kb.shadowComposer,
      ),
      child: ClipRRect(
        borderRadius: innerClipRadius,
        child: Stack(
          children: <Widget>[
            Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              mainAxisSize: MainAxisSize.min,
              children: <Widget>[
                if (_hasChips) _buildChipTray(context),
                if (widget.workflow == null && widget.canAttachContext)
                  AgentComposerQuickResults(
                    quick: widget.quickMenu,
                    documentId: widget.documentId,
                    captureId: widget.captureId,
                    selectedDocuments: widget.selectedDocuments,
                    selectedCaptures: widget.selectedCaptures,
                    selectedSkills: widget.selectedSkills,
                    onSelect: widget.onSelectQuickItem,
                  ),
                TextField(
                  focusNode: widget.focusNode,
                  readOnly: widget.hasPendingSteer,
                  controller: widget.inputController,
                  minLines: 2,
                  maxLines: 8,
                  style: kb.uiTextStyle(
                    fontSize: 14,
                    height: 1.55,
                    color: kb.fg,
                  ),
                  decoration: InputDecoration(
                    filled: false,
                    hintText: widget.workflow is ReplaceArticleDiagram
                        ? '描述你想怎样修改这张图…'
                        : widget.targetRefLabel != null
                        ? '描述你想如何修改这份内容…'
                        : '向 Agent 提问…（@ 引用页面或收集，/ 选择技能）',
                    hintStyle: kb.uiTextStyle(fontSize: 14, color: kb.fgFaint),
                    border: InputBorder.none,
                    enabledBorder: InputBorder.none,
                    focusedBorder: InputBorder.none,
                    contentPadding: EdgeInsets.fromLTRB(
                      16,
                      _hasChips ? 10 : 14,
                      16,
                      6,
                    ),
                  ),
                ),
                ListenableBuilder(
                  listenable: widget.inputController,
                  builder: (context, _) => _buildToolbar(context),
                ),
              ],
            ),
            if (draggingPage)
              Positioned.fill(
                child: IgnorePointer(
                  child: DecoratedBox(
                    decoration: BoxDecoration(
                      color: surfaceColor.withValues(alpha: 0.94),
                      borderRadius: innerClipRadius,
                    ),
                    child: Center(
                      child: Semantics(
                        liveRegion: true,
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: <Widget>[
                            Icon(
                              LucideIcons.fileText,
                              size: 16,
                              color: kb.primary,
                            ),
                            const SizedBox(width: 8),
                            Text(
                              '松开以引用页面',
                              style: kb.uiTextStyle(
                                fontSize: 13.5,
                                fontWeight: FontWeight.w500,
                                color: kb.primary,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }

  Widget _buildChipTray(BuildContext context) {
    final kb = context.kb;
    final disableDelete =
        widget.preparingSend ||
        (widget.busy && !widget.canSend) ||
        (widget.hasUnresolvedSubmission && !widget.canSend);

    return Padding(
      padding: const EdgeInsets.fromLTRB(14, 10, 14, 0),
      child: Wrap(
        spacing: 6,
        runSpacing: 6,
        children: <Widget>[
          if (widget.documentId != null && widget.workflow == null)
            _ComposerChip(icon: LucideIcons.fileText, label: '当前文章'),
          if (widget.captureId != null && widget.workflow == null)
            _ComposerChip(icon: LucideIcons.inbox, label: '当前收集'),
          if (widget.targetRefLabel case final targetLabel?)
            _ComposerChip(
              icon: LucideIcons.gitBranch,
              label: targetLabel,
              accent: true,
              deleteTooltip: '移除修改目标',
              onDeleted: disableDelete ? null : widget.onRemoveTargetRef,
            ),
          if (widget.articleSourceLabel case final sourceLabel?)
            _ComposerChip(
              icon: LucideIcons.fileOutput,
              label: sourceLabel,
              tooltip: sourceLabel,
              deleteTooltip: '移除产物来源',
              onDeleted: widget.canRemoveContext
                  ? widget.onRemoveArticleSource
                  : null,
            ),
          if (widget.articleTargetLabel case final articleTargetLabel?)
            _ComposerChip(
              icon: LucideIcons.filePlus2,
              label: articleTargetLabel,
              tooltip: articleTargetLabel,
              accent: true,
              deleteTooltip: '移除文章目标',
              onDeleted: widget.canRemoveContext
                  ? widget.onRemoveArticleTarget
                  : null,
            ),
          if (widget.workflow case final workflow?)
            _ComposerChip(
              icon: LucideIcons.workflow,
              label: workflow.label,
              accent: true,
              deleteTooltip: '移除专用流程',
              onDeleted: disableDelete ? null : widget.onRemoveWorkflow,
            ),
          if (widget.attachedExcerpt case final excerpt?)
            _ComposerChip(
              icon: LucideIcons.quote,
              label: '选区 · ${excerpt.text.replaceAll(RegExp(r'\s+'), ' ')}',
              deleteTooltip: '移除选区',
              onDeleted: disableDelete ? null : widget.onRemoveExcerpt,
            ),
          for (final entry in widget.selectedDocuments.entries)
            _ComposerChip(
              icon: LucideIcons.fileText,
              label: entry.value,
              purpose: '我附带的文章',
              onTap: widget.onOpenDocument == null
                  ? null
                  : () => widget.onOpenDocument!(entry.key),
              deleteTooltip: '移除页面：${entry.value}',
              onDeleted: !widget.canRemoveContext
                  ? null
                  : () => widget.onRemoveDocument(entry.key),
            ),
          for (final entry in widget.selectedCaptures.entries)
            _ComposerChip(
              icon: LucideIcons.inbox,
              label: entry.value,
              deleteTooltip: '移除收集：${entry.value}',
              onDeleted: !widget.canRemoveContext
                  ? null
                  : () => widget.onRemoveCapture(entry.key),
            ),
          for (final entry in widget.selectedSkills.entries)
            _ComposerChip(
              icon: LucideIcons.sparkles,
              label: entry.value,
              accent: true,
              deleteTooltip: '移除技能：${entry.value}',
              onDeleted: !widget.canRemoveContext
                  ? null
                  : () => widget.onRemoveSkill(entry.key),
            ),
          for (final attachment in widget.uploads.entries)
            _ComposerChip(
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
                      !widget.hasUnresolvedSubmission &&
                      !widget.busy
                  ? () => widget.uploads.start(attachment.id)
                  : null,
              deleteTooltip: '移除附件：${attachment.filename}',
              onDeleted: widget.busy || widget.hasUnresolvedSubmission
                  ? null
                  : () => widget.uploads.remove(attachment.id),
            ),
        ],
      ),
    );
  }

  Widget _buildToolbar(BuildContext context) {
    final kb = context.kb;
    final compact = isCompactViewport(context);
    final actionDim = compact ? 44.0 : 32.0;
    final value = widget.inputController.value;
    final hasText = value.text.trim().isNotEmpty;
    final hasDraft = hasText || widget.hasSendableContentWithoutText;
    final composing = value.composing.isValid && !value.composing.isCollapsed;
    final enabled =
        widget.canSend &&
        !composing &&
        (hasDraft || !widget.hasUnresolvedSubmission);
    return Padding(
      padding: const EdgeInsets.fromLTRB(10, 2, 10, 10),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.end,
        children: <Widget>[
          AgentComposerContextMenu(
            enabled: widget.canAttachContext,
            onOrganizeCapture: widget.captureId == null
                ? null
                : widget.onOrganizeCapture,
            onPickFiles: widget.onPickFiles,
            onPasteImage: widget.onPasteImage,
            onPickContext: widget.onPickContext,
          ),
          const SizedBox(width: 6),
          Expanded(
            child: Wrap(
              alignment: WrapAlignment.end,
              crossAxisAlignment: WrapCrossAlignment.center,
              spacing: 6,
              runSpacing: 6,
              children: <Widget>[
                ?widget.approvalControl,
                widget.modelControl,
                if (hasText && widget.onSupplement != null)
                  TextButton(
                    onPressed: composing ? null : widget.onSupplement,
                    child: Text(widget.supplementLabel),
                  ),
                if (!hasDraft &&
                    widget.activeRunningTask &&
                    widget.onStopRunningTask != null)
                  IconButton(
                    tooltip: widget.stopLabel,
                    style: IconButton.styleFrom(
                      fixedSize: Size(actionDim, actionDim),
                      minimumSize: Size(actionDim, actionDim),
                      padding: EdgeInsets.zero,
                      backgroundColor: kb.dangerTint,
                      foregroundColor: kb.danger,
                      shape: const CircleBorder(),
                    ),
                    onPressed: widget.onStopRunningTask,
                    icon: Icon(LucideIcons.square, size: compact ? 15 : 13),
                  ),
                if (hasDraft || !widget.activeRunningTask)
                  IconButton.filled(
                    tooltip: widget.sendLabel,
                    style: IconButton.styleFrom(
                      fixedSize: Size(actionDim, actionDim),
                      minimumSize: Size(actionDim, actionDim),
                      padding: EdgeInsets.zero,
                      backgroundColor: kb.primary,
                      foregroundColor: kb.onPrimary,
                      disabledBackgroundColor: kb.subtle,
                      disabledForegroundColor: kb.fgFaint,
                      shape: const CircleBorder(),
                    ),
                    onPressed: enabled ? widget.onSend : null,
                    icon: widget.preparingSend || (widget.busy && !enabled)
                        ? const KbSpinner(label: '正在准备发送')
                        : Icon(LucideIcons.arrowUp, size: compact ? 18 : 16),
                  ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _ComposerChip extends StatelessWidget {
  const _ComposerChip({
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
    final compact = isCompactViewport(context);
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

    Widget chip = Container(
      constraints: BoxConstraints(maxWidth: 240, minHeight: compact ? 44 : 0),
      padding: EdgeInsets.fromLTRB(
        compact ? 11 : 9,
        compact ? 0 : 4.5,
        onDeleted != null ? (compact ? 0 : 5) : (compact ? 11 : 9),
        compact ? 0 : 4.5,
      ),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: kb.borderRadiusMenuItem,
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          if (leading != null) ...<Widget>[
            leading!,
            const SizedBox(width: 5),
          ] else if (icon != null) ...<Widget>[
            Icon(icon, size: 13, color: accent ? kb.accent : fg),
            const SizedBox(width: 5),
          ],
          Flexible(
            child: Padding(
              padding: EdgeInsets.symmetric(vertical: compact ? 6 : 0),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  if (purpose != null)
                    Text(
                      purpose!,
                      style: kb.uiTextStyle(fontSize: 11, color: kb.fgMuted),
                    ),
                  Text(
                    label,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: kb.uiTextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.w500,
                      color: fg,
                    ),
                  ),
                ],
              ),
            ),
          ),
          if (onDeleted != null) ...<Widget>[
            SizedBox(width: compact ? 2 : 4),
            Tooltip(
              message: deleteTooltip ?? '移除',
              child: InkWell(
                borderRadius: BorderRadius.circular(compact ? 8 : 4),
                onTap: onDeleted,
                child: Container(
                  constraints: BoxConstraints(
                    minWidth: compact ? 44 : 0,
                    minHeight: compact ? 44 : 0,
                  ),
                  alignment: Alignment.center,
                  padding: EdgeInsets.all(compact ? 8 : 2),
                  child: Icon(
                    LucideIcons.x,
                    size: compact ? 15 : 12,
                    color: fg,
                  ),
                ),
              ),
            ),
          ],
        ],
      ),
    );

    if (onTap != null) {
      chip = InkWell(
        borderRadius: kb.borderRadiusMenuItem,
        onTap: onTap,
        child: chip,
      );
    }
    if (tooltip != null) {
      chip = Tooltip(message: tooltip!, child: chip);
    }
    return chip;
  }
}
