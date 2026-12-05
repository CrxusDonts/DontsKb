// ignore: deprecated_member_use
import 'package:desktop_drop/desktop_drop.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import 'package:dontskb_client/ui/core/ui_core.dart';

import 'capture_models.dart';
import 'capture_repository.dart';
import 'capture_widgets.dart';

/// Full-width Native frosted-glass quick capture composer panel (`radiusPanel`
/// 26px `KbGlassPanel`, focus/drop ring, auto-growing input up to 132px, inline
/// image thumbnail strip, extracted `#tag` chips, and bottom action bar with
/// Glow primary capsule save).
class CaptureQuickBar extends StatefulWidget {
  const CaptureQuickBar({
    super.key,
    required this.textController,
    required this.tagController,
    required this.focusNode,
    required this.files,
    required this.tags,
    required this.availableTags,
    required this.saving,
    required this.reading,
    required this.dragging,
    required this.dropEnabled,
    required this.error,
    required this.confirmationMessage,
    required this.onDragChanged,
    required this.onDropDone,
    required this.onPaste,
    required this.onSubmit,
    required this.onPickFiles,
    required this.onRemoveFile,
    required this.onAddTag,
    required this.onPickTag,
    required this.onRemoveTag,
    required this.onExpandFullForm,
  });

  final TextEditingController textController;
  final TextEditingController tagController;
  final FocusNode focusNode;
  final List<CaptureDraftFile> files;
  final List<String> tags;
  final List<CaptureTagSummary> availableTags;
  final bool saving;
  final bool reading;
  final bool dragging;
  final bool dropEnabled;
  final String? error;
  final String? confirmationMessage;
  final ValueChanged<bool> onDragChanged;
  final ValueChanged<DropDoneDetails> onDropDone;
  final VoidCallback onPaste;
  final VoidCallback onSubmit;
  final VoidCallback onPickFiles;
  final ValueChanged<CaptureDraftFile> onRemoveFile;
  final VoidCallback onAddTag;
  final ValueChanged<String> onPickTag;
  final ValueChanged<String> onRemoveTag;
  final VoidCallback onExpandFullForm;

  @override
  State<CaptureQuickBar> createState() => _CaptureQuickBarState();
}

class _CaptureQuickBarState extends State<CaptureQuickBar> {
  bool _hasFocus = false;

  @override
  void initState() {
    super.initState();
    _hasFocus = widget.focusNode.hasFocus;
    widget.focusNode.addListener(_handleFocus);
  }

  @override
  void didUpdateWidget(covariant CaptureQuickBar oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.focusNode != widget.focusNode) {
      oldWidget.focusNode.removeListener(_handleFocus);
      _hasFocus = widget.focusNode.hasFocus;
      widget.focusNode.addListener(_handleFocus);
    }
  }

  @override
  void dispose() {
    widget.focusNode.removeListener(_handleFocus);
    super.dispose();
  }

  void _handleFocus() {
    if (!mounted) return;
    final focused = widget.focusNode.hasFocus;
    if (focused != _hasFocus) {
      setState(() => _hasFocus = focused);
    }
  }

  bool get _locked => widget.saving || widget.reading;

  bool get _isTextComposing {
    final range = widget.textController.value.composing;
    return range.isValid && !range.isCollapsed;
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final assignedLower = widget.tags.map((t) => t.toLowerCase()).toSet();
    final pickableTags = widget.availableTags
        .where((item) => !assignedLower.contains(item.name.toLowerCase()))
        .take(16)
        .toList();

    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
      child: DropTarget(
        enable: widget.dropEnabled && !_locked,
        onDragEntered: (_) => widget.onDragChanged(true),
        onDragExited: (_) => widget.onDragChanged(false),
        onDragDone: widget.onDropDone,
        child: AnimatedContainer(
          duration: KbMotion.overlayOf(context),
          curve: KbMotion.curve,
          decoration: BoxDecoration(
            borderRadius: kb.borderRadiusPanel,
            boxShadow: _hasFocus || widget.dragging
                ? <BoxShadow>[
                    BoxShadow(
                      color: kb.amber.withValues(alpha: 0.32),
                      blurRadius: 0,
                      spreadRadius: 1.5,
                    ),
                  ]
                : const <BoxShadow>[],
          ),
          child: KbGlassPanel(
            radius: kb.radiusPanel,
            material: widget.dragging
                ? KbGlassMaterial.chrome
                : KbGlassMaterial.glass,
            padding: const EdgeInsets.fromLTRB(20, 14, 16, 10),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Focus(
                  onKeyEvent: (_, event) {
                    final keyboard = HardwareKeyboard.instance;
                    if (event is KeyDownEvent &&
                        event.logicalKey == LogicalKeyboardKey.keyV &&
                        (keyboard.isMetaPressed || keyboard.isControlPressed) &&
                        !keyboard.isAltPressed &&
                        !keyboard.isShiftPressed) {
                      if (_isTextComposing) return KeyEventResult.ignored;
                      widget.onPaste();
                      return KeyEventResult.handled;
                    }
                    if (event is! KeyDownEvent ||
                        event.logicalKey != LogicalKeyboardKey.enter ||
                        keyboard.isShiftPressed) {
                      return KeyEventResult.ignored;
                    }
                    if (_isTextComposing) return KeyEventResult.ignored;
                    widget.onSubmit();
                    return KeyEventResult.handled;
                  },
                  child: ConstrainedBox(
                    constraints: const BoxConstraints(maxHeight: 132),
                    child: TextField(
                      controller: widget.textController,
                      focusNode: widget.focusNode,
                      readOnly: _locked,
                      minLines: 2,
                      maxLines: null,
                      style: kb.uiTextStyle(
                        fontSize: 14.5,
                        height: 1.65,
                        color: kb.ink,
                      ),
                      decoration: InputDecoration(
                        hintText: '粘贴链接、留下摘录，或写下一个念头…',
                        hintStyle: kb.uiTextStyle(
                          fontSize: 14.5,
                          height: 1.65,
                          color: kb.ink3,
                        ),
                        border: InputBorder.none,
                        enabledBorder: InputBorder.none,
                        focusedBorder: InputBorder.none,
                        filled: false,
                        isDense: true,
                        contentPadding: const EdgeInsets.symmetric(vertical: 4),
                      ),
                    ),
                  ),
                ),
                if (widget.files.isNotEmpty) ...[
                  const SizedBox(height: 8),
                  SizedBox(
                    height: 84,
                    child: ListView.separated(
                      scrollDirection: Axis.horizontal,
                      itemCount: widget.files.length,
                      separatorBuilder: (_, _) => const SizedBox(width: 8),
                      itemBuilder: (context, index) =>
                          _stagedFileCard(context, widget.files[index]),
                    ),
                  ),
                ],
                if (widget.tags.isNotEmpty) ...[
                  const SizedBox(height: 8),
                  Wrap(
                    spacing: 6,
                    runSpacing: 6,
                    children: [
                      for (final name in widget.tags)
                        CaptureTagChip(
                          label: name,
                          active: true,
                          deleteTooltip: '移除标签：$name',
                          onDelete: _locked
                              ? null
                              : () => widget.onRemoveTag(name),
                        ),
                    ],
                  ),
                ],
                const SizedBox(height: 6),
                Row(
                  children: [
                    Icon(LucideIcons.hash, size: 13, color: kb.ink3),
                    const SizedBox(width: 6),
                    Expanded(
                      child: TextField(
                        controller: widget.tagController,
                        enabled: !_locked,
                        textInputAction: TextInputAction.done,
                        onSubmitted: (_) => widget.onAddTag(),
                        style: kb.uiTextStyle(
                          fontSize: 12.5,
                          height: 1.35,
                          color: kb.ink,
                        ),
                        decoration: InputDecoration(
                          labelText: '添加收集标签',
                          labelStyle: kb.uiTextStyle(
                            fontSize: 12,
                            color: kb.ink3,
                          ),
                          floatingLabelBehavior: FloatingLabelBehavior.never,
                          isDense: true,
                          filled: false,
                          border: InputBorder.none,
                          enabledBorder: InputBorder.none,
                          focusedBorder: InputBorder.none,
                          contentPadding: const EdgeInsets.symmetric(
                            vertical: 4,
                          ),
                        ),
                      ),
                    ),
                    IconButton(
                      onPressed: _locked ? null : widget.onAddTag,
                      icon: Icon(LucideIcons.plus, size: 15, color: kb.ink2),
                      tooltip: '添加收集标签',
                      visualDensity: VisualDensity.compact,
                      constraints: const BoxConstraints(
                        minWidth: 28,
                        minHeight: 28,
                      ),
                      padding: EdgeInsets.zero,
                    ),
                  ],
                ),
                if (widget.error != null) ...[
                  const SizedBox(height: 6),
                  KbBanner(
                    message: widget.error!,
                    tone: KbStatusTone.danger,
                    rounded: true,
                    bordered: true,
                    padding: const EdgeInsets.symmetric(
                      horizontal: 12,
                      vertical: 8,
                    ),
                  ),
                ],
                Padding(
                  padding: const EdgeInsets.only(top: 6),
                  child: DecoratedBox(
                    decoration: BoxDecoration(
                      border: Border(
                        top: BorderSide(color: kb.hairline, width: 0.5),
                      ),
                    ),
                    child: Padding(
                      padding: const EdgeInsets.only(top: 8),
                      child: LayoutBuilder(
                        builder: (context, constraints) {
                          final showShortcutHint = constraints.maxWidth >= 460;
                          return Row(
                            children: [
                              IconButton(
                                onPressed: _locked ? null : widget.onPickFiles,
                                icon: Icon(
                                  LucideIcons.paperclip,
                                  size: 16,
                                  color: kb.ink2,
                                ),
                                tooltip: '添加文件',
                                visualDensity: VisualDensity.compact,
                                constraints: const BoxConstraints(
                                  minWidth: 30,
                                  minHeight: 30,
                                ),
                                padding: EdgeInsets.zero,
                              ),
                              if (pickableTags.isNotEmpty)
                                PopupMenuButton<String>(
                                  tooltip: '选择标签',
                                  enabled: !_locked,
                                  icon: Icon(
                                    LucideIcons.hash,
                                    size: 15,
                                    color: kb.ink2,
                                  ),
                                  onSelected: widget.onPickTag,
                                  itemBuilder: (menuContext) => [
                                    for (final item in pickableTags)
                                      kbPopupMenuItem<String>(
                                        menuContext,
                                        value: item.name,
                                        label: '#${item.name}',
                                        height: 34,
                                        trailing: item.count > 0
                                            ? Text(
                                                '${item.count}',
                                                style: kb.tabularTextStyle(
                                                  fontSize: 11.5,
                                                  color: kb.ink3,
                                                ),
                                              )
                                            : null,
                                      ),
                                  ],
                                ),
                              IconButton(
                                onPressed: _locked
                                    ? null
                                    : widget.onExpandFullForm,
                                icon: Icon(
                                  LucideIcons.slidersHorizontal,
                                  size: 15,
                                  color: kb.ink2,
                                ),
                                tooltip: '标题、追记与图片',
                                visualDensity: VisualDensity.compact,
                                constraints: const BoxConstraints(
                                  minWidth: 30,
                                  minHeight: 30,
                                ),
                                padding: EdgeInsets.zero,
                              ),
                              const SizedBox(width: 8),
                              Expanded(
                                child: widget.confirmationMessage != null
                                    ? Row(
                                        mainAxisSize: MainAxisSize.min,
                                        children: [
                                          Icon(
                                            LucideIcons.check,
                                            size: 13,
                                            color: kb.success,
                                          ),
                                          const SizedBox(width: 4),
                                          Flexible(
                                            child: Text(
                                              widget.confirmationMessage!,
                                              maxLines: 1,
                                              overflow: TextOverflow.ellipsis,
                                              style: kb.uiTextStyle(
                                                fontSize: 12,
                                                fontWeight: FontWeight.w500,
                                                color: kb.success,
                                              ),
                                            ),
                                          ),
                                        ],
                                      )
                                    : showShortcutHint
                                    ? Row(
                                        mainAxisSize: MainAxisSize.min,
                                        children: [
                                          const KbKbd('Enter'),
                                          const SizedBox(width: 5),
                                          Text(
                                            '快速收集',
                                            style: kb.uiTextStyle(
                                              fontSize: 11.5,
                                              color: kb.ink3,
                                            ),
                                          ),
                                          const SizedBox(width: 8),
                                          const KbKbd.combo(['Shift', 'Enter']),
                                          const SizedBox(width: 5),
                                          Flexible(
                                            child: Text(
                                              '换行',
                                              overflow: TextOverflow.ellipsis,
                                              style: kb.uiTextStyle(
                                                fontSize: 11.5,
                                                color: kb.ink3,
                                              ),
                                            ),
                                          ),
                                        ],
                                      )
                                    : const SizedBox.shrink(),
                              ),
                              const SizedBox(width: 8),
                              CaptureActionButton(
                                label: '保存',
                                busyLabel: '正在保存',
                                primary: true,
                                busy: widget.saving,
                                compact: true,
                                onPressed: _locked ? null : widget.onSubmit,
                              ),
                            ],
                          );
                        },
                      ),
                    ),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  Widget _stagedFileCard(BuildContext context, CaptureDraftFile file) {
    final kb = context.kb;
    return Container(
      width: 108,
      decoration: BoxDecoration(
        color: kb.well,
        borderRadius: kb.borderRadiusRibbon,
        border: Border.all(color: kb.hairline, width: 0.5),
      ),
      clipBehavior: Clip.antiAlias,
      child: Stack(
        children: [
          Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Expanded(
                child: file.isImage && file.bytes != null
                    ? Image.memory(
                        file.bytes!,
                        fit: BoxFit.cover,
                        errorBuilder: (_, _, _) => Center(
                          child: Icon(
                            LucideIcons.image,
                            size: 18,
                            color: kb.ink3,
                          ),
                        ),
                      )
                    : Center(
                        child: Icon(
                          LucideIcons.paperclip,
                          size: 18,
                          color: kb.ink2,
                        ),
                      ),
              ),
              Container(
                color: kb.readingSurface.withValues(alpha: 0.94),
                padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 3),
                child: Text(
                  file.file.name,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: kb.uiTextStyle(fontSize: 11, color: kb.ink2),
                ),
              ),
            ],
          ),
          Positioned(
            right: 4,
            top: 4,
            child: Tooltip(
              message: '移除附件 ${file.file.name}',
              child: MouseRegion(
                cursor: _locked
                    ? SystemMouseCursors.basic
                    : SystemMouseCursors.click,
                child: GestureDetector(
                  onTap: _locked ? null : () => widget.onRemoveFile(file),
                  child: Container(
                    width: 20,
                    height: 20,
                    decoration: BoxDecoration(
                      color: kb.glassChrome,
                      shape: BoxShape.circle,
                      border: Border.all(color: kb.rimFlat, width: 0.5),
                    ),
                    alignment: Alignment.center,
                    child: Icon(LucideIcons.x, size: 12, color: kb.ink),
                  ),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}
