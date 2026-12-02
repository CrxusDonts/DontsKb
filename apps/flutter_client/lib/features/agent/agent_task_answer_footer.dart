// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';
import 'agent_protocol.dart';
import 'agent_timeline_read.dart';

/// Citations below the answer use only the task's verified usedSources.
class AgentTaskAnswerFooter extends StatefulWidget {
  const AgentTaskAnswerFooter({
    super.key,
    this.completedAnswerActions,
    required this.usedSources,
    required this.onShowMaterial,
  });
  final Widget? completedAnswerActions;
  final List<Map<String, dynamic>> usedSources;
  final ValueChanged<Map<String, dynamic>> onShowMaterial;
  @override
  State<AgentTaskAnswerFooter> createState() => _AnswerFooterState();
}

class _AnswerFooterState extends State<AgentTaskAnswerFooter> {
  bool expanded = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final sources = widget.usedSources;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        ?widget.completedAnswerActions,
        if (sources.isNotEmpty) ...[
          Semantics(
            expanded: expanded,
            child: OutlinedButton(
              key: const ValueKey('agent-sources-toggle'),
              style: OutlinedButton.styleFrom(
                backgroundColor: kb.surface,
                foregroundColor: kb.fg,
                minimumSize: const Size(0, 32),
                side: BorderSide(color: kb.line),
                padding: const EdgeInsetsDirectional.fromSTEB(6, 0, 8, 0),
                shape: const StadiumBorder(),
              ),
              onPressed: () {
                if (!expanded) const AgentTimelineRead().dispatch(context);
                setState(() => expanded = !expanded);
              },
              child: Row(
                mainAxisSize: MainAxisSize.min,
                spacing: 6,
                children: [
                  ExcludeSemantics(
                    child: SizedBox(
                      height: 20,
                      width: 20 + (sources.take(3).length - 1) * 13,
                      child: Stack(
                        children: [
                          for (final (i, source) in sources.take(3).indexed)
                            PositionedDirectional(
                              start: i * 13.0,
                              child: _SourceMark(
                                material: agentMap(source['material']),
                              ),
                            ),
                        ],
                      ),
                    ),
                  ),
                  Text(
                    '本回答引用了 ${sources.length} 份来源',
                    style: kb.uiTextStyle(fontSize: 12),
                  ),
                  Icon(
                    expanded ? LucideIcons.chevronUp : LucideIcons.chevronDown,
                    size: 14,
                  ),
                ],
              ),
            ),
          ),
          if (expanded)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 6),
              child: Material(
                color: kb.surface,
                shape: RoundedRectangleBorder(
                  borderRadius: kb.borderRadiusCard,
                  side: BorderSide(color: kb.line),
                ),
                clipBehavior: Clip.antiAlias,
                child: Column(
                  children: [
                    for (final (i, source) in sources.indexed) ...[
                      if (i > 0) Divider(height: 1, color: kb.line),
                      Builder(
                        builder: (context) {
                          final material = agentMap(source['material']);
                          final summary = agentMap(material['card'])['summary'];
                          return ListTile(
                            dense: true,
                            leading: _SourceMark(material: material),
                            title: Text('${material['title'] ?? '参考材料'}'),
                            subtitle: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                if (material['documentId'] != null &&
                                    material['revision'] is int)
                                  Text('冻结版本 v${material['revision']}'),
                                if (summary is String &&
                                    summary.trim().isNotEmpty)
                                  Text(
                                    summary,
                                    maxLines: 2,
                                    overflow: TextOverflow.ellipsis,
                                  ),
                              ],
                            ),
                            trailing: const Icon(
                              LucideIcons.arrowUpRight,
                              size: 14,
                            ),
                            onTap: () => widget.onShowMaterial(source),
                          );
                        },
                      ),
                    ],
                  ],
                ),
              ),
            ),
        ],
      ],
    );
  }
}

class _SourceMark extends StatelessWidget {
  const _SourceMark({required this.material});
  final Map<String, dynamic> material;
  @override
  Widget build(BuildContext context) {
    final kb = context.kb;

    return Container(
      width: 20,
      height: 20,
      alignment: Alignment.center,
      decoration: BoxDecoration(
        color: kb.accentSoft,
        borderRadius: BorderRadius.circular(5),
        border: Border.all(color: kb.surface),
      ),
      child: Icon(
        material['externalSource'] != null
            ? LucideIcons.globe
            : LucideIcons.fileText,
        size: 12,
        color: kb.accentFg,
      ),
    );
  }
}
