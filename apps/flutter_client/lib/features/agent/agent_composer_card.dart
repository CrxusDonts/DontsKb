import 'package:desktop_drop/desktop_drop.dart';
// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../app/responsive_layout.dart';
import '../../ui/core/ui_core.dart';
import 'agent_composer_chip_tray.dart';
import 'agent_composer_quick_results.dart';
import 'agent_composer_toolbar.dart';
import 'agent_excerpt.dart';
import 'agent_input_uploads.dart';
import 'agent_mobile_composer_sheet.dart';
import 'agent_mobile_layout.dart';
import 'agent_page_reference.dart';
import 'agent_quick_menu.dart';
import 'agent_replace_task_support.dart';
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
    this.readOnly = false,
    this.onToggleReadOnly,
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
    this.maxWidth = 768.0,
    this.mobileConfig,
    this.replaceTask,
    this.onCancelReplaceTask,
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
  final bool readOnly;
  final VoidCallback? onToggleReadOnly;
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
  final double maxWidth;
  final AgentMobileComposerConfig? mobileConfig;
  final AgentReplaceTaskTarget? replaceTask;
  final VoidCallback? onCancelReplaceTask;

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
                final compactMobile = agentIsCompactMobile(context);
                final foldableWide = agentIsFoldableWide(context);
                final useSingleRowPill =
                    widget.mobileConfig != null &&
                    (compactMobile || foldableWide);
                final card = _buildCard(
                  context,
                  draggingPage: draggingPage,
                  composerWidth: outerWidth,
                  useSingleRowPill: useSingleRowPill,
                  showInlineModelPill:
                      foldableWide &&
                      !(AgentMobileScope.maybeOf(context)?.isCompanion ??
                          false),
                );
                final paddedCard = useSingleRowPill
                    ? SafeArea(
                        top: false,
                        child: Padding(
                          padding: const EdgeInsets.fromLTRB(12, 4, 12, 8),
                          child: card,
                        ),
                      )
                    : Padding(
                        padding: isCompactViewport(context)
                            ? const EdgeInsets.fromLTRB(12, 4, 12, 8)
                            : const EdgeInsets.fromLTRB(16, 6, 16, 16),
                        child: card,
                      );
                return TweenAnimationBuilder<double>(
                  tween: Tween<double>(end: widget.maxWidth),
                  duration: KbMotion.panelOf(context),
                  curve: KbMotion.curve,
                  child: paddedCard,
                  builder: (context, animatedMaxWidth, child) => ConstrainedBox(
                    key: const ValueKey('agent-composer-max-width'),
                    constraints: BoxConstraints(maxWidth: animatedMaxWidth),
                    child: child,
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
    required bool useSingleRowPill,
    required bool showInlineModelPill,
  }) {
    final kb = context.kb;
    final activeDrag = _draggingFiles || draggingPage;
    final surfaceColor = kb.readingSurface;
    final composerRadius = useSingleRowPill
        ? BorderRadius.circular(kb.radiusPanel)
        : kb.borderRadiusHeroPanel;
    final innerClipRadius = BorderRadius.circular(
      (useSingleRowPill ? kb.radiusPanel : kb.radiusHeroPanel) - 1,
    );
    final mobileConfig = widget.mobileConfig;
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
                if (widget.readOnly)
                  AgentReadOnlyBanner(onCancel: widget.onToggleReadOnly),
                if (widget.replaceTask case final target?)
                  AgentComposerReplaceBanner(
                    target: target,
                    disabled: widget.preparingSend || widget.busy,
                    onCancel: widget.onCancelReplaceTask,
                  ),
                ListenableBuilder(
                  listenable: widget.inputController,
                  builder: (context, _) => AgentComposerCompactCommandBar(
                    text: widget.inputController.text,
                    canCompact: widget.canCompact,
                    compacting: widget.compacting,
                    compactDisabledReason: widget.compactDisabledReason,
                  ),
                ),
                if (_hasChips)
                  AgentComposerChipTray(
                    uploads: widget.uploads,
                    selectedDocuments: widget.selectedDocuments,
                    selectedCaptures: widget.selectedCaptures,
                    selectedSkills: widget.selectedSkills,
                    documentId: widget.documentId,
                    captureId: widget.captureId,
                    attachedExcerpt: widget.attachedExcerpt,
                    workflow: widget.workflow,
                    targetRefLabel: widget.targetRefLabel,
                    articleSourceLabel: widget.articleSourceLabel,
                    articleTargetLabel: widget.articleTargetLabel,
                    busy: widget.busy,
                    preparingSend: widget.preparingSend,
                    hasUnresolvedSubmission: widget.hasUnresolvedSubmission,
                    canSend: widget.canSend,
                    canRemoveContext: widget.canRemoveContext,
                    onRemoveWorkflow: widget.onRemoveWorkflow,
                    onRemoveExcerpt: widget.onRemoveExcerpt,
                    onRemoveDocument: widget.onRemoveDocument,
                    onOpenDocument: widget.onOpenDocument,
                    onRemoveCapture: widget.onRemoveCapture,
                    onRemoveSkill: widget.onRemoveSkill,
                    onRemoveTargetRef: widget.onRemoveTargetRef,
                    onRemoveArticleSource: widget.onRemoveArticleSource,
                    onRemoveArticleTarget: widget.onRemoveArticleTarget,
                  ),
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
                if (useSingleRowPill && mobileConfig != null)
                  ListenableBuilder(
                    listenable: widget.inputController,
                    builder: (context, _) {
                      final value = widget.inputController.value;
                      final hasText = value.text.trim().isNotEmpty;
                      final isCompactCmd =
                          parseAgentSlashCommand(value.text) != null;
                      final composing =
                          value.composing.isValid &&
                          !value.composing.isCollapsed;
                      final supplementButton =
                          hasText &&
                              !isCompactCmd &&
                              widget.onSupplement != null
                          ? TextButton(
                              style: TextButton.styleFrom(
                                tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                                minimumSize: const Size(0, 26),
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 10,
                                  vertical: 2,
                                ),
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
                                  fontSize: 11.5,
                                  fontWeight: FontWeight.w600,
                                  color: kb.accentFg,
                                ),
                              ),
                            )
                          : null;
                      final mobileTextField = TextField(
                        focusNode: widget.focusNode,
                        readOnly: widget.hasPendingSteer,
                        controller: widget.inputController,
                        minLines: 1,
                        maxLines: 5,
                        style: kb.uiTextStyle(
                          fontSize: 14.5,
                          height: 1.4,
                          color: kb.ink,
                        ),
                        decoration: InputDecoration(
                          isDense: true,
                          filled: false,
                          hintText: widget.workflow is ReplaceArticleDiagram
                              ? '描述你想怎样修改这张图…'
                              : widget.targetRefLabel != null
                              ? '描述你想如何修改这份内容…'
                              : '向 Agent 提问…',
                          hintStyle: kb.uiTextStyle(
                            fontSize: 14.5,
                            color: kb.ink3,
                          ),
                          border: InputBorder.none,
                          enabledBorder: InputBorder.none,
                          focusedBorder: InputBorder.none,
                          contentPadding: const EdgeInsets.symmetric(
                            horizontal: 10,
                            vertical: 9,
                          ),
                        ),
                      );
                      return Column(
                        mainAxisSize: MainAxisSize.min,
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: <Widget>[
                          AgentMobileComposerStatusStrip(
                            config: mobileConfig,
                            supplementButton: supplementButton,
                          ),
                          AgentMobileComposerRow(
                            value: value,
                            textField: mobileTextField,
                            hasSendableContentWithoutText:
                                widget.hasSendableContentWithoutText,
                            canSend: widget.canSend,
                            sendLabel: widget.sendLabel,
                            onSend: widget.onSend,
                            activeRunningTask: widget.activeRunningTask,
                            onStopRunningTask: widget.onStopRunningTask,
                            stopLabel: widget.stopLabel,
                            busy: widget.busy,
                            preparingSend: widget.preparingSend,
                            hasUnresolvedSubmission:
                                widget.hasUnresolvedSubmission,
                            compacting: widget.compacting,
                            inlineModelControl: showInlineModelPill
                                ? widget.modelControl
                                : null,
                            onOpenSheet: () => showAgentMobileComposerSheet(
                              context,
                              config: mobileConfig,
                              canAttachContext: widget.canAttachContext,
                              onPickFiles: widget.onPickFiles,
                              onPickContext: widget.onPickContext,
                              readOnly: widget.readOnly,
                              onToggleReadOnly: widget.onToggleReadOnly,
                              onOrganizeCapture: widget.captureId == null
                                  ? null
                                  : widget.onOrganizeCapture,
                            ),
                          ),
                        ],
                      );
                    },
                  )
                else ...<Widget>[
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
                    builder: (context, _) => AgentComposerToolbar(
                      value: widget.inputController.value,
                      composerWidth: composerWidth,
                      hasSendableContentWithoutText:
                          widget.hasSendableContentWithoutText,
                      onSupplement: widget.onSupplement,
                      supplementLabel: widget.supplementLabel,
                      canAttachContext: widget.canAttachContext,
                      captureId: widget.captureId,
                      busy: widget.busy,
                      preparingSend: widget.preparingSend,
                      hasUnresolvedSubmission: widget.hasUnresolvedSubmission,
                      canSend: widget.canSend,
                      sendLabel: widget.sendLabel,
                      onSend: widget.onSend,
                      activeRunningTask: widget.activeRunningTask,
                      onStopRunningTask: widget.onStopRunningTask,
                      stopLabel: widget.stopLabel,
                      onPickFiles: widget.onPickFiles,
                      onPasteImage: widget.onPasteImage,
                      onOrganizeCapture: widget.onOrganizeCapture,
                      onPickContext: widget.onPickContext,
                      readOnly: widget.readOnly,
                      onToggleReadOnly: widget.onToggleReadOnly,
                      approvalControl: widget.approvalControl,
                      modelControl: widget.modelControl,
                      contextMeterControl: widget.contextMeterControl,
                      compacting: widget.compacting,
                    ),
                  ),
                ],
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
}
