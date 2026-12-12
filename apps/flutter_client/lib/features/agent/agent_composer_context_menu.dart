// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../app/responsive_layout.dart';
import '../../ui/core/ui_core.dart';
import 'agent_ui_kit.dart';

class AgentComposerContextMenu extends StatefulWidget {
  const AgentComposerContextMenu({
    super.key,
    required this.enabled,
    required this.onOrganizeCapture,
    required this.onPickFiles,
    required this.onPasteImage,
    required this.onPickContext,
    this.readOnly = false,
    this.onToggleReadOnly,
  });

  final bool enabled;
  final VoidCallback? onOrganizeCapture;
  final VoidCallback onPickFiles, onPasteImage;
  final ValueChanged<String> onPickContext;
  final bool readOnly;
  final VoidCallback? onToggleReadOnly;

  @override
  State<AgentComposerContextMenu> createState() =>
      _AgentComposerContextMenuState();
}

class _AgentComposerContextMenuState extends State<AgentComposerContextMenu> {
  final _contextPopover = ShadPopoverController();
  bool _hovered = false;

  @override
  void dispose() {
    _contextPopover.dispose();
    super.dispose();
  }

  Widget _buildOptions({required VoidCallback close}) => Column(
    mainAxisSize: MainAxisSize.min,
    crossAxisAlignment: CrossAxisAlignment.stretch,
    children: <Widget>[
      if (widget.onToggleReadOnly != null)
        _ComposerContextOption(
          icon: LucideIcons.eye,
          label: widget.readOnly ? '取消本次只读' : '本次只读',
          onTap: () {
            close();
            widget.onToggleReadOnly?.call();
          },
        ),
      if (widget.onOrganizeCapture != null && !widget.readOnly)
        _ComposerContextOption(
          icon: LucideIcons.fileText,
          label: '按卡片生成文章',
          onTap: () {
            close();
            widget.onOrganizeCapture?.call();
          },
        ),
      _ComposerContextOption(
        icon: LucideIcons.upload,
        label: '添加本地文件',
        onTap: () {
          close();
          widget.onPickFiles();
        },
      ),
      _ComposerContextOption(
        icon: LucideIcons.clipboardPaste,
        label: '粘贴图片',
        onTap: () {
          close();
          widget.onPasteImage();
        },
      ),
      _ComposerContextOption(
        icon: LucideIcons.fileText,
        label: '添加页面',
        onTap: () {
          close();
          widget.onPickContext('document');
        },
      ),
      _ComposerContextOption(
        icon: LucideIcons.inbox,
        label: '添加收集卡片',
        onTap: () {
          close();
          widget.onPickContext('capture');
        },
      ),
    ],
  );

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final compact = isCompactViewport(context);

    final trigger = Tooltip(
      message: '添加上下文',
      child: MouseRegion(
        cursor: widget.enabled
            ? SystemMouseCursors.click
            : SystemMouseCursors.basic,
        onEnter: (_) => setState(() => _hovered = true),
        onExit: (_) => setState(() => _hovered = false),
        child: GestureDetector(
          behavior: HitTestBehavior.opaque,
          onTap: widget.enabled
              ? () {
                  if (compact) {
                    showAgentAdaptiveSheet<void>(
                      context: context,
                      title: '添加上下文',
                      builder: (sheetContext) => _buildOptions(
                        close: () {
                          if (sheetContext.mounted) {
                            Navigator.of(sheetContext).pop();
                          }
                        },
                      ),
                    );
                  } else {
                    _contextPopover.toggle();
                  }
                }
              : null,
          child: AnimatedContainer(
            duration: KbMotion.fastOf(context),
            width: 32,
            height: 32,
            decoration: BoxDecoration(
              color: _hovered && widget.enabled ? kb.hover : Colors.transparent,
              borderRadius: kb.borderRadiusControl,
            ),
            alignment: Alignment.center,
            child: Icon(
              LucideIcons.plus,
              size: 17,
              color: widget.enabled ? kb.fgMuted : kb.fgFaint,
            ),
          ),
        ),
      ),
    );

    if (compact) return trigger;

    return ShadPopover(
      controller: _contextPopover,
      anchor: const ShadAnchorAuto(
        offset: Offset(0, -6),
        followerAnchor: Alignment.topCenter,
        targetAnchor: Alignment.topCenter,
        fallback: ShadAnchorAuto(
          offset: Offset(0, 6),
          followerAnchor: Alignment.bottomCenter,
          targetAnchor: Alignment.bottomCenter,
        ),
      ),
      padding: const EdgeInsets.all(6),
      popover: (_) => SizedBox(
        width: 176,
        child: _buildOptions(close: _contextPopover.hide),
      ),
      child: trigger,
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
    final compact = isCompactViewport(context);
    return MouseRegion(
      cursor: SystemMouseCursors.click,
      onEnter: (_) => setState(() => _hovered = true),
      onExit: (_) => setState(() => _hovered = false),
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTap: widget.onTap,
        child: Container(
          constraints: BoxConstraints(minHeight: compact ? 44 : 30),
          padding: EdgeInsets.symmetric(
            horizontal: compact ? 10 : 8,
            vertical: compact ? 10 : 5,
          ),
          decoration: BoxDecoration(
            color: _hovered ? kb.hover : Colors.transparent,
            borderRadius: kb.borderRadiusMenuItem,
          ),
          child: Row(
            children: <Widget>[
              Icon(widget.icon, size: compact ? 16 : 14, color: kb.fgMuted),
              const SizedBox(width: 10),
              Expanded(
                child: Text(
                  widget.label,
                  style: kb.uiTextStyle(
                    fontSize: compact ? 14 : 13,
                    color: kb.fg,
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
