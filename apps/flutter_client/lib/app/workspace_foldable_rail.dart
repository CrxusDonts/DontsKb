// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../ui/core/ui_core.dart';

/// Width of the floating frosted-glass Navigation Rail on unfolded wide
/// foldables (`foldableWide`, `>= 720dp` touch).
const double kWorkspaceFoldableRailWidth = 64.0;

/// 64dp floating frosted-glass Navigation Rail for `foldableWide` devices
/// (e.g. Xiaomi 18 Fold unfolded ~840x590dp):
/// - 12dp outer margin, 26dp continuous panel radius (`kb.radiusPanel`)
/// - Top vertical destinations: `Agent`, `收集`, `文档` with `well` active pill,
///   amber icon/label (`DESIGN.md` Hard Rules), and attention/capture dots
/// - Bottom controls: 44dp warm-glow `+` button, 40dp search circle, and 40dp
///   account avatar circle. Zero bottom bar!
class WorkspaceFoldableRail extends StatelessWidget {
  const WorkspaceFoldableRail({
    super.key,
    required this.currentPath,
    required this.onNavigate,
    required this.onPrimaryAction,
    required this.onSearch,
    required this.onOpenAccountSheet,
    this.captureCount = 0,
    this.agentHasAttention = false,
    this.username = '',
    this.primaryActionTooltip = '随手记',
    this.enableBlur = true,
  });

  final String currentPath;
  final ValueChanged<String> onNavigate;
  final VoidCallback onPrimaryAction;
  final VoidCallback onSearch;
  final VoidCallback onOpenAccountSheet;
  final int captureCount;
  final bool agentHasAttention;
  final String username;
  final String primaryActionTooltip;
  final bool enableBlur;

  static const _destinations = <(String, String, IconData, String)>[
    ('/agent', 'Agent', LucideIcons.sparkles, 'foldable-rail-agent'),
    ('/captures', '收集', LucideIcons.inbox, 'foldable-rail-captures'),
    ('/documents', '文档', LucideIcons.fileText, 'foldable-rail-documents'),
  ];

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final avatarGlyph = _railAvatarInitial(username);

    return Padding(
      padding: const EdgeInsets.fromLTRB(12, 12, 0, 12),
      child: KbGlassPanel(
        key: const ValueKey('foldable-nav-rail'),
        material: KbGlassMaterial.glass,
        width: kWorkspaceFoldableRailWidth,
        radius: kb.radiusPanel,
        enableBlur: enableBlur,
        padding: const EdgeInsets.symmetric(vertical: 10, horizontal: 6),
        child: LayoutBuilder(
          builder: (context, constraints) {
            final compactHeight = constraints.maxHeight < 390;
            return Column(
              children: <Widget>[
                for (var i = 0; i < _destinations.length; i++) ...<Widget>[
                  _RailDestinationItem(
                    key: ValueKey(_destinations[i].$4),
                    label: _destinations[i].$2,
                    icon: _destinations[i].$3,
                    selected: currentPath == _destinations[i].$1,
                    compact: compactHeight,
                    showDot:
                        (_destinations[i].$1 == '/captures' &&
                            captureCount > 0) ||
                        (_destinations[i].$1 == '/agent' && agentHasAttention),
                    dotKey: _destinations[i].$1 == '/captures'
                        ? const ValueKey('foldable-rail-captures-dot')
                        : _destinations[i].$1 == '/agent'
                        ? const ValueKey('foldable-rail-agent-dot')
                        : null,
                    onTap: () => onNavigate(_destinations[i].$1),
                  ),
                  if (i < _destinations.length - 1)
                    SizedBox(height: compactHeight ? 4 : 6),
                ],
                const Spacer(),
                KbGlassCircleButton(
                  key: const ValueKey('foldable-rail-primary-action'),
                  tooltip: primaryActionTooltip,
                  semanticLabel: primaryActionTooltip,
                  icon: LucideIcons.plus,
                  size: 44,
                  iconSize: 20,
                  glow: true,
                  enableBlur: false,
                  onPressed: onPrimaryAction,
                ),
                SizedBox(height: compactHeight ? 6 : 8),
                KbGlassCircleButton(
                  key: const ValueKey('foldable-rail-search'),
                  tooltip: '搜索',
                  semanticLabel: '搜索',
                  icon: LucideIcons.search,
                  size: 40,
                  iconSize: 18,
                  enableBlur: false,
                  showShadow: false,
                  onPressed: onSearch,
                ),
                SizedBox(height: compactHeight ? 6 : 8),
                KbGlassCircleButton(
                  key: const ValueKey('foldable-rail-avatar'),
                  tooltip: '账号与工具',
                  semanticLabel: '账号与工具',
                  size: 40,
                  iconSize: 18,
                  enableBlur: false,
                  showShadow: false,
                  onPressed: onOpenAccountSheet,
                  child: avatarGlyph != null
                      ? Text(
                          avatarGlyph,
                          style: kb.uiTextStyle(
                            fontSize: 14,
                            fontWeight: FontWeight.w600,
                            height: 1.0,
                            color: kb.ink,
                          ),
                        )
                      : Icon(LucideIcons.user, size: 17, color: kb.ink),
                ),
              ],
            );
          },
        ),
      ),
    );
  }
}

class _RailDestinationItem extends StatefulWidget {
  const _RailDestinationItem({
    super.key,
    required this.label,
    required this.icon,
    required this.selected,
    required this.showDot,
    required this.compact,
    required this.onTap,
    this.dotKey,
  });

  final String label;
  final IconData icon;
  final bool selected;
  final bool showDot;
  final bool compact;
  final Key? dotKey;
  final VoidCallback onTap;

  @override
  State<_RailDestinationItem> createState() => _RailDestinationItemState();
}

class _RailDestinationItemState extends State<_RailDestinationItem> {
  bool _hovered = false;
  bool _pressed = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final reduced = KbMotion.isReduced(context);
    final bg = widget.selected
        ? kb.well
        : _hovered || _pressed
        ? kb.hover
        : Colors.transparent;
    final fg = widget.selected ? kb.amber : kb.ink2;

    final tile = AnimatedContainer(
      duration: KbMotion.overlayOf(context),
      curve: KbMotion.curve,
      width: 52,
      height: widget.compact ? 46 : 52,
      decoration: BoxDecoration(
        color: bg,
        borderRadius: kb.borderRadiusTile,
      ),
      child: TweenAnimationBuilder<Color?>(
        tween: ColorTween(end: fg),
        duration: KbMotion.navPillOf(context),
        curve: KbMotion.easeOut,
        builder: (context, animatedColor, _) {
          final resolvedFg = animatedColor ?? fg;
          return Column(
            mainAxisAlignment: MainAxisAlignment.center,
            children: <Widget>[
              Stack(
                clipBehavior: Clip.none,
                children: <Widget>[
                  Icon(widget.icon, size: 19, color: resolvedFg),
                  if (widget.showDot)
                    Positioned(
                      right: -4,
                      top: -2,
                      child: SizedBox.square(
                        key: widget.dotKey,
                        dimension: 6,
                        child: DecoratedBox(
                          decoration: BoxDecoration(
                            color: kb.amber,
                            shape: BoxShape.circle,
                          ),
                        ),
                      ),
                    ),
                ],
              ),
              const SizedBox(height: 3),
              Text(
                widget.label,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: kb.uiTextStyle(
                  fontSize: 10,
                  fontWeight: widget.selected
                      ? FontWeight.w600
                      : FontWeight.w500,
                  height: 1.15,
                  color: resolvedFg,
                ),
              ),
            ],
          );
        },
      ),
    );

    return Tooltip(
      message: widget.label,
      child: Semantics(
        button: true,
        selected: widget.selected,
        label: widget.label,
        child: MouseRegion(
          cursor: SystemMouseCursors.click,
          onEnter: (_) => setState(() => _hovered = true),
          onExit: (_) => setState(() {
            _hovered = false;
            _pressed = false;
          }),
          child: GestureDetector(
            behavior: HitTestBehavior.opaque,
            onTapDown: (_) => setState(() => _pressed = true),
            onTapUp: (_) => setState(() => _pressed = false),
            onTapCancel: () => setState(() => _pressed = false),
            onTap: widget.onTap,
            child: reduced
                ? tile
                : AnimatedScale(
                    scale: _pressed ? 0.96 : 1.0,
                    duration: KbMotion.pressOf(context),
                    curve: KbMotion.curve,
                    child: AnimatedOpacity(
                      opacity: _pressed ? 0.72 : 1.0,
                      duration: KbMotion.pressOf(context),
                      curve: KbMotion.curve,
                      child: tile,
                    ),
                  ),
          ),
        ),
      ),
    );
  }
}

String? _railAvatarInitial(String username) {
  final trimmed = username.trim();
  if (trimmed.isEmpty) return null;
  return String.fromCharCode(trimmed.runes.first).toUpperCase();
}
