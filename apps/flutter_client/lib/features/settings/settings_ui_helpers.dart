// Shares Flutter Material Theme/Tooltip semantics with workspace pages.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';

export '../../app/workspace_theme.dart' show ensureKbShadTheme;

/// Formats an ISO-8601 timestamp into a readable local Chinese datetime string
/// (`2026年11月24日 14:30`). Falls back gracefully to the raw string if not
/// parseable as ISO-8601.
String formatChineseDateTime(Object? raw) {
  if (raw == null) return '';
  final text = raw.toString().trim();
  if (text.isEmpty) return '';
  final parsed = DateTime.tryParse(text);
  if (parsed == null) return text;
  final local = parsed.toLocal();
  String two(int n) => n.toString().padLeft(2, '0');
  return '${local.year}年${local.month}月${local.day}日 '
      '${two(local.hour)}:${two(local.minute)}';
}

/// Warm Editorial page section title + muted subtitle header.
class SettingsSectionHeader extends StatelessWidget {
  const SettingsSectionHeader({
    super.key,
    required this.title,
    this.description,
    this.trailing,
  });

  final String title;
  final String? description;
  final Widget? trailing;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Padding(
      padding: const EdgeInsets.only(bottom: 20),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                Text(
                  title,
                  style: kb.serifTextStyle(
                    fontSize: 22,
                    fontWeight: FontWeight.w600,
                    height: 1.3,
                    letterSpacing: -0.2,
                    color: kb.fg,
                  ),
                ),
                if (description != null) ...<Widget>[
                  const SizedBox(height: 5),
                  Text(
                    description!,
                    style: kb.uiTextStyle(
                      fontSize: 13,
                      height: 1.5,
                      color: kb.fgMuted,
                    ),
                  ),
                ],
              ],
            ),
          ),
          if (trailing != null) ...<Widget>[
            const SizedBox(width: 12),
            trailing!,
          ],
        ],
      ),
    );
  }
}

/// Editorial inline callout banner replacing Material's heavy `MaterialBanner`.
class SettingsNoticeBanner extends StatelessWidget {
  const SettingsNoticeBanner({
    super.key,
    required this.message,
    this.tone = KbStatusTone.danger,
    this.action,
    this.margin = const EdgeInsets.only(bottom: 14),
  });

  final String message;
  final KbStatusTone tone;
  final Widget? action;
  final EdgeInsetsGeometry margin;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final (Color bg, Color fg, Color border, IconData icon) = switch (tone) {
      KbStatusTone.danger => (
        kb.dangerTint,
        kb.danger,
        kb.danger.withValues(alpha: 0.2),
        LucideIcons.circleAlert,
      ),
      KbStatusTone.warning => (
        kb.warningTint,
        kb.warning,
        kb.warning.withValues(alpha: 0.2),
        LucideIcons.triangleAlert,
      ),
      KbStatusTone.success => (
        kb.successTint,
        kb.success,
        kb.success.withValues(alpha: 0.2),
        LucideIcons.circleCheck,
      ),
      KbStatusTone.primary => (
        kb.accentSoft,
        kb.accentFg,
        kb.accent.withValues(alpha: 0.2),
        LucideIcons.info,
      ),
      KbStatusTone.neutral => (
        kb.subtle,
        kb.fgMuted,
        kb.line.withValues(alpha: 0.7),
        LucideIcons.info,
      ),
    };

    return Container(
      margin: margin,
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: kb.borderRadiusCard,
        border: Border.all(color: border),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.center,
        children: <Widget>[
          Icon(icon, size: 15, color: fg),
          const SizedBox(width: 9),
          Expanded(
            child: Text(
              message,
              style: kb.uiTextStyle(fontSize: 12.5, height: 1.45, color: fg),
            ),
          ),
          if (action != null) ...<Widget>[const SizedBox(width: 10), action!],
        ],
      ),
    );
  }
}

/// Editorial form field label placed above inputs inside settings/blog forms.
class SettingsFieldLabel extends StatelessWidget {
  const SettingsFieldLabel(this.label, {super.key, this.helper});

  final String label;
  final String? helper;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Padding(
      padding: const EdgeInsets.only(bottom: 5),
      child: Row(
        children: <Widget>[
          Text(
            label,
            style: kb.uiTextStyle(
              fontSize: 12.5,
              fontWeight: FontWeight.w500,
              color: kb.fg,
            ),
          ),
          if (helper != null) ...<Widget>[
            const SizedBox(width: 8),
            Expanded(
              child: Text(
                helper!,
                style: kb.uiTextStyle(fontSize: 11.5, color: kb.fgFaint),
                overflow: TextOverflow.ellipsis,
              ),
            ),
          ],
        ],
      ),
    );
  }
}
