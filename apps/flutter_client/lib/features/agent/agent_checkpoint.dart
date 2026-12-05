// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../app/responsive_layout.dart';
import '../../data/api_client.dart';
import '../../ui/core/ui_core.dart';
import 'agent_protocol.dart';

/// Formats an ISO-8601 timestamp into local `HH:mm` for checkpoint capsules.
String? formatAgentCheckpointTime(Object? raw) {
  if (raw is! String || raw.isEmpty) return null;
  final parsed = DateTime.tryParse(raw)?.toLocal();
  if (parsed == null) return null;
  final h = parsed.hour.toString().padLeft(2, '0');
  final m = parsed.minute.toString().padLeft(2, '0');
  return '$h:$m';
}

/// Restores a document revision against [baseRevision] via the documents API.
Future<Map<String, dynamic>> restoreDocumentVersionApi(
  ApiClient api,
  String documentId,
  int revision,
  int baseRevision,
) async => agentMap(
  await api.post(
    '/api/v1/documents/${Uri.encodeComponent(documentId)}/versions/$revision/restore',
    data: {'baseRevision': baseRevision},
  ),
);

/// Native replication of Cuelark `Checkpoint` for Bypass auto-applied
/// `document_edit` proposals with "查看变更" and one-click "恢复改前".
class AgentCheckpoint extends StatefulWidget {
  const AgentCheckpoint({
    super.key,
    required this.proposal,
    required this.loadDetail,
    required this.restoreVersion,
    required this.onInspect,
    this.articleTitle,
    this.onRestored,
  });

  final Map<String, dynamic> proposal;
  final Future<Map<String, dynamic>> Function(String id) loadDetail;
  final Future<Map<String, dynamic>> Function(
    String documentId,
    int revision,
    int baseRevision,
  )
  restoreVersion;
  final VoidCallback onInspect;
  final String? articleTitle;
  final VoidCallback? onRestored;

  @override
  State<AgentCheckpoint> createState() => _AgentCheckpointState();
}

class _AgentCheckpointState extends State<AgentCheckpoint> {
  Future<Map<String, dynamic>>? _detail;
  bool _restoring = false;
  bool _restored = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _loadTitleDetail();
  }

  @override
  void didUpdateWidget(covariant AgentCheckpoint oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.proposal['id'] != widget.proposal['id'] ||
        oldWidget.proposal['digest'] != widget.proposal['digest'] ||
        oldWidget.articleTitle != widget.articleTitle) {
      if (oldWidget.proposal['id'] != widget.proposal['id']) {
        _restoring = false;
        _restored = false;
        _error = null;
      }
      _loadTitleDetail();
    }
  }

  void _loadTitleDetail() {
    final id = widget.proposal['id'];
    if (widget.articleTitle == null && id is String && id.isNotEmpty) {
      _detail = widget.loadDetail(id);
    } else {
      _detail = null;
    }
  }

  Future<void> _handleRestore() async {
    if (_restoring || _restored) return;
    final receipt = agentMap(widget.proposal['receipt']);
    final targetId = receipt['targetId'];
    final appliedRevision = receipt['revision'];
    final baseRevision = widget.proposal['baseRevision'];
    if (targetId is! String ||
        targetId.isEmpty ||
        appliedRevision is! int ||
        baseRevision is! int ||
        baseRevision < 1) {
      return;
    }
    setState(() {
      _restoring = true;
      _error = null;
    });
    try {
      await widget.restoreVersion(targetId, baseRevision, appliedRevision);
      if (!mounted) return;
      setState(() {
        _restoring = false;
        _restored = true;
      });
      widget.onRestored?.call();
    } catch (failure) {
      if (!mounted) return;
      setState(() {
        _restoring = false;
        _error = failure is ApiException && failure.statusCode == 409
            ? '文档已有更新修改，无法直接恢复到改前版本。请进入版本历史手动对比恢复。'
            : '恢复改前版本失败，请稍后重试。';
      });
    }
  }

  String? _formattedTime() =>
      formatAgentCheckpointTime(widget.proposal['updatedAt']);

  String _resolveTitle(Map<String, dynamic>? detail) {
    if (widget.articleTitle case final explicit?
        when explicit.trim().isNotEmpty) {
      return explicit.trim();
    }
    if (detail != null) {
      final candidate = agentMap(detail['proposal']);
      if (candidate['id'] == widget.proposal['id']) {
        final after = detail['afterTitle'];
        if (after is String && after.trim().isNotEmpty) return after.trim();
        final before = detail['beforeTitle'];
        if (before is String && before.trim().isNotEmpty) return before.trim();
      }
    }
    final summary = '${widget.proposal['summary'] ?? '文章'}'.trim();
    return summary.isNotEmpty ? summary : '文章';
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final time = _formattedTime();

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
                      key: const ValueKey('agent-checkpoint-pill'),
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
                      child: FutureBuilder<Map<String, dynamic>>(
                        future: _detail,
                        builder: (context, snapshot) {
                          final title = _resolveTitle(snapshot.data);
                          final bookmarkIcon = Icon(
                            LucideIcons.bookmark,
                            size: 13,
                            color: kb.warning,
                          );
                          final titleText = Text(
                            '已自动编辑《$title》',
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: kb.uiTextStyle(
                              fontSize: 12,
                              fontWeight: FontWeight.w500,
                              color: kb.fg,
                            ),
                          );
                          final timeText = time == null
                              ? null
                              : Text(
                                  time,
                                  maxLines: 1,
                                  softWrap: false,
                                  style: kb.monoTextStyle(
                                    fontSize: 11,
                                    color: kb.fgMuted,
                                  ),
                                );
                          final inspectButton = AgentCheckpointPillButton(
                            key: const ValueKey('agent-checkpoint-inspect'),
                            icon: LucideIcons.eye,
                            label: '查看变更',
                            fgColor: kb.fgMuted,
                            onTap: widget.onInspect,
                          );
                          final restoreButton = AgentCheckpointPillButton(
                            key: const ValueKey('agent-checkpoint-restore'),
                            icon: LucideIcons.rotateCcw,
                            label: _restored
                                ? '已恢复改前'
                                : _restoring
                                ? '恢复中…'
                                : '恢复改前',
                            fgColor: _restoring || _restored
                                ? kb.fgFaint
                                : kb.fg,
                            spinning: _restoring,
                            onTap: _restoring || _restored
                                ? null
                                : _handleRestore,
                          );

                          if (singleLine) {
                            return Row(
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
                                restoreButton,
                              ],
                            );
                          }

                          return Wrap(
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
                              restoreButton,
                            ],
                          );
                        },
                      ),
                    ),
                  ),
                  const SizedBox(width: 10),
                  buildHairline(),
                ],
              ),
              if (_error case final message?) ...<Widget>[
                const SizedBox(height: 6),
                Text(
                  message,
                  textAlign: TextAlign.center,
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

/// Shrink-wrapped capsule action button shared by [AgentCheckpoint] and
/// [AgentCheckpointGroup]. Uses `Center(widthFactor: 1, heightFactor: 1)` so
/// buttons never stretch to full pill width inside `Wrap` or bounded rows.
class AgentCheckpointPillButton extends StatefulWidget {
  const AgentCheckpointPillButton({
    super.key,
    required this.label,
    required this.fgColor,
    required this.onTap,
    this.icon,
    this.trailing,
    this.spinning = false,
  });

  final IconData? icon;
  final Widget? trailing;
  final String label;
  final Color fgColor;
  final VoidCallback? onTap;
  final bool spinning;

  @override
  State<AgentCheckpointPillButton> createState() =>
      _AgentCheckpointPillButtonState();
}

class _AgentCheckpointPillButtonState extends State<AgentCheckpointPillButton> {
  bool _hovered = false;
  bool _pressed = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final compact = isCompactViewport(context);
    final enabled = widget.onTap != null;
    final reduced = KbMotion.isReduced(context);
    final fg = enabled && (_hovered || _pressed) ? kb.fg : widget.fgColor;
    return MouseRegion(
      cursor: enabled ? SystemMouseCursors.click : SystemMouseCursors.basic,
      onEnter: (_) => setState(() => _hovered = true),
      onExit: (_) => setState(() {
        _hovered = false;
        _pressed = false;
      }),
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTapDown: enabled ? (_) => setState(() => _pressed = true) : null,
        onTapUp: enabled ? (_) => setState(() => _pressed = false) : null,
        onTapCancel: enabled ? () => setState(() => _pressed = false) : null,
        onTap: widget.onTap,
        child: AnimatedScale(
          scale: _pressed && enabled && !reduced ? 0.97 : 1.0,
          duration: KbMotion.pressOf(context),
          curve: KbMotion.curve,
          child: AnimatedContainer(
            duration: KbMotion.fastOf(context),
            curve: KbMotion.curve,
            constraints: BoxConstraints(
              minHeight: compact ? 44 : 0,
              minWidth: compact ? 44 : 0,
            ),
            padding: EdgeInsets.symmetric(
              horizontal: compact ? 10 : 8,
              vertical: compact ? 8 : 3,
            ),
            decoration: BoxDecoration(
              color: enabled && (_hovered || _pressed)
                  ? kb.well
                  : Colors.transparent,
              borderRadius: BorderRadius.circular(999),
            ),
            child: Center(
              widthFactor: 1,
              heightFactor: 1,
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: <Widget>[
                  if (widget.spinning) ...<Widget>[
                    KbSpinner(color: fg, label: widget.label),
                    const SizedBox(width: 4),
                  ] else if (widget.icon case final iconData?) ...<Widget>[
                    Icon(iconData, size: 12, color: fg),
                    const SizedBox(width: 4),
                  ],
                  Text(
                    widget.label,
                    maxLines: 1,
                    softWrap: false,
                    style: kb.uiTextStyle(
                      fontSize: 11.5,
                      fontWeight: FontWeight.w500,
                      color: fg,
                    ),
                  ),
                  if (widget.trailing case final trailing?) ...<Widget>[
                    const SizedBox(width: 3),
                    trailing,
                  ],
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
