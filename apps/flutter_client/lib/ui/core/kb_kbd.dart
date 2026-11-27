import 'package:flutter/widgets.dart';

import 'kb_tokens.dart';

/// Monospace keyboard shortcut badge (`@dontskb/ui/kit/kbd`).
class KbKbd extends StatelessWidget {
  const KbKbd(this.label, {super.key, this.fontSize = 11}) : keys = null;

  /// Renders a sequence of individual key caps with tight spacing.
  const KbKbd.combo(this.keys, {super.key, this.fontSize = 11}) : label = null;

  final String? label;
  final List<String>? keys;
  final double fontSize;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final items = keys ?? <String>[label!];
    if (items.length == 1) {
      return _buildCap(kb, items.first);
    }
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: <Widget>[
        for (var i = 0; i < items.length; i++) ...<Widget>[
          if (i > 0) const SizedBox(width: 3),
          _buildCap(kb, items[i]),
        ],
      ],
    );
  }

  Widget _buildCap(KbTokens kb, String text) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 2),
      decoration: BoxDecoration(
        color: kb.subtle,
        borderRadius: kb.borderRadiusMenuItem,
        border: Border.all(color: kb.line.withValues(alpha: 0.7)),
      ),
      child: Text(
        text,
        style: kb.monoTextStyle(
          fontSize: fontSize,
          fontWeight: FontWeight.w500,
          height: 1.2,
          color: kb.fgMuted,
        ),
      ),
    );
  }
}
