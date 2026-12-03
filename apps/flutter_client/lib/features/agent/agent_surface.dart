// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../app/workspace_theme.dart';
import '../../ui/core/ui_core.dart';

/// Keeps Cuelark's typography, control shapes and elevation on workspace surfaces.
class AgentSurface extends StatelessWidget {
  const AgentSurface({super.key, required this.child});
  final Widget child;

  @override
  Widget build(BuildContext context) {
    final brightness = Theme.of(context).brightness;
    final dark = brightness == Brightness.dark;
    final base = context.kb;
    final shadow = BoxShadow(
      color: Colors.black.withValues(alpha: dark ? .50 : .07),
      blurRadius: 2,
      offset: const Offset(0, 1),
    );
    final tokens = base.copyWith(
      fgFaint: base.fgMuted,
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
      fontSerif: base.fontUi,
      fontSerifFallback: base.fontUiFallback,
    );
    return Theme(
      data: workspaceTheme(brightness, palette: tokens),
      child: ShadTheme(
        data: workspaceShadTheme(brightness, palette: tokens),
        child: child,
      ),
    );
  }
}
