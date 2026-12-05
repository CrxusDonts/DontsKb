// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../data/api_client.dart';
import '../../ui/core/ui_core.dart';
import 'agent_checkpoint.dart';
import 'agent_protocol.dart';
import 'agent_task_deliveries.dart';

/// Exact predicate identifying a Bypass auto-applied `document_edit` checkpoint
/// eligible for single-line capsule or consecutive group folding.
bool isAutoAppliedCheckpointProposal(Map<String, dynamic> proposal) =>
    proposal['kind'] == 'document_edit' &&
    proposal['status'] == 'applied' &&
    proposal['autoApproved'] == true &&
    proposal['baseRevision'] is int &&
    (proposal['baseRevision'] as int) >= 1 &&
    appliedArticleRef(proposal) != null;

sealed class AgentTaskProposalSegment {
  const AgentTaskProposalSegment();
}

final class AgentSingleProposalSegment extends AgentTaskProposalSegment {
  const AgentSingleProposalSegment(this.proposal);

  final Map<String, dynamic> proposal;
}

final class AgentCheckpointGroupSegment extends AgentTaskProposalSegment {
  const AgentCheckpointGroupSegment(this.proposals);

  final List<Map<String, dynamic>> proposals;
}

/// Groups contiguous runs of `>= 2` auto-applied `document_edit` proposals into
/// an [AgentCheckpointGroupSegment], while keeping single checkpoints and all
/// non-qualifying proposals as [AgentSingleProposalSegment].
List<AgentTaskProposalSegment> groupAgentTaskProposals(
  List<Map<String, dynamic>> proposals,
) {
  final segments = <AgentTaskProposalSegment>[];
  var i = 0;
  while (i < proposals.length) {
    final current = proposals[i];
    if (!isAutoAppliedCheckpointProposal(current)) {
      segments.add(AgentSingleProposalSegment(current));
      i++;
      continue;
    }
    var end = i + 1;
    while (end < proposals.length &&
        isAutoAppliedCheckpointProposal(proposals[end])) {
      end++;
    }
    if (end - i >= 2) {
      segments.add(
        AgentCheckpointGroupSegment(
          List<Map<String, dynamic>>.unmodifiable(proposals.sublist(i, end)),
        ),
      );
    } else {
      segments.add(AgentSingleProposalSegment(current));
    }
    i = end;
  }
  return segments;
}

/// Collapses 2+ consecutive Bypass auto-applied `document_edit` checkpoints
/// into one calm single-line glass capsule with an expandable `24px` Native
/// detail list supporting independent per-row inspect and CAS restore.
class AgentCheckpointGroup extends StatefulWidget {
  const AgentCheckpointGroup({
    super.key,
    required this.proposals,
    required this.resolveTitle,
    required this.restoreVersion,
    required this.onInspect,
    this.focusedProposalId,
    this.onRestored,
  });

  final List<Map<String, dynamic>> proposals;
  final String? Function(Map<String, dynamic> proposal) resolveTitle;
  final Future<Map<String, dynamic>> Function(
    String documentId,
    int revision,
    int baseRevision,
  )
  restoreVersion;
  final ValueChanged<Map<String, dynamic>> onInspect;
  final String? focusedProposalId;
  final VoidCallback? onRestored;

  @override
  State<AgentCheckpointGroup> createState() => _AgentCheckpointGroupState();
}

class _AgentCheckpointGroupState extends State<AgentCheckpointGroup> {
  late bool _expanded = _matchesFocus(widget.focusedProposalId);
  final Set<String> _restoringIds = <String>{};
  final Set<String> _restoredIds = <String>{};
  final Map<String, String> _errors = <String, String>{};

  bool _matchesFocus(String? proposalId) =>
      proposalId != null &&
      widget.proposals.any((item) => item['id'] == proposalId);

  @override
  void didUpdateWidget(covariant AgentCheckpointGroup oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.focusedProposalId != oldWidget.focusedProposalId &&
        _matchesFocus(widget.focusedProposalId) &&
        !_expanded) {
      _expanded = true;
    }
  }

  String _targetDocId(Map<String, dynamic> proposal) {
    final receipt = agentMap(proposal['receipt']);
    final fromReceipt = receipt['targetId'];
    if (fromReceipt is String && fromReceipt.isNotEmpty) return fromReceipt;
    final fromProposal = proposal['targetId'];
    if (fromProposal is String && fromProposal.isNotEmpty) return fromProposal;
    return '${proposal['id'] ?? ''}';
  }

  String _displayTitle(Map<String, dynamic> proposal) {
    final resolved = widget.resolveTitle(proposal)?.trim();
    if (resolved != null && resolved.isNotEmpty) return resolved;
    final summary = '${proposal['summary'] ?? ''}'.trim();
    return summary.isNotEmpty ? summary : '文章';
  }

  String? _timeRangeLabel() {
    String? first;
    String? last;
    for (final proposal in widget.proposals) {
      final stamp = formatAgentCheckpointTime(proposal['updatedAt']);
      if (stamp == null) continue;
      first ??= stamp;
      last = stamp;
    }
    if (first == null) return null;
    if (last == null || last == first) return first;
    return '$first–$last';
  }

  Future<void> _handleRestore(Map<String, dynamic> proposal) async {
    final id = '${proposal['id'] ?? ''}';
    if (id.isEmpty || _restoringIds.contains(id) || _restoredIds.contains(id)) {
      return;
    }
    final receipt = agentMap(proposal['receipt']);
    final targetId = receipt['targetId'];
    final appliedRevision = receipt['revision'];
    final baseRevision = proposal['baseRevision'];
    if (targetId is! String ||
        targetId.isEmpty ||
        appliedRevision is! int ||
        baseRevision is! int ||
        baseRevision < 1) {
      return;
    }
    setState(() {
      _restoringIds.add(id);
      _errors.remove(id);
    });
    try {
      await widget.restoreVersion(targetId, baseRevision, appliedRevision);
      if (!mounted) return;
      setState(() {
        _restoringIds.remove(id);
        _restoredIds.add(id);
      });
      widget.onRestored?.call();
    } catch (failure) {
      if (!mounted) return;
      setState(() {
        _restoringIds.remove(id);
        _expanded = true;
        _errors[id] = failure is ApiException && failure.statusCode == 409
            ? '文档已有更新修改，无法直接恢复到改前版本。请进入版本历史手动对比恢复。'
            : '恢复改前版本失败，请稍后重试。';
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    if (widget.proposals.isEmpty) return const SizedBox.shrink();
    final kb = context.kb;

    final docIds = <String>{for (final p in widget.proposals) _targetDocId(p)};
    final latestIndexByDoc = <String, int>{};
    for (var i = 0; i < widget.proposals.length; i++) {
      latestIndexByDoc[_targetDocId(widget.proposals[i])] = i;
    }

    final summaryLabel = docIds.length == 1
        ? '已自动编辑《${_displayTitle(widget.proposals.last)}》· ${widget.proposals.length} 处修订'
        : '已自动编辑 ${docIds.length} 篇文章 · 共 ${widget.proposals.length} 处修订';
    final timeRange = _timeRangeLabel();

    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 8),
      child: LayoutBuilder(
        builder: (context, constraints) {
          final singleLine =
              !constraints.maxWidth.isFinite || constraints.maxWidth >= 420;
          final maxPillWidth = constraints.maxWidth.isFinite
              ? (constraints.maxWidth >= 280
                    ? (constraints.maxWidth - 40).clamp(240.0, 680.0)
                    : (constraints.maxWidth - 20).clamp(0.0, 240.0))
              : 680.0;

          Widget buildHairline() => Expanded(
            child: SizedBox(height: 0.5, child: ColoredBox(color: kb.hairline)),
          );

          final bookmarkIcon = Icon(
            LucideIcons.bookmark,
            size: 13,
            color: kb.warning,
          );
          final titleText = Text(
            summaryLabel,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: kb.uiTextStyle(
              fontSize: 12,
              fontWeight: FontWeight.w500,
              color: kb.fg,
            ),
          );
          final timeText = timeRange == null
              ? null
              : Text(
                  timeRange,
                  maxLines: 1,
                  softWrap: false,
                  style: kb.tabularTextStyle(fontSize: 11, color: kb.fgMuted),
                );
          final inspectButton = AgentCheckpointPillButton(
            key: const ValueKey('agent-checkpoint-group-inspect'),
            icon: LucideIcons.eye,
            label: '查看变更',
            fgColor: kb.fgMuted,
            onTap: () => widget.onInspect(widget.proposals.last),
          );
          final toggleButton = Semantics(
            button: true,
            expanded: _expanded,
            child: AgentCheckpointPillButton(
              key: const ValueKey('agent-checkpoint-group-toggle'),
              label: _expanded ? '收起' : '展开明细',
              fgColor: kb.fg,
              trailing: AnimatedRotation(
                turns: _expanded ? 0.5 : 0.0,
                duration: KbMotion.fastOf(context),
                curve: KbMotion.curve,
                child: Icon(
                  LucideIcons.chevronDown,
                  size: 12,
                  color: kb.fgMuted,
                ),
              ),
              onTap: () => setState(() => _expanded = !_expanded),
            ),
          );

          return Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              Row(
                children: <Widget>[
                  buildHairline(),
                  const SizedBox(width: 10),
                  ConstrainedBox(
                    constraints: BoxConstraints(maxWidth: maxPillWidth),
                    child: Container(
                      key: const ValueKey('agent-checkpoint-group-pill'),
                      padding: singleLine
                          ? const EdgeInsets.fromLTRB(12, 4, 8, 4)
                          : const EdgeInsets.fromLTRB(12, 6, 8, 6),
                      decoration: BoxDecoration(
                        color: kb.glassSolid,
                        borderRadius: singleLine
                            ? BorderRadius.circular(999)
                            : kb.borderRadiusTile,
                        border: Border.all(color: kb.rimFlat, width: 0.5),
                        boxShadow: kb.shadowGlass,
                      ),
                      child: singleLine
                          ? Row(
                              mainAxisSize: MainAxisSize.min,
                              children: <Widget>[
                                bookmarkIcon,
                                const SizedBox(width: 6),
                                Flexible(child: titleText),
                                if (timeText != null) ...<Widget>[
                                  const SizedBox(width: 6),
                                  timeText,
                                ],
                                const SizedBox(width: 6),
                                inspectButton,
                                const SizedBox(width: 2),
                                toggleButton,
                              ],
                            )
                          : Wrap(
                              spacing: 6,
                              runSpacing: 4,
                              crossAxisAlignment: WrapCrossAlignment.center,
                              children: <Widget>[
                                Row(
                                  mainAxisSize: MainAxisSize.min,
                                  children: <Widget>[
                                    bookmarkIcon,
                                    const SizedBox(width: 6),
                                    Flexible(child: titleText),
                                  ],
                                ),
                                ?timeText,
                                inspectButton,
                                toggleButton,
                              ],
                            ),
                    ),
                  ),
                  const SizedBox(width: 10),
                  buildHairline(),
                ],
              ),
              KbAnimatedDisclosure(
                expanded: _expanded,
                child: _expanded
                    ? Container(
                        key: const ValueKey('agent-checkpoint-group-panel'),
                        margin: const EdgeInsets.only(top: 8),
                        decoration: BoxDecoration(
                          color: kb.glassSolid,
                          borderRadius: kb.borderRadiusTile,
                          border: Border.all(color: kb.rimFlat, width: 0.5),
                          boxShadow: kb.shadowGlass,
                        ),
                        clipBehavior: Clip.antiAlias,
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: <Widget>[
                            for (
                              var i = 0;
                              i < widget.proposals.length;
                              i++
                            ) ...<Widget>[
                              if (i > 0)
                                Divider(
                                  height: 0.5,
                                  thickness: 0.5,
                                  color: kb.hairline,
                                ),
                              _buildRow(
                                context,
                                proposal: widget.proposals[i],
                                isOlderSameDocRevision:
                                    latestIndexByDoc[_targetDocId(
                                      widget.proposals[i],
                                    )] !=
                                    i,
                              ),
                            ],
                          ],
                        ),
                      )
                    : null,
              ),
            ],
          );
        },
      ),
    );
  }

  Widget _buildRow(
    BuildContext context, {
    required Map<String, dynamic> proposal,
    required bool isOlderSameDocRevision,
  }) {
    final kb = context.kb;
    final id = '${proposal['id'] ?? ''}';
    final title = _displayTitle(proposal);
    final summary = '${proposal['summary'] ?? ''}'.trim();
    final time = formatAgentCheckpointTime(proposal['updatedAt']);
    final restoring = _restoringIds.contains(id);
    final restored = _restoredIds.contains(id);
    final error = _errors[id];
    final tooltipText = summary.isNotEmpty && summary != title
        ? '$title\n$summary'
        : title;

    final inspectButton = AgentCheckpointPillButton(
      key: ValueKey('agent-checkpoint-group-row-inspect-$id'),
      icon: LucideIcons.eye,
      label: '查看变更',
      fgColor: kb.fgMuted,
      onTap: () => widget.onInspect(proposal),
    );
    final restoreButton = AgentCheckpointPillButton(
      key: ValueKey('agent-checkpoint-group-row-restore-$id'),
      icon: LucideIcons.rotateCcw,
      label: restored
          ? '已恢复改前'
          : restoring
          ? '恢复中…'
          : '恢复改前',
      fgColor: restoring || restored ? kb.fgFaint : kb.fg,
      spinning: restoring,
      onTap: restoring || restored ? null : () => _handleRestore(proposal),
    );

    return Padding(
      key: ValueKey('agent-checkpoint-group-row-$id'),
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
      child: LayoutBuilder(
        builder: (context, constraints) {
          final narrow =
              constraints.maxWidth.isFinite && constraints.maxWidth < 400;
          final titleWidget = Tooltip(
            message: tooltipText,
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: <Widget>[
                Flexible(
                  child: Text(
                    '《$title》',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: kb.uiTextStyle(
                      fontSize: 12.5,
                      fontWeight: FontWeight.w500,
                      color: kb.fg,
                    ),
                  ),
                ),
                if (isOlderSameDocRevision) ...<Widget>[
                  const SizedBox(width: 6),
                  Text(
                    '较早修订',
                    maxLines: 1,
                    softWrap: false,
                    style: kb.uiTextStyle(fontSize: 11, color: kb.ink3),
                  ),
                ],
              ],
            ),
          );
          final timeWidget = time == null
              ? null
              : Text(
                  time,
                  maxLines: 1,
                  softWrap: false,
                  style: kb.tabularTextStyle(fontSize: 11, color: kb.fgMuted),
                );

          return Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              if (!narrow)
                Row(
                  children: <Widget>[
                    Expanded(child: titleWidget),
                    if (timeWidget != null) ...<Widget>[
                      const SizedBox(width: 8),
                      timeWidget,
                    ],
                    const SizedBox(width: 8),
                    inspectButton,
                    const SizedBox(width: 2),
                    restoreButton,
                  ],
                )
              else
                Wrap(
                  spacing: 6,
                  runSpacing: 4,
                  crossAxisAlignment: WrapCrossAlignment.center,
                  children: <Widget>[
                    titleWidget,
                    ?timeWidget,
                    inspectButton,
                    restoreButton,
                  ],
                ),
              if (error != null) ...<Widget>[
                const SizedBox(height: 5),
                Text(
                  error,
                  style: kb.uiTextStyle(fontSize: 11.5, color: kb.danger),
                ),
              ],
            ],
          );
        },
      ),
    );
  }
}
