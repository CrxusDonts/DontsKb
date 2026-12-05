// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';
import 'agent_citations.dart';
import 'agent_protocol.dart';
import 'agent_timeline_read.dart';

/// Citations below the answer use only the task's verified usedSources.
class AgentTaskAnswerFooter extends StatefulWidget {
  const AgentTaskAnswerFooter({
    super.key,
    this.completedAnswerActions,
    required this.usedSources,
    this.answerText = '',
    required this.onShowMaterial,
  });
  final Widget? completedAnswerActions;
  final List<Map<String, dynamic>> usedSources;
  final String answerText;
  final ValueChanged<Map<String, dynamic>> onShowMaterial;
  @override
  State<AgentTaskAnswerFooter> createState() => _AnswerFooterState();
}

class _AnswerFooterState extends State<AgentTaskAnswerFooter> {
  bool expanded = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final sources = orderAgentUsedSources(
      widget.answerText,
      widget.usedSources,
    );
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
                backgroundColor: kb.glassSolid,
                foregroundColor: kb.ink,
                minimumSize: const Size(0, 32),
                side: BorderSide(color: kb.rimFlat, width: 0.5),
                padding: const EdgeInsetsDirectional.fromSTEB(6, 0, 10, 0),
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
                  AnimatedRotation(
                    turns: expanded ? 0.5 : 0,
                    duration: KbMotion.viewOf(context),
                    curve: KbMotion.easeOut,
                    child: const Icon(LucideIcons.chevronDown, size: 14),
                  ),
                ],
              ),
            ),
          ),
          KbAnimatedDisclosure(
            expanded: expanded,
            child: expanded
                ? Padding(
                    padding: const EdgeInsets.symmetric(vertical: 6),
                    child: DecoratedBox(
                      decoration: BoxDecoration(
                        borderRadius: kb.borderRadiusTile,
                        boxShadow: kb.shadowGlass,
                      ),
                      child: Material(
                        color: kb.glassSolid,
                        shape: RoundedRectangleBorder(
                          borderRadius: kb.borderRadiusTile,
                          side: BorderSide(color: kb.rimFlat, width: 0.5),
                        ),
                        clipBehavior: Clip.antiAlias,
                        child: Column(
                          children: [
                            for (final (i, source) in sources.indexed) ...[
                              if (i > 0)
                                Divider(
                                  height: 0.5,
                                  thickness: 0.5,
                                  indent: 48,
                                  color: kb.hairline,
                                ),
                              Builder(
                                builder: (context) {
                                  final material = agentMap(source['material']);
                                  final meta = describeAgentCitationSource(
                                    source,
                                  );
                                  return ListTile(
                                    dense: true,
                                    leading: Row(
                                      mainAxisSize: MainAxisSize.min,
                                      children: <Widget>[
                                        SizedBox(
                                          width: 18,
                                          child: Text(
                                            '${i + 1}',
                                            textAlign: TextAlign.center,
                                            style: kb.monoTextStyle(
                                              fontSize: 11,
                                              fontWeight: FontWeight.w600,
                                              color: kb.fgMuted,
                                            ),
                                          ),
                                        ),
                                        const SizedBox(width: 4),
                                        _SourceMark(material: material),
                                      ],
                                    ),
                                    title: Text(
                                      meta.title,
                                      maxLines: 2,
                                      overflow: TextOverflow.ellipsis,
                                      style: kb.uiTextStyle(
                                        fontSize: 13.5,
                                        fontWeight: FontWeight.w500,
                                        color: kb.fg,
                                      ),
                                    ),
                                    subtitle:
                                        (meta.detail != null &&
                                                meta.detail!.isNotEmpty) ||
                                            (meta.excerpt != null &&
                                                meta.excerpt!.isNotEmpty)
                                        ? Column(
                                            crossAxisAlignment:
                                                CrossAxisAlignment.start,
                                            children: [
                                              if (meta.detail case final detail?
                                                  when detail.isNotEmpty)
                                                Text(
                                                  detail,
                                                  maxLines: 1,
                                                  overflow:
                                                      TextOverflow.ellipsis,
                                                  style: kb.monoTextStyle(
                                                    fontSize: 11,
                                                    color: kb.fgMuted,
                                                  ),
                                                ),
                                              if (meta.excerpt
                                                  case final excerpt?
                                                  when excerpt.isNotEmpty)
                                                Text(
                                                  excerpt,
                                                  maxLines: 2,
                                                  overflow:
                                                      TextOverflow.ellipsis,
                                                  style: kb.uiTextStyle(
                                                    fontSize: 12,
                                                    color: kb.fgMuted,
                                                  ),
                                                ),
                                            ],
                                          )
                                        : null,
                                    trailing: Icon(
                                      LucideIcons.arrowUpRight,
                                      size: 14,
                                      color: kb.fgMuted,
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
                  )
                : null,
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
    final cardKind = agentMap(material['card'])['kind'];
    final icon =
        cardKind == 'web_page' ||
            cardKind == 'web_search' ||
            material['externalSource'] != null
        ? LucideIcons.globe
        : cardKind == 'capture' || material['captureId'] != null
        ? LucideIcons.inbox
        : LucideIcons.fileText;

    return Container(
      width: 20,
      height: 20,
      alignment: Alignment.center,
      decoration: BoxDecoration(
        color: kb.well,
        shape: BoxShape.circle,
        border: Border.all(color: kb.glassSolid, width: 1),
      ),
      child: Icon(icon, size: 11, color: kb.ink2),
    );
  }
}
