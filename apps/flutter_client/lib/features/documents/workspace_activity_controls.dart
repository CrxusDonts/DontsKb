// ignore: deprecated_member_use
import 'package:flutter/material.dart';

import '../../ui/core/ui_core.dart';

class WorkspaceActivityArrow extends StatelessWidget {
  const WorkspaceActivityArrow({
    super.key,
    required this.label,
    required this.icon,
    required this.onPressed,
  });

  final String label;
  final IconData icon;
  final VoidCallback? onPressed;

  @override
  Widget build(BuildContext context) => IconButton(
    tooltip: label,
    icon: Icon(icon),
    iconSize: 15,
    visualDensity: VisualDensity.compact,
    constraints: const BoxConstraints.tightFor(width: 36, height: 36),
    onPressed: onPressed,
  );
}

class WorkspaceActivityLoading extends StatelessWidget {
  const WorkspaceActivityLoading(this.label, {super.key});

  final String label;

  @override
  Widget build(BuildContext context) => Semantics(
    liveRegion: true,
    child: Padding(
      padding: const EdgeInsets.symmetric(vertical: 9),
      child: KbLoadingStatus(
        '$label…',
        style: context.kb.uiTextStyle(fontSize: 12, color: context.kb.fgMuted),
      ),
    ),
  );
}

class WorkspaceActivityRetry extends StatelessWidget {
  const WorkspaceActivityRetry({
    super.key,
    required this.label,
    required this.onRetry,
  });

  final String label;
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) => Wrap(
    crossAxisAlignment: WrapCrossAlignment.center,
    spacing: 6,
    children: [
      Text(label, style: context.kb.uiTextStyle(fontSize: 12)),
      TextButton(onPressed: onRetry, child: const Text('重试')),
    ],
  );
}
