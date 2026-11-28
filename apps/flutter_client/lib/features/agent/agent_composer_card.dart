import 'package:desktop_drop/desktop_drop.dart';
// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';
import 'agent_excerpt.dart';
import 'agent_input_uploads.dart';
import 'agent_page_reference.dart';
import 'agent_quick_menu.dart';
import 'agent_workflow.dart';

enum AgentComposerMode { hero, docked }

/// Dual-mode Warm Editorial 20px-radius composer card (`hero` for centered
/// empty state, `docked` for active conversation / panel).
class AgentComposerCard extends StatefulWidget {
  const AgentComposerCard({
    super.key,
    required this.mode,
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
    required this.steerMode,
    this.showSendModeControl = false,
    required this.steerableGoalAvailable,
    required this.hasPendingSteer,
    required this.hasSteerAttachments,
    required this.canChooseSendMode,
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
    required this.onSteerModeChanged,
    required this.onRemoveWorkflow,
    required this.onRemoveExcerpt,
    required this.onRemoveDocument,
    required this.onRemoveCapture,
    required this.onRemoveSkill,
    required this.onPickFiles,
    required this.onPasteImage,
    required this.onOrganizeCapture,
    required this.onPickContext,
    required this.onSelectQuickItem,
    required this.modelControl,
    this.targetRefLabel,
    this.onRemoveTargetRef,
    this.articleSourceLabel,
    this.onRemoveArticleSource,
    this.articleTargetLabel,
    this.onRemoveArticleTarget,
  });

  final AgentComposerMode mode;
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
  final bool steerMode;
  final bool showSendModeControl;
  final bool steerableGoalAvailable;
  final bool hasPendingSteer;
  final bool hasSteerAttachments;
  final bool canChooseSendMode;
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
  final ValueChanged<bool> onSteerModeChanged;
  final VoidCallback onRemoveWorkflow;
  final VoidCallback onRemoveExcerpt;
  final ValueChanged<String> onRemoveDocument;
  final ValueChanged<String> onRemoveCapture;
  final ValueChanged<String> onRemoveSkill;
  final VoidCallback onPickFiles;
  final VoidCallback onPasteImage;
  final VoidCallback? onOrganizeCapture;
  final ValueChanged<String> onPickContext;
  final ValueChanged<QuickItem> onSelectQuickItem;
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
  final _contextPopover = ShadPopoverController();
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
    _contextPopover.dispose();
    widget.focusNode.removeListener(_focusChanged);
    super.dispose();
  }

  void _focusChanged() {
    if (mounted && _focused != widget.focusNode.hasFocus) {
      setState(() => _focused = widget.focusNode.hasFocus);
    }
  }

  bool get _hasChips =>
      (widget.documentId != null &&
          widget.workflow == null &&
          !widget.steerMode) ||
      (widget.captureId != null &&
          widget.workflow == null &&
          !widget.steerMode) ||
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
    final isHero = widget.mode == AgentComposerMode.hero;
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
              !widget.steerMode &&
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
              constraints: const BoxConstraints(maxWidth: 740),
              child: Padding(
                padding: isHero
                    ? EdgeInsets.zero
                    : const EdgeInsets.fromLTRB(16, 6, 16, 16),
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
    final isHero = widget.mode == AgentComposerMode.hero;
    final activeDrag = _draggingFiles || draggingPage;
    final surfaceColor = kb.surface;
    final composerRadius = BorderRadius.circular(kb.radiusComposer);
    final innerClipRadius = BorderRadius.circular(kb.radiusComposer - 1);
    final showSendModeControl =
        widget.workflow == null && widget.showSendModeControl;
    final blockedByAttachments =
        widget.steerMode &&
        !widget.hasPendingSteer &&
        widget.hasSteerAttachments;
    final targetChanged =
        widget.steerMode &&
        !widget.hasPendingSteer &&
        !widget.steerableGoalAvailable;
    final steerWarningText = blockedByAttachments
        ? '引导仅作用于当前任务，请移除新增材料或切换为「排队」'
        : targetChanged
        ? '当前任务已变化，请切换为「排队」后发送'
        : null;

    return AnimatedContainer(
      duration: KbMotion.fastOf(context),
      curve: KbMotion.curve,
      decoration: BoxDecoration(
        color: surfaceColor,
        borderRadius: composerRadius,
        border: activeDrag ? Border.all(color: kb.accent, width: 1.5) : null,
        boxShadow: activeDrag
            ? <BoxShadow>[
                BoxShadow(
                  color: kb.accent.withValues(alpha: 0.16),
                  blurRadius: 14,
                  spreadRadius: 2,
                ),
                ...kb.shadowComposer,
              ]
            : _focused
            ? kb.shadowOverlay
            : kb.shadowComposer,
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
                if (widget.quickMenu.trigger != null &&
                    widget.workflow == null &&
                    !widget.steerMode &&
                    widget.canAttachContext)
                  _buildQuickMenu(context),
                TextField(
                  focusNode: widget.focusNode,
                  readOnly:
                      widget.hasPendingSteer ||
                      (widget.busy && widget.steerMode),
                  controller: widget.inputController,
                  minLines: isHero ? 3 : 2,
                  maxLines: 8,
                  style: kb.uiTextStyle(
                    fontSize: 14.5,
                    height: 1.55,
                    color: kb.fg,
                  ),
                  decoration: InputDecoration(
                    filled: false,
                    hintText: widget.workflow is ReplaceArticleDiagram
                        ? '描述你想怎样修改这张图…'
                        : widget.steerMode
                        ? '输入引导说明，调整当前任务方向…'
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
                if (steerWarningText != null)
                  Padding(
                    padding: const EdgeInsets.fromLTRB(14, 0, 14, 4),
                    child: Row(
                      children: <Widget>[
                        Icon(
                          LucideIcons.triangleAlert,
                          size: 12,
                          color: kb.warning,
                        ),
                        const SizedBox(width: 5),
                        Expanded(
                          child: Text(
                            steerWarningText,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: kb.uiTextStyle(
                              fontSize: 11.5,
                              color: kb.warning,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                _buildToolbar(
                  context,
                  showSendModeControl: showSendModeControl,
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

  Widget _buildSendModePill(BuildContext context) {
    final kb = context.kb;
    return Container(
      key: const ValueKey('agent-send-mode-bar'),
      height: 28,
      padding: const EdgeInsets.all(2.5),
      decoration: BoxDecoration(
        color: kb.subtle,
        borderRadius: BorderRadius.circular(999),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          _ModeSegment(
            label: '排队',
            tooltip: '加入队列 · 发送后将在当前任务完成后执行',
            selected: !widget.steerMode,
            enabled: widget.canChooseSendMode,
            onTap: () => widget.onSteerModeChanged(false),
          ),
          _ModeSegment(
            label: '引导',
            tooltip: widget.steerableGoalAvailable
                ? '插入引导 · 发送后将调整当前任务方向'
                : '当前任务暂不支持插入引导',
            accent: true,
            selected: widget.steerMode,
            enabled: widget.canChooseSendMode && widget.steerableGoalAvailable,
            onTap: () => widget.onSteerModeChanged(true),
          ),
        ],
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
          if (widget.documentId != null &&
              widget.workflow == null &&
              !widget.steerMode)
            _ComposerChip(icon: LucideIcons.fileText, label: '当前文章'),
          if (widget.captureId != null &&
              widget.workflow == null &&
              !widget.steerMode)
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
                  ? SizedBox(
                      width: 12,
                      height: 12,
                      child: CircularProgressIndicator(
                        strokeWidth: 1.8,
                        color: kb.primary,
                      ),
                    )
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

  Widget _buildQuickMenu(BuildContext context) {
    final kb = context.kb;
    final quick = widget.quickMenu;
    return Container(
      margin: const EdgeInsets.fromLTRB(12, 10, 12, 2),
      decoration: BoxDecoration(
        color: kb.surface,
        borderRadius: kb.borderRadiusCard,
        boxShadow: kb.shadowOverlay,
      ),
      clipBehavior: Clip.antiAlias,
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          if (quick.loading)
            Semantics(
              label: '正在搜索',
              child: ExcludeSemantics(
                child: Padding(
                  padding: const EdgeInsets.all(12),
                  child: KbSkeleton(
                    enabled: true,
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      mainAxisSize: MainAxisSize.min,
                      children: <Widget>[
                        Container(
                          height: 12,
                          width: 180,
                          decoration: BoxDecoration(
                            color: kb.line,
                            borderRadius: kb.borderRadiusMenuItem,
                          ),
                        ),
                        const SizedBox(height: 8),
                        Container(
                          height: 12,
                          width: 120,
                          decoration: BoxDecoration(
                            color: kb.line,
                            borderRadius: kb.borderRadiusMenuItem,
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
            )
          else if (quick.error != null)
            Padding(
              padding: const EdgeInsets.all(12),
              child: Text(
                '未能读取列表，请稍后重试。',
                style: kb.uiTextStyle(fontSize: 12.5, color: kb.danger),
              ),
            )
          else if (quick.items.isEmpty)
            Padding(
              padding: const EdgeInsets.all(12),
              child: Text(
                '没有匹配结果',
                style: kb.uiTextStyle(fontSize: 12.5, color: kb.fgMuted),
              ),
            )
          else
            ConstrainedBox(
              constraints: const BoxConstraints(maxHeight: 196),
              child: ListView.builder(
                shrinkWrap: true,
                padding: const EdgeInsets.symmetric(vertical: 4),
                itemCount: quick.items.length,
                itemBuilder: (context, index) {
                  final item = quick.items[index];
                  final active = index == quick.active;
                  final attached = item.kind == 'document'
                      ? widget.selectedDocuments.containsKey(item.id) ||
                            widget.documentId == item.id
                      : item.kind == 'capture'
                      ? widget.selectedCaptures.containsKey(item.id) ||
                            widget.captureId == item.id
                      : widget.selectedSkills.containsKey(item.id);

                  return Material(
                    color: active ? kb.subtle : Colors.transparent,
                    child: InkWell(
                      onTap: () => widget.onSelectQuickItem(item),
                      child: Container(
                        decoration: active
                            ? BoxDecoration(
                                border: Border(
                                  left: BorderSide(color: kb.accent, width: 2),
                                ),
                              )
                            : null,
                        padding: EdgeInsets.fromLTRB(
                          active ? 10 : 12,
                          7,
                          12,
                          7,
                        ),
                        child: Row(
                          children: <Widget>[
                            Icon(
                              item.kind == 'skill'
                                  ? LucideIcons.sparkles
                                  : item.kind == 'capture'
                                  ? LucideIcons.inbox
                                  : LucideIcons.fileText,
                              size: 15,
                              color: active ? kb.accent : kb.fgMuted,
                            ),
                            const SizedBox(width: 9),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                mainAxisSize: MainAxisSize.min,
                                children: <Widget>[
                                  Text(
                                    item.title,
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                    style: kb.uiTextStyle(
                                      fontSize: 13,
                                      fontWeight: active
                                          ? FontWeight.w600
                                          : FontWeight.w500,
                                      color: kb.fg,
                                    ),
                                  ),
                                  if (item.description.isNotEmpty)
                                    Text(
                                      item.description,
                                      maxLines: 1,
                                      overflow: TextOverflow.ellipsis,
                                      style: kb.uiTextStyle(
                                        fontSize: 11.5,
                                        color: kb.fgMuted,
                                      ),
                                    ),
                                ],
                              ),
                            ),
                            if (attached) ...<Widget>[
                              const SizedBox(width: 8),
                              Text(
                                '已挂载',
                                style: kb.uiTextStyle(
                                  fontSize: 11,
                                  color: kb.tintFg,
                                ),
                              ),
                            ],
                          ],
                        ),
                      ),
                    ),
                  );
                },
              ),
            ),
          Container(
            decoration: BoxDecoration(
              color: kb.paper,
              border: Border(top: BorderSide(color: kb.line)),
            ),
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 5),
            child: Text(
              '↑↓ 选择 · Enter 挂载 · Esc 关闭',
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: kb.uiTextStyle(fontSize: 11, color: kb.fgFaint),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildToolbar(
    BuildContext context, {
    required bool showSendModeControl,
  }) {
    final kb = context.kb;
    return LayoutBuilder(
      builder: (context, constraints) {
        final compact =
            constraints.maxWidth < (showSendModeControl ? 420 : 360);
        return Padding(
          padding: const EdgeInsets.fromLTRB(10, 2, 10, 10),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.end,
            children: <Widget>[
              ShadPopover(
                controller: _contextPopover,
                padding: const EdgeInsets.all(4),
                decoration: ShadDecoration(
                  color: kb.surface,
                  shadows: kb.shadowOverlay,
                  border: ShadBorder.all(
                    radius: kb.borderRadiusCard,
                    color: kb.lineStrong,
                    width: 1,
                  ),
                ),
                popover: (_) => SizedBox(
                  width: 176,
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: <Widget>[
                      if (widget.captureId != null &&
                          widget.onOrganizeCapture != null)
                        _ComposerContextOption(
                          icon: LucideIcons.fileText,
                          label: '按卡片生成文章',
                          onTap: () {
                            _contextPopover.hide();
                            widget.onOrganizeCapture?.call();
                          },
                        ),
                      _ComposerContextOption(
                        icon: LucideIcons.upload,
                        label: '添加本地文件',
                        onTap: () {
                          _contextPopover.hide();
                          widget.onPickFiles();
                        },
                      ),
                      _ComposerContextOption(
                        icon: LucideIcons.clipboardPaste,
                        label: '粘贴图片',
                        onTap: () {
                          _contextPopover.hide();
                          widget.onPasteImage();
                        },
                      ),
                      _ComposerContextOption(
                        icon: LucideIcons.fileText,
                        label: '添加页面',
                        onTap: () {
                          _contextPopover.hide();
                          widget.onPickContext('document');
                        },
                      ),
                      _ComposerContextOption(
                        icon: LucideIcons.inbox,
                        label: '添加收集卡片',
                        onTap: () {
                          _contextPopover.hide();
                          widget.onPickContext('capture');
                        },
                      ),
                      _ComposerContextOption(
                        icon: LucideIcons.sparkles,
                        label: '使用技能',
                        onTap: () {
                          _contextPopover.hide();
                          widget.onPickContext('skill');
                        },
                      ),
                    ],
                  ),
                ),
                child: Tooltip(
                  message: '添加上下文或技能',
                  child: MouseRegion(
                    cursor: widget.canAttachContext
                        ? SystemMouseCursors.click
                        : SystemMouseCursors.basic,
                    child: GestureDetector(
                      behavior: HitTestBehavior.opaque,
                      onTap: widget.canAttachContext
                          ? _contextPopover.toggle
                          : null,
                      child: Container(
                        width: 28,
                        height: 28,
                        decoration: BoxDecoration(
                          color: kb.subtle.withValues(
                            alpha: widget.canAttachContext ? 1.0 : 0.45,
                          ),
                          borderRadius: kb.borderRadiusMenuItem,
                        ),
                        alignment: Alignment.center,
                        child: Icon(
                          LucideIcons.plus,
                          size: 15,
                          color: widget.canAttachContext ? kb.fg : kb.fgFaint,
                        ),
                      ),
                    ),
                  ),
                ),
              ),
              const SizedBox(width: 4),
              Tooltip(
                message: '使用技能',
                child: ShadButton.ghost(
                  size: ShadButtonSize.sm,
                  padding: EdgeInsets.symmetric(
                    horizontal: compact ? 6 : 9,
                    vertical: 4,
                  ),
                  onPressed: widget.canAttachContext
                      ? () => widget.onPickContext('skill')
                      : null,
                  leading: Icon(
                    LucideIcons.sparkles,
                    size: 14,
                    color: widget.canAttachContext ? kb.fgMuted : kb.fgFaint,
                  ),
                  child: compact
                      ? null
                      : Text(
                          '技能',
                          style: kb.uiTextStyle(
                            fontSize: 12.5,
                            color: widget.canAttachContext
                                ? kb.fgMuted
                                : kb.fgFaint,
                          ),
                        ),
                ),
              ),
              const SizedBox(width: 6),
              Expanded(
                child: Wrap(
                  alignment: WrapAlignment.end,
                  crossAxisAlignment: WrapCrossAlignment.center,
                  spacing: 6,
                  runSpacing: 6,
                  children: <Widget>[
                    widget.modelControl,
                    if (showSendModeControl) _buildSendModePill(context),
                    if (widget.activeRunningTask &&
                        widget.onStopRunningTask != null)
                      IconButton(
                        tooltip: '停止当前任务',
                        style: IconButton.styleFrom(
                          fixedSize: const Size(32, 32),
                          minimumSize: const Size(32, 32),
                          padding: EdgeInsets.zero,
                          backgroundColor: kb.dangerTint,
                          foregroundColor: kb.danger,
                          shape: const CircleBorder(),
                        ),
                        onPressed: widget.onStopRunningTask,
                        icon: const Icon(LucideIcons.square, size: 13),
                      ),
                    IconButton.filled(
                      tooltip: widget.sendLabel,
                      style: IconButton.styleFrom(
                        fixedSize: const Size(32, 32),
                        minimumSize: const Size(32, 32),
                        padding: EdgeInsets.zero,
                        backgroundColor: kb.primary,
                        foregroundColor: kb.onPrimary,
                        disabledBackgroundColor: kb.subtle,
                        disabledForegroundColor: kb.fgFaint,
                        shape: const CircleBorder(),
                      ),
                      onPressed: widget.canSend ? widget.onSend : null,
                      icon:
                          widget.preparingSend ||
                              (widget.busy && !widget.canSend)
                          ? SizedBox(
                              width: 15,
                              height: 15,
                              child: KbMotion.shouldAnimateAmbient(context)
                                  ? const CircularProgressIndicator(
                                      strokeWidth: 2,
                                    )
                                  : KbBreathingDot(color: kb.primary, size: 7),
                            )
                          : const Icon(LucideIcons.arrowUp, size: 16),
                    ),
                  ],
                ),
              ),
            ],
          ),
        );
      },
    );
  }
}

class _ModeSegment extends StatelessWidget {
  const _ModeSegment({
    required this.label,
    required this.tooltip,
    required this.selected,
    required this.enabled,
    required this.onTap,
    this.accent = false,
  });

  final String label;
  final String tooltip;
  final bool selected;
  final bool enabled;
  final VoidCallback onTap;
  final bool accent;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final fg = !enabled
        ? kb.fgFaint
        : selected
        ? (accent ? kb.accentFg : kb.fg)
        : kb.fgMuted;

    return Tooltip(
      message: tooltip,
      child: Semantics(
        button: true,
        selected: selected,
        enabled: enabled,
        label: label,
        child: MouseRegion(
          cursor: enabled ? SystemMouseCursors.click : SystemMouseCursors.basic,
          child: GestureDetector(
            behavior: HitTestBehavior.opaque,
            onTap: enabled ? onTap : null,
            child: AnimatedContainer(
              duration: KbMotion.fastOf(context),
              curve: KbMotion.curve,
              height: 23,
              padding: const EdgeInsets.symmetric(horizontal: 9),
              alignment: Alignment.center,
              decoration: BoxDecoration(
                color: selected
                    ? (accent ? kb.accentSoft : kb.surface)
                    : Colors.transparent,
                borderRadius: BorderRadius.circular(999),
                boxShadow: selected && !accent ? kb.shadowCard : null,
              ),
              child: Text(
                label,
                style: kb.uiTextStyle(
                  fontSize: 11.5,
                  height: 1.1,
                  fontWeight: selected ? FontWeight.w600 : FontWeight.w400,
                  color: fg,
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _ComposerChip extends StatelessWidget {
  const _ComposerChip({
    this.icon,
    this.leading,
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

    Widget chip = Container(
      constraints: const BoxConstraints(maxWidth: 220),
      padding: EdgeInsets.fromLTRB(9, 4.5, onDeleted != null ? 5 : 9, 4.5),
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
            child: Text(
              label,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: kb.uiTextStyle(
                fontSize: 12,
                fontWeight: FontWeight.w500,
                color: fg,
              ),
            ),
          ),
          if (onDeleted != null) ...<Widget>[
            const SizedBox(width: 4),
            Tooltip(
              message: deleteTooltip ?? '移除',
              child: InkWell(
                borderRadius: BorderRadius.circular(4),
                onTap: onDeleted,
                child: Padding(
                  padding: const EdgeInsets.all(2),
                  child: Icon(LucideIcons.x, size: 12, color: fg),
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

/// Centered Warm Editorial Hero empty state for the standalone Agent page.
class AgentHeroEmptyState extends StatelessWidget {
  const AgentHeroEmptyState({
    super.key,
    this.composer,
    this.onFillSuggestion,
    this.onOrganizeCapture,
    this.loadingCaptureSource = false,
  });

  final Widget? composer;
  final ValueChanged<String>? onFillSuggestion;
  final VoidCallback? onOrganizeCapture;
  final bool loadingCaptureSource;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final header = ConstrainedBox(
      constraints: const BoxConstraints(maxWidth: 740),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          Container(
            width: 40,
            height: 40,
            decoration: BoxDecoration(
              color: kb.accentSoft,
              borderRadius: kb.borderRadiusDialog,
            ),
            alignment: Alignment.center,
            child: Icon(LucideIcons.sparkles, size: 18, color: kb.accent),
          ),
          const SizedBox(height: 14),
          Text(
            '今天想完成什么？',
            textAlign: TextAlign.center,
            style: kb.serifTextStyle(
              fontSize: 30,
              fontWeight: FontWeight.w600,
              height: 1.24,
              letterSpacing: -0.35,
              color: kb.fg,
            ),
          ),
          const SizedBox(height: 6),
          Text(
            '直接输入问题或引用知识库页面，所有正式修改都将先交由你确认。',
            textAlign: TextAlign.center,
            style: kb.uiTextStyle(fontSize: 13, height: 1.5, color: kb.fgMuted),
          ),
        ],
      ),
    );
    if (composer == null) {
      return header;
    }
    return LayoutBuilder(
      builder: (context, constraints) {
        return SingleChildScrollView(
          padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 24),
          child: ConstrainedBox(
            constraints: BoxConstraints(
              minHeight: (constraints.maxHeight - 48).clamp(
                0.0,
                double.infinity,
              ),
            ),
            child: Center(
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 740),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: <Widget>[
                    header,
                    const SizedBox(height: 22),
                    composer!,
                    if (onFillSuggestion != null) ...<Widget>[
                      const SizedBox(height: 14),
                      AgentHeroStarterPills(
                        onFillSuggestion: onFillSuggestion!,
                        onOrganizeCapture: onOrganizeCapture,
                        loadingCaptureSource: loadingCaptureSource,
                      ),
                    ],
                  ],
                ),
              ),
            ),
          ),
        );
      },
    );
  }
}

/// Starter suggestion pills and shortcut hint rendered below the Hero composer.
class AgentHeroStarterPills extends StatelessWidget {
  const AgentHeroStarterPills({
    super.key,
    required this.onFillSuggestion,
    this.onOrganizeCapture,
    this.loadingCaptureSource = false,
  });

  final ValueChanged<String> onFillSuggestion;
  final VoidCallback? onOrganizeCapture;
  final bool loadingCaptureSource;

  static const _suggestions = <({IconData icon, String title, String prompt})>[
    (
      icon: LucideIcons.filePenLine,
      title: '梳理一篇主题笔记',
      prompt: '请结合我的知识库相关页面，帮我梳理一篇结构清晰的主题笔记大纲：',
    ),
    (
      icon: LucideIcons.inbox,
      title: '整理最近收集',
      prompt: '请帮我查看最近的收集箱内容，归类提炼核心要点并给出整理建议。',
    ),
    (
      icon: LucideIcons.search,
      title: '调研并形成草稿',
      prompt: '请帮我围绕以下主题检索资料、对比关键结论，并起草一篇可供审阅的文章：',
    ),
    (
      icon: LucideIcons.sparkles,
      title: '润色与结构优化',
      prompt: '请帮我审阅下面这段内容，指出结构问题并给出精炼流畅的改写建议：',
    ),
  ];

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return ConstrainedBox(
      constraints: const BoxConstraints(maxWidth: 740),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          Wrap(
            alignment: WrapAlignment.center,
            spacing: 8,
            runSpacing: 8,
            children: <Widget>[
              for (final item in _suggestions)
                _StarterPill(
                  icon: item.icon,
                  label: item.title,
                  onTap: () => onFillSuggestion(item.prompt),
                ),
              if (onOrganizeCapture != null)
                _StarterPill(
                  icon: LucideIcons.fileText,
                  label: '按卡片生成文章',
                  accent: true,
                  onTap: loadingCaptureSource ? null : onOrganizeCapture,
                ),
            ],
          ),
          const SizedBox(height: 16),
          Text(
            '输入 @ 引用页面或收集 · 输入 / 调用技能 · 支持拖入文章与本地文件',
            textAlign: TextAlign.center,
            style: kb.uiTextStyle(fontSize: 11.5, color: kb.fgFaint),
          ),
        ],
      ),
    );
  }
}

class _StarterPill extends StatefulWidget {
  const _StarterPill({
    required this.icon,
    required this.label,
    required this.onTap,
    this.accent = false,
  });

  final IconData icon;
  final String label;
  final VoidCallback? onTap;
  final bool accent;

  @override
  State<_StarterPill> createState() => _StarterPillState();
}

class _StarterPillState extends State<_StarterPill> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final enabled = widget.onTap != null;
    final bg = widget.accent
        ? (_hovered ? kb.accentSoft : kb.accentSoft.withValues(alpha: 0.72))
        : (_hovered ? kb.surface : kb.subtle.withValues(alpha: 0.72));
    final iconColor = !enabled
        ? kb.fgFaint
        : widget.accent
        ? kb.accent
        : _hovered
        ? kb.fg
        : kb.fgMuted;
    final textColor = !enabled
        ? kb.fgFaint
        : widget.accent
        ? kb.accentFg
        : kb.fg;

    return MouseRegion(
      cursor: enabled ? SystemMouseCursors.click : SystemMouseCursors.basic,
      onEnter: (_) => setState(() => _hovered = true),
      onExit: (_) => setState(() => _hovered = false),
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTap: widget.onTap,
        child: AnimatedContainer(
          duration: KbMotion.fastOf(context),
          curve: KbMotion.curve,
          padding: const EdgeInsets.symmetric(horizontal: 13, vertical: 7.5),
          decoration: BoxDecoration(
            color: bg,
            borderRadius: BorderRadius.circular(999),
            boxShadow: _hovered ? kb.shadowCard : null,
          ),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              Icon(widget.icon, size: 13.5, color: iconColor),
              const SizedBox(width: 6),
              Flexible(
                child: Text(
                  widget.label,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: kb.uiTextStyle(
                    fontSize: 12.5,
                    fontWeight: FontWeight.w500,
                    color: textColor,
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _ComposerContextOption extends StatefulWidget {
  const _ComposerContextOption({
    required this.icon,
    required this.label,
    required this.onTap,
  });

  final IconData icon;
  final String label;
  final VoidCallback onTap;

  @override
  State<_ComposerContextOption> createState() => _ComposerContextOptionState();
}

class _ComposerContextOptionState extends State<_ComposerContextOption> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return MouseRegion(
      cursor: SystemMouseCursors.click,
      onEnter: (_) => setState(() => _hovered = true),
      onExit: (_) => setState(() => _hovered = false),
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTap: widget.onTap,
        child: Container(
          constraints: const BoxConstraints(minHeight: 30),
          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 5),
          decoration: BoxDecoration(
            color: _hovered ? kb.hover : Colors.transparent,
            borderRadius: kb.borderRadiusMenuItem,
          ),
          child: Row(
            children: <Widget>[
              Icon(widget.icon, size: 14, color: kb.fgMuted),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  widget.label,
                  style: kb.uiTextStyle(fontSize: 13, color: kb.fg),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
