// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../app/workspace_theme.dart';
import '../../ui/core/ui_core.dart';

/// Cuelark's default surface palette, scoped to the native Agent route.
class AgentSurface extends StatelessWidget {
  const AgentSurface({super.key, required this.child});
  final Widget child;

  @override
  Widget build(BuildContext context) {
    final brightness = Theme.of(context).brightness;
    final dark = brightness == Brightness.dark;
    final base = context.kb;
    final paper = dark ? const Color(0xff08090a) : const Color(0xfff9f8f9);
    final card = dark ? const Color(0xff0f1011) : Colors.white;
    final ink = dark ? const Color(0xfff7f8f8) : const Color(0xff282a30);
    final muted = dark ? const Color(0xff8a8f98) : const Color(0xff6f6e77);
    final secondary = dark ? const Color(0xff1c1c1f) : const Color(0xfff1f0f2);
    final border = dark ? const Color(0xff23252a) : const Color(0xffe9e8ea);
    final input = dark ? const Color(0xff34343a) : const Color(0xffdcdbdd);
    const primary = Color(0xff5e6ad2);
    const ring = Color(0xff7170ff);
    final signal = dark ? ring : primary;
    final shadow = BoxShadow(
      color: Colors.black.withValues(alpha: dark ? .50 : .07),
      blurRadius: 2,
      offset: const Offset(0, 1),
    );
    final tokens = base.copyWith(
      paper: paper,
      sidebar: paper,
      panel: card,
      shellFrom: paper,
      shellTo: paper,
      surface: card,
      subtle: secondary,
      fg: ink,
      fgMuted: muted,
      fgFaint: muted,
      primary: primary,
      primaryHover: Color.lerp(primary, ink, .15),
      onPrimary: Colors.white,
      accent: signal,
      accentSoft: Color.alphaBlend(signal.withValues(alpha: .09), card),
      accentFg: signal,
      tint: secondary,
      tintFg: ink,
      line: border,
      lineStrong: input,
      control: input,
      hover: secondary,
      ring: ring,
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
