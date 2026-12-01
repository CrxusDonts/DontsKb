// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';
import 'agent_protocol.dart';
import 'agent_timeline_read.dart';

/// Quiet answer footer with copy/action pills and collapsible `N 份参考来源`.
class AgentTaskAnswerFooter extends StatefulWidget {
  const AgentTaskAnswerFooter({
    super.key,
    required this.completedAnswerActions,
    required this.materials,
    required this.onShowMaterial,
  });

  final Widget? completedAnswerActions;
  final List<Map<String, dynamic>> materials;
  final ValueChanged<Map<String, dynamic>> onShowMaterial;

  @override
  State<AgentTaskAnswerFooter> createState() => _AgentTaskAnswerFooterState();
}

class _AgentTaskAnswerFooterState extends State<AgentTaskAnswerFooter> {
  bool _sourcesExpanded = false;
  bool _triggerHovered = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final hasActions = widget.completedAnswerActions != null;
    final hasMaterials = widget.materials.isNotEmpty;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      mainAxisSize: MainAxisSize.min,
      children: <Widget>[
        if (hasActions)
          Padding(
            padding: const EdgeInsets.only(top: 10),
            child: Divider(height: 1, color: kb.line),
          ),
        Padding(
          padding: EdgeInsets.only(top: hasActions ? 6 : 8),
          child: Wrap(
            spacing: 6,
            runSpacing: 6,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: <Widget>[
              ?widget.completedAnswerActions,
              if (hasMaterials)
                Semantics(
                  expanded: _sourcesExpanded,
                  button: true,
                  child: MouseRegion(
                    cursor: SystemMouseCursors.click,
                    onEnter: (_) => setState(() => _triggerHovered = true),
                    onExit: (_) => setState(() => _triggerHovered = false),
                    child: InkWell(
                      key: const ValueKey('agent-sources-toggle'),
                      borderRadius: kb.borderRadiusControl,
                      onTap: () {
                        if (!_sourcesExpanded) {
                          const AgentTimelineRead().dispatch(context);
                        }
                        setState(() => _sourcesExpanded = !_sourcesExpanded);
                      },
                      child: AnimatedContainer(
                        duration: KbMotion.fastOf(context),
                        padding: const EdgeInsets.symmetric(
                          horizontal: 8,
                          vertical: 5,
                        ),
                        decoration: BoxDecoration(
                          color: _sourcesExpanded
                              ? kb.subtle
                              : (_triggerHovered
                                    ? kb.hover
                                    : Colors.transparent),
                          borderRadius: kb.borderRadiusControl,
                        ),
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: <Widget>[
                            Icon(
                              LucideIcons.bookOpen,
                              size: 13,
                              color: kb.fgMuted,
                            ),
                            const SizedBox(width: 5),
                            Text(
                              '${widget.materials.length} 份参考来源',
                              style: kb.uiTextStyle(
                                fontSize: 12,
                                fontWeight: FontWeight.w500,
                                color: _sourcesExpanded || _triggerHovered
                                    ? kb.fg
                                    : kb.fgMuted,
                              ),
                            ),
                            const SizedBox(width: 3),
                            AnimatedRotation(
                              turns: _sourcesExpanded ? 0.5 : 0,
                              duration: KbMotion.fastOf(context),
                              curve: KbMotion.curve,
                              child: Icon(
                                LucideIcons.chevronDown,
                                size: 12.5,
                                color: kb.fgFaint,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                ),
            ],
          ),
        ),
        AnimatedSize(
          duration: KbMotion.expandOf(context),
          curve: KbMotion.curve,
          alignment: Alignment.topCenter,
          child: _sourcesExpanded && hasMaterials
              ? Padding(
                  padding: const EdgeInsets.only(top: 6),
                  child: Wrap(
                    spacing: 6,
                    runSpacing: 6,
                    children: <Widget>[
                      for (final material in widget.materials)
                        _SourceChip(
                          title: '${material['title'] ?? '参考材料'}',
                          summary:
                              agentMap(material['card'])['summary'] as String?,
                          onTap: () => widget.onShowMaterial(material),
                        ),
                    ],
                  ),
                )
              : const SizedBox.shrink(),
        ),
      ],
    );
  }
}

class _SourceChip extends StatefulWidget {
  const _SourceChip({required this.title, this.summary, required this.onTap});

  final String title;
  final String? summary;
  final VoidCallback onTap;

  @override
  State<_SourceChip> createState() => _SourceChipState();
}

class _SourceChipState extends State<_SourceChip> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final chip = Container(
      constraints: const BoxConstraints(maxWidth: 260),
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5.5),
      decoration: BoxDecoration(
        color: _hovered ? kb.subtle : kb.surface,
        borderRadius: kb.borderRadiusControl,
        boxShadow: kb.shadowCard,
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          Icon(LucideIcons.bookOpen, size: 12.5, color: kb.fgMuted),
          const SizedBox(width: 6),
          Flexible(
            child: Text(
              widget.title,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: kb.uiTextStyle(
                fontSize: 12,
                fontWeight: FontWeight.w500,
                color: kb.fg,
              ),
            ),
          ),
        ],
      ),
    );

    final wrapped = widget.summary?.trim().isNotEmpty == true
        ? Tooltip(message: widget.summary!.trim(), child: chip)
        : chip;

    return MouseRegion(
      cursor: SystemMouseCursors.click,
      onEnter: (_) => setState(() => _hovered = true),
      onExit: (_) => setState(() => _hovered = false),
      child: Material(
        color: Colors.transparent,
        borderRadius: kb.borderRadiusControl,
        child: InkWell(
          borderRadius: kb.borderRadiusControl,
          onTap: widget.onTap,
          child: wrapped,
        ),
      ),
    );
  }
}
