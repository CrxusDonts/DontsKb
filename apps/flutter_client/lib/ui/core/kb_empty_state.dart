import 'package:flutter/widgets.dart';

import 'kb_tokens.dart';

/// Quiet editorial empty state template with optional icon well, title,
/// description, and primary/secondary actions.
class KbEmptyState extends StatelessWidget {
  const KbEmptyState({
    super.key,
    this.icon,
    this.iconWidget,
    required this.title,
    this.description,
    this.action,
    this.secondaryAction,
    this.maxWidth = 360,
    this.padding = const EdgeInsets.symmetric(horizontal: 24, vertical: 32),
  });

  final IconData? icon;
  final Widget? iconWidget;
  final String title;
  final String? description;
  final Widget? action;
  final Widget? secondaryAction;
  final double maxWidth;
  final EdgeInsetsGeometry padding;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;

    return Center(
      child: ConstrainedBox(
        constraints: BoxConstraints(maxWidth: maxWidth),
        child: Padding(
          padding: padding,
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              if (iconWidget != null || icon != null) ...<Widget>[
                Container(
                  width: 40,
                  height: 40,
                  decoration: BoxDecoration(
                    color: kb.subtle,
                    borderRadius: kb.borderRadiusSurface,
                    border: Border.all(color: kb.line),
                  ),
                  alignment: Alignment.center,
                  child: iconWidget ?? Icon(icon, size: 18, color: kb.fgMuted),
                ),
                const SizedBox(height: 12),
              ],
              Text(
                title,
                textAlign: TextAlign.center,
                style: kb.uiTextStyle(
                  fontSize: 14,
                  fontWeight: FontWeight.w600,
                  height: 1.4,
                  color: kb.fg,
                ),
              ),
              if (description != null) ...<Widget>[
                const SizedBox(height: 6),
                Text(
                  description!,
                  textAlign: TextAlign.center,
                  style: kb.uiTextStyle(
                    fontSize: 12.5,
                    height: 1.55,
                    color: kb.fgMuted,
                  ),
                ),
              ],
              if (action != null || secondaryAction != null) ...<Widget>[
                const SizedBox(height: 16),
                Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  alignment: WrapAlignment.center,
                  children: <Widget>[?action, ?secondaryAction],
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}
