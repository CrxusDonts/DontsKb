// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../app/responsive_layout.dart';
import '../../data/api_client.dart';
import '../../ui/core/ui_core.dart';
import 'agent_protocol.dart';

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

  String? _formattedTime() {
    final raw = widget.proposal['updatedAt'];
    if (raw is! String || raw.isEmpty) return null;
    final parsed = DateTime.tryParse(raw)?.toLocal();
    if (parsed == null) return null;
    final h = parsed.hour.toString().padLeft(2, '0');
    final m = parsed.minute.toString().padLeft(2, '0');
    return '$h:$m';
  }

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
          final maxPillWidth = constraints.maxWidth.isFinite
              ? (constraints.maxWidth - 44).clamp(180.0, 520.0)
              : 520.0;
          return Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              Row(
                children: <Widget>[
                  Expanded(child: _DashedLine(color: kb.line)),
                  const SizedBox(width: 10),
                  ConstrainedBox(
                    constraints: BoxConstraints(maxWidth: maxPillWidth),
                    child: Container(
                      padding: const EdgeInsets.fromLTRB(12, 6, 8, 6),
                      decoration: BoxDecoration(
                        color: kb.glassSolid,
                        borderRadius: kb.borderRadiusTile,
                        border: Border.all(color: kb.rimFlat, width: 0.5),
                        boxShadow: kb.shadowGlass,
                      ),
                      child: FutureBuilder<Map<String, dynamic>>(
                        future: _detail,
                        builder: (context, snapshot) {
                          final title = _resolveTitle(snapshot.data);
                          return Wrap(
                            spacing: 6,
                            runSpacing: 4,
                            crossAxisAlignment: WrapCrossAlignment.center,
                            children: <Widget>[
                              Icon(
                                LucideIcons.bookmark,
                                size: 13,
                                color: kb.warning,
                              ),
                              ConstrainedBox(
                                constraints: const BoxConstraints(
                                  maxWidth: 220,
                                ),
                                child: Text(
                                  '已自动编辑《$title》',
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: kb.uiTextStyle(
                                    fontSize: 12,
                                    fontWeight: FontWeight.w500,
                                    color: kb.fg,
                                  ),
                                ),
                              ),
                              if (time != null)
                                Text(
                                  time,
                                  style: kb.monoTextStyle(
                                    fontSize: 11,
                                    color: kb.fgMuted,
                                  ),
                                ),
                              _CheckpointPillButton(
                                key: const ValueKey('agent-checkpoint-inspect'),
                                icon: LucideIcons.eye,
                                label: '查看变更',
                                fgColor: kb.fgMuted,
                                onTap: widget.onInspect,
                              ),
                              _CheckpointPillButton(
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
                              ),
                            ],
                          );
                        },
                      ),
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(child: _DashedLine(color: kb.line)),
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

class _CheckpointPillButton extends StatefulWidget {
  const _CheckpointPillButton({
    super.key,
    required this.icon,
    required this.label,
    required this.fgColor,
    required this.onTap,
    this.spinning = false,
  });

  final IconData icon;
  final String label;
  final Color fgColor;
  final VoidCallback? onTap;
  final bool spinning;

  @override
  State<_CheckpointPillButton> createState() => _CheckpointPillButtonState();
}

class _CheckpointPillButtonState extends State<_CheckpointPillButton> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final compact = isCompactViewport(context);
    final enabled = widget.onTap != null;
    return MouseRegion(
      cursor: enabled ? SystemMouseCursors.click : SystemMouseCursors.basic,
      onEnter: (_) => setState(() => _hovered = true),
      onExit: (_) => setState(() => _hovered = false),
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTap: widget.onTap,
        child: Container(
          constraints: BoxConstraints(
            minHeight: compact ? 44 : 0,
            minWidth: compact ? 44 : 0,
          ),
          padding: EdgeInsets.symmetric(
            horizontal: compact ? 10 : 8,
            vertical: compact ? 8 : 3,
          ),
          alignment: Alignment.center,
          decoration: BoxDecoration(
            color: enabled && _hovered ? kb.subtle : Colors.transparent,
            borderRadius: BorderRadius.circular(999),
          ),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              if (widget.spinning)
                KbSpinner(color: widget.fgColor, label: widget.label)
              else
                Icon(widget.icon, size: 12, color: widget.fgColor),
              const SizedBox(width: 4),
              Text(
                widget.label,
                style: kb.uiTextStyle(
                  fontSize: 11.5,
                  fontWeight: FontWeight.w500,
                  color: widget.fgColor,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _DashedLine extends StatelessWidget {
  const _DashedLine({required this.color});

  final Color color;

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      height: 1,
      child: CustomPaint(painter: _DashedLinePainter(color)),
    );
  }
}

class _DashedLinePainter extends CustomPainter {
  const _DashedLinePainter(this.color);

  final Color color;

  @override
  void paint(Canvas canvas, Size size) {
    final paint = Paint()
      ..color = color
      ..strokeWidth = 0.5;
    const dash = 4.0;
    const gap = 4.0;
    var x = 0.0;
    while (x < size.width) {
      final end = (x + dash).clamp(0.0, size.width);
      canvas.drawLine(Offset(x, 0.5), Offset(end, 0.5), paint);
      x += dash + gap;
    }
  }

  @override
  bool shouldRepaint(covariant _DashedLinePainter oldDelegate) =>
      oldDelegate.color != color;
}
