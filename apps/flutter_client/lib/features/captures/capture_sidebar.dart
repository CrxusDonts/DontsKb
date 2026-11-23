// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import 'package:dontskb_client/ui/core/ui_core.dart';

import 'capture_repository.dart';

class CaptureSidebar extends StatelessWidget {
  const CaptureSidebar({
    super.key,
    required this.view,
    required this.kind,
    required this.tag,
    required this.counts,
    required this.tags,
    required this.onView,
    required this.onKind,
    required this.onTag,
  });

  static const _views = [
    ('all', '全部收藏', LucideIcons.inbox, 'total'),
    ('pinned', '星标置顶', LucideIcons.star, 'pinned'),
    ('random', '随便看看', LucideIcons.shuffle, null),
    ('archived', '已归档', LucideIcons.archive, 'archived'),
    ('trashed', '收集回收站', LucideIcons.trash2, 'trashed'),
  ];

  static const _kinds = [
    ('note', '想法', LucideIcons.stickyNote),
    ('link', '链接', LucideIcons.link2),
    ('quote', '摘录', LucideIcons.quote),
    ('image', '图片', LucideIcons.image),
  ];

  final String view, kind, tag;
  final Map<String, int> counts;
  final List<CaptureTagSummary> tags;
  final ValueChanged<String>? onView, onKind, onTag;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return ColoredBox(
      color: kb.sidebar,
      child: CustomScrollView(
        key: const PageStorageKey('capture-sidebar-scroll'),
        slivers: [
          SliverPadding(
            padding: const EdgeInsets.fromLTRB(10, 6, 10, 4),
            sliver: SliverToBoxAdapter(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  _sectionLabel(context, '视图筛选'),
                  for (final (id, label, icon, countKey) in _views)
                    _SidebarRow(
                      key: ValueKey('capture-filter-view-$id'),
                      icon: icon,
                      label: label,
                      selected: view == id,
                      count: counts[countKey],
                      onTap: onView == null ? null : () => onView!(id),
                    ),
                  const SizedBox(height: 12),
                  _sectionLabel(context, '类型'),
                  Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 2),
                    child: Wrap(
                      spacing: 6,
                      runSpacing: 6,
                      children: [
                        for (final (id, label, icon) in _kinds)
                          _KindPill(
                            key: ValueKey('capture-filter-kind-$id'),
                            icon: icon,
                            label: label,
                            selected: kind == id,
                            onTap: onKind == null
                                ? null
                                : () => onKind!(kind == id ? '' : id),
                          ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 12),
                  Row(
                    children: [
                      Expanded(child: _sectionLabel(context, '标签')),
                      if (tag.isNotEmpty)
                        Tooltip(
                          message: '清除标签筛选',
                          child: _ClearTagButton(
                            onTap: onTag == null ? null : () => onTag!(''),
                          ),
                        ),
                    ],
                  ),
                ],
              ),
            ),
          ),
          SliverPadding(
            padding: const EdgeInsets.fromLTRB(10, 0, 10, 12),
            sliver: SliverList.builder(
              itemCount: tags.length,
              itemBuilder: (context, index) {
                final item = tags[index];
                final selected = item.name.toLowerCase() == tag.toLowerCase();
                return _SidebarRow(
                  key: ValueKey('capture-filter-tag-${item.name}'),
                  icon: LucideIcons.hash,
                  label: item.name,
                  selected: selected,
                  count: item.count,
                  onTap: onTag == null
                      ? null
                      : () => onTag!(selected ? '' : item.name),
                );
              },
            ),
          ),
        ],
      ),
    );
  }

  Widget _sectionLabel(BuildContext context, String value) {
    final kb = context.kb;
    return Padding(
      padding: const EdgeInsets.fromLTRB(8, 4, 8, 6),
      child: Text(
        value,
        style: kb.uiTextStyle(
          fontSize: 11.5,
          fontWeight: FontWeight.w500,
          letterSpacing: 0.2,
          color: kb.fgFaint,
        ),
      ),
    );
  }
}

class _SidebarRow extends StatefulWidget {
  const _SidebarRow({
    super.key,
    required this.icon,
    required this.label,
    required this.selected,
    required this.count,
    required this.onTap,
  });

  final IconData icon;
  final String label;
  final bool selected;
  final int? count;
  final VoidCallback? onTap;

  @override
  State<_SidebarRow> createState() => _SidebarRowState();
}

class _SidebarRowState extends State<_SidebarRow> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final enabled = widget.onTap != null;
    final bg = widget.selected
        ? kb.tint
        : _hovered && enabled
        ? kb.hover
        : Colors.transparent;
    final fg = widget.selected
        ? kb.tintFg
        : enabled
        ? kb.fg
        : kb.fgFaint;
    final iconColor = widget.selected
        ? kb.primary
        : enabled
        ? kb.fgMuted
        : kb.fgFaint;

    return Padding(
      padding: const EdgeInsets.only(bottom: 2),
      child: MouseRegion(
        cursor: enabled ? SystemMouseCursors.click : SystemMouseCursors.basic,
        onEnter: (_) => setState(() => _hovered = true),
        onExit: (_) => setState(() => _hovered = false),
        child: GestureDetector(
          behavior: HitTestBehavior.opaque,
          onTap: widget.onTap,
          child: Semantics(
            button: true,
            selected: widget.selected,
            enabled: enabled,
            child: AnimatedContainer(
              duration: KbMotion.fastOf(context),
              curve: KbMotion.curve,
              height: 30,
              padding: const EdgeInsets.symmetric(horizontal: 8),
              decoration: BoxDecoration(
                color: bg,
                borderRadius: kb.borderRadiusMenuItem,
              ),
              child: Row(
                children: [
                  Icon(widget.icon, size: 14, color: iconColor),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      widget.label,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: kb.uiTextStyle(
                        fontSize: 13,
                        fontWeight: widget.selected
                            ? FontWeight.w600
                            : FontWeight.w400,
                        height: 1.25,
                        color: fg,
                      ),
                    ),
                  ),
                  if (widget.count case final value? when value > 0) ...[
                    const SizedBox(width: 6),
                    Text(
                      value > 999 ? '999+' : '$value',
                      style: kb.uiTextStyle(
                        fontSize: 11.5,
                        fontWeight: FontWeight.w500,
                        color: widget.selected ? kb.tintFg : kb.fgFaint,
                      ),
                    ),
                  ],
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _KindPill extends StatefulWidget {
  const _KindPill({
    super.key,
    required this.icon,
    required this.label,
    required this.selected,
    required this.onTap,
  });

  final IconData icon;
  final String label;
  final bool selected;
  final VoidCallback? onTap;

  @override
  State<_KindPill> createState() => _KindPillState();
}

class _KindPillState extends State<_KindPill> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final enabled = widget.onTap != null;
    final bg = widget.selected
        ? kb.tint
        : _hovered && enabled
        ? kb.hover
        : kb.surface;
    final borderColor = widget.selected
        ? kb.primary.withValues(alpha: 0.32)
        : kb.line;
    final fg = widget.selected ? kb.tintFg : kb.fgMuted;

    return MouseRegion(
      cursor: enabled ? SystemMouseCursors.click : SystemMouseCursors.basic,
      onEnter: (_) => setState(() => _hovered = true),
      onExit: (_) => setState(() => _hovered = false),
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTap: widget.onTap,
        child: Semantics(
          button: true,
          selected: widget.selected,
          enabled: enabled,
          child: AnimatedContainer(
            duration: KbMotion.fastOf(context),
            curve: KbMotion.curve,
            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 5),
            decoration: BoxDecoration(
              color: bg,
              borderRadius: kb.borderRadiusMenuItem,
              border: Border.all(color: borderColor),
            ),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                Icon(
                  widget.icon,
                  size: 13,
                  color: widget.selected ? kb.primary : kb.fgMuted,
                ),
                const SizedBox(width: 5),
                Text(
                  widget.label,
                  style: kb.uiTextStyle(
                    fontSize: 12,
                    fontWeight: widget.selected
                        ? FontWeight.w500
                        : FontWeight.w400,
                    height: 1.2,
                    color: fg,
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _ClearTagButton extends StatefulWidget {
  const _ClearTagButton({required this.onTap});

  final VoidCallback? onTap;

  @override
  State<_ClearTagButton> createState() => _ClearTagButtonState();
}

class _ClearTagButtonState extends State<_ClearTagButton> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final enabled = widget.onTap != null;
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
          width: 24,
          height: 24,
          decoration: BoxDecoration(
            color: _hovered && enabled ? kb.hover : Colors.transparent,
            borderRadius: kb.borderRadiusMenuItem,
          ),
          alignment: Alignment.center,
          child: Icon(LucideIcons.x, size: 13, color: kb.fgMuted),
        ),
      ),
    );
  }
}
