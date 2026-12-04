// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../app/workspace_theme.dart';
import '../../ui/core/ui_core.dart';

/// Keeps Cuelark's typography, control shapes and elevation on workspace surfaces.
class AgentSurface extends StatelessWidget {
  const AgentSurface({super.key, required this.child});
  final Widget child;

  static final Map<
    (Brightness, KbTokens),
    ({ThemeData theme, ShadThemeData shadTheme})
  >
  _cache = {};

  static ({ThemeData theme, ShadThemeData shadTheme}) _resolveThemes(
    Brightness brightness,
    KbTokens base,
  ) {
    final key = (brightness, base);
    final cached = _cache[key];
    if (cached != null) return cached;
    if (_cache.length >= 8) _cache.clear();
    final dark = brightness == Brightness.dark;
    final shadow = BoxShadow(
      color: Colors.black.withValues(alpha: dark ? .50 : .07),
      blurRadius: 2,
      offset: const Offset(0, 1),
    );
    final tokens = base.copyWith(
      ring: base.accent,
      radiusControl: 8,
      radiusComposer: 16,
      radiusCard: 12,
      radiusDialog: 16,
      radiusGroup: 12,
      shadowCard: [shadow],
      shadowSurface: [shadow],
      shadowComposer: [
        shadow,
        BoxShadow(
          color: shadow.color,
          blurRadius: 24,
          spreadRadius: -12,
          offset: const Offset(0, 8),
        ),
      ],
    );
    final resolved = (
      theme: workspaceTheme(brightness, palette: tokens),
      shadTheme: workspaceShadTheme(brightness, palette: tokens),
    );
    _cache[key] = resolved;
    return resolved;
  }

  @override
  Widget build(BuildContext context) {
    final brightness = Theme.of(context).brightness;
    final resolved = _resolveThemes(brightness, context.kb);
    return Theme(
      data: resolved.theme,
      child: ShadTheme(data: resolved.shadTheme, child: child),
    );
  }
}
