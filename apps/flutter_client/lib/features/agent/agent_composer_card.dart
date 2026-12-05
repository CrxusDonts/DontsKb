import 'package:desktop_drop/desktop_drop.dart';
// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../app/responsive_layout.dart';
import '../../ui/core/ui_core.dart';
import 'agent_composer_context_menu.dart';
import 'agent_composer_model.dart';
import 'agent_composer_quick_results.dart';
import 'agent_excerpt.dart';
import 'agent_input_uploads.dart';
import 'agent_page_reference.dart';
import 'agent_quick_menu.dart';
import 'agent_slash_commands.dart';
import 'agent_workflow.dart';

/// Dual-mode Native 28px-radius floating glass composer card (`hero` for
/// centered empty state, `docked` for active conversation / panel).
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
    this.contextMeterControl,
    this.targetRefLabel,
    this.onRemoveTargetRef,
    this.articleSourceLabel,
    this.onRemoveArticleSource,
    this.articleTargetLabel,
    this.onRemoveArticleTarget,
    this.canCompact = false,
    this.compacting = false,
    this.compactDisabledReason,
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
  final Widget? contextMeterControl;
  final String? targetRefLabel;
  final VoidCallback? onRemoveTargetRef;
  final String? articleSourceLabel;
  final VoidCallback? onRemoveArticleSource;
  final String? articleTargetLabel;
  final VoidCallback? onRemoveArticleTarget;
  final bool canCompact;
  final bool compacting;
  final String? compactDisabledReason;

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
            child: LayoutBuilder(
              builder: (context, outerConstraints) {
                final outerWidth = outerConstraints.hasBoundedWidth
                    ? outerConstraints.maxWidth
                    : MediaQuery.sizeOf(context).width;
                return ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 768),
                  child: Padding(
                    padding: isCompactViewport(context)
                        ? const EdgeInsets.fromLTRB(12, 4, 12, 8)
                        : const EdgeInsets.fromLTRB(16, 6, 16, 16),
                    child: _buildCard(
                      context,
                      draggingPage: draggingPage,
                      composerWidth: outerWidth,
                    ),
                  ),
                );
              },
            ),
          ),
        );
      },
    );
  }

  Widget _buildCard(
    BuildContext context, {
    required bool draggingPage,
    required double composerWidth,
  }) {
    final kb = context.kb;
    final activeDrag = _draggingFiles || draggingPage;
    final surfaceColor = kb.readingSurface;
    final composerRadius = kb.borderRadiusHeroPanel;
    final innerClipRadius = BorderRadius.circular(kb.radiusHeroPanel - 1);
    return AnimatedContainer(
      duration: KbMotion.fastOf(context),
      curve: KbMotion.curve,
      decoration: BoxDecoration(
        color: surfaceColor,
        borderRadius: composerRadius,
        border: Border.all(
          color: activeDrag || _focused ? kb.amber : kb.rimFlat,
          width: 0.5,
        ),
        boxShadow: activeDrag || _focused
            ? <BoxShadow>[
                ...kb.shadowGlass,
                BoxShadow(
                  color: kb.amber.withValues(alpha: 0.28),
                  spreadRadius: 1,
                ),
              ]
            : kb.shadowGlass,
      ),
      child: ClipRRect(
        borderRadius: innerClipRadius,
        child: Stack(
          children: <Widget>[
            Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              mainAxisSize: MainAxisSize.min,
              children: <Widget>[
                ListenableBuilder(
                  listenable: widget.inputController,
                  builder: (context, _) => _buildCompactCommandBar(context),
                ),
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
                  minLines: 1,
                  maxLines: 6,
                  style: kb.uiTextStyle(
                    fontSize: 14,
                    height: 1.5,
                    color: kb.ink,
                  ),
                  decoration: InputDecoration(
                    isDense: true,
                    filled: false,
                    hintText: widget.workflow is ReplaceArticleDiagram
                        ? '描述你想怎样修改这张图…'
                        : widget.targetRefLabel != null
                        ? '描述你想如何修改这份内容…'
                        : isCompactViewport(context)
                        ? '向 Agent 提问…'
                        : '向 Agent 提问…（@ 引用页面或收集，/ 命令与技能）',
                    hintStyle: kb.uiTextStyle(fontSize: 14, color: kb.ink3),
                    border: InputBorder.none,
                    enabledBorder: InputBorder.none,
                    focusedBorder: InputBorder.none,
                    contentPadding: EdgeInsets.fromLTRB(
                      16,
                      _hasChips ? 8 : 12,
                      16,
                      6,
                    ),
                  ),
                ),
                ListenableBuilder(
                  listenable: widget.inputController,
                  builder: (context, _) =>
                      _buildToolbar(context, composerWidth: composerWidth),
                ),
              ],
            ),
            if (draggingPage)
              Positioned.fill(
                child: IgnorePointer(
                  child: DecoratedBox(
                    decoration: BoxDecoration(
                      color: kb.readingSurfaceSolid.withValues(alpha: 0.94),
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
                              color: kb.amber,
                            ),
                            const SizedBox(width: 8),
                            Text(
                              '松开以引用页面',
                              style: kb.uiTextStyle(
                                fontSize: 13.5,
                                fontWeight: FontWeight.w600,
                                color: kb.ink,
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

  Widget _buildCompactCommandBar(BuildContext context) {
    final parsed = parseAgentSlashCommand(widget.inputController.text);
    if (parsed == null) return const SizedBox.shrink();
    final kb = context.kb;
    final Widget leading;
    final String message;
    final Color textColor;
    final String? trailingCounter;

    if (widget.compacting) {
      leading = KbSpinner(color: kb.amber, label: '正在压缩较早上下文');
      message = '正在压缩较早上下文…';
      textColor = kb.ink2;
      trailingCounter = null;
    } else if (!widget.canCompact) {
      leading = Icon(LucideIcons.minimize2, size: 13.5, color: kb.ink3);
      message = widget.compactDisabledReason ?? '当前暂不可压缩上下文';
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
        color: parsed.isTooLong && widget.canCompact && !widget.compacting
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

  Widget _buildToolbar(BuildContext context, {required double composerWidth}) {
    final kb = context.kb;
    final compact = isCompactViewport(context);
    const actionDim = 32.0;
    final value = widget.inputController.value;
    final hasText = value.text.trim().isNotEmpty;
    final parsedCompact = parseAgentSlashCommand(value.text);
    final isCompactCommand = parsedCompact != null;
    final hasDraft = hasText || widget.hasSendableContentWithoutText;
    final composing = value.composing.isValid && !value.composing.isCollapsed;
    final enabled = isCompactCommand
        ? !composing && !widget.compacting && !parsedCompact.isTooLong
        : widget.canSend &&
              !composing &&
              (hasDraft || !widget.hasUnresolvedSubmission);
    final showSupplement =
        hasText && !isCompactCommand && widget.onSupplement != null;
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
            onPressed: composing ? null : widget.onSupplement,
            child: Text(
              widget.supplementLabel,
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
        !hasDraft &&
        widget.activeRunningTask &&
        widget.onStopRunningTask != null;
    final showSend = hasDraft || !widget.activeRunningTask;

    final stopButton = showStop
        ? SizedBox(
            width: actionDim,
            height: actionDim,
            child: IconButton(
              tooltip: widget.stopLabel,
              style: IconButton.styleFrom(
                tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                fixedSize: const Size(actionDim, actionDim),
                minimumSize: const Size(actionDim, actionDim),
                padding: EdgeInsets.zero,
                backgroundColor: kb.dangerTint,
                foregroundColor: kb.danger,
                shape: const CircleBorder(),
              ),
              onPressed: widget.onStopRunningTask,
              icon: const Icon(LucideIcons.square, size: 13),
            ),
          )
        : null;
    final sendButton = showSend
        ? SizedBox(
            width: actionDim,
            height: actionDim,
            child: IconButton.filled(
              tooltip: widget.sendLabel,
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
              onPressed: enabled ? widget.onSend : null,
              icon:
                  widget.preparingSend ||
                      (widget.busy && !enabled) ||
                      (isCompactCommand && widget.compacting)
                  ? KbSpinner(
                      color: enabled ? kb.onGlow : kb.ink2,
                      label: isCompactCommand && widget.compacting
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
                enabled: widget.canAttachContext,
                onOrganizeCapture: widget.captureId == null
                    ? null
                    : widget.onOrganizeCapture,
                onPickFiles: widget.onPickFiles,
                onPasteImage: widget.onPasteImage,
                onPickContext: widget.onPickContext,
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
                          if (widget.approvalControl case final approval?) ...[
                            approval,
                            const SizedBox(width: 4),
                          ],
                          widget.modelControl,
                          if (widget.contextMeterControl case final meter?) ...[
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
                      if (widget.approvalControl
                          case final approval?) ...<Widget>[
                        approval,
                        const SizedBox(width: 4),
                      ],
                      Flexible(child: widget.modelControl),
                      if (widget.contextMeterControl
                          case final meter?) ...<Widget>[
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
