import 'package:flutter/widgets.dart';

import 'kb_tokens.dart';

/// Quiet Native empty state with a bare glyph, system-UI title, description,
/// and optional capsule actions.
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
                iconWidget ?? Icon(icon, size: 28, color: kb.ink2),
                const SizedBox(height: 14),
              ],
              Text(
                title,
                textAlign: TextAlign.center,
                style: kb.uiTextStyle(
                  fontSize: 17,
                  fontWeight: FontWeight.w600,
                  height: 1.35,
                  color: kb.ink,
                ),
              ),
              if (description != null) ...<Widget>[
                const SizedBox(height: 6),
                Text(
                  description!,
                  textAlign: TextAlign.center,
                  style: kb.uiTextStyle(
                    fontSize: 14,
                    height: 1.5,
                    color: kb.ink2,
                  ),
                ),
              ],
              if (action != null || secondaryAction != null) ...<Widget>[
                const SizedBox(height: 18),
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
