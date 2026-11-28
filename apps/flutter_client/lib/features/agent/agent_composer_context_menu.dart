// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';

class AgentComposerContextMenu extends StatefulWidget {
  const AgentComposerContextMenu({
    super.key,
    required this.enabled,
    required this.onOrganizeCapture,
    required this.onPickFiles,
    required this.onPasteImage,
    required this.onPickContext,
  });

  final bool enabled;
  final VoidCallback? onOrganizeCapture;
  final VoidCallback onPickFiles, onPasteImage;
  final ValueChanged<String> onPickContext;

  @override
  State<AgentComposerContextMenu> createState() =>
      _AgentComposerContextMenuState();
}

class _AgentComposerContextMenuState extends State<AgentComposerContextMenu> {
  final _contextPopover = ShadPopoverController();

  @override
  void dispose() {
    _contextPopover.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return ShadPopover(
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
            if (widget.onOrganizeCapture != null)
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
          cursor: widget.enabled
              ? SystemMouseCursors.click
              : SystemMouseCursors.basic,
          child: GestureDetector(
            behavior: HitTestBehavior.opaque,
            onTap: widget.enabled ? _contextPopover.toggle : null,
            child: Container(
              width: 28,
              height: 28,
              decoration: BoxDecoration(
                color: kb.subtle.withValues(alpha: widget.enabled ? 1.0 : 0.45),
                borderRadius: kb.borderRadiusMenuItem,
              ),
              alignment: Alignment.center,
              child: Icon(
                LucideIcons.plus,
                size: 15,
                color: widget.enabled ? kb.fg : kb.fgFaint,
              ),
            ),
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
