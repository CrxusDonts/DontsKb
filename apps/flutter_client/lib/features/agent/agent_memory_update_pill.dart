// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';
import 'agent_protocol.dart';
import 'agent_ui_kit.dart';

typedef AgentMemoryRevokeCallback =
    Future<AgentMemoryRevokeResult> Function(String memoryId, int baseRevision);

typedef _FlattenedMemoryEntry = ({String source, AgentMemoryUpdateItem item});

List<_FlattenedMemoryEntry> _flattenMemoryEntries(
  List<AgentMemoryUpdateEvent> events,
) => <_FlattenedMemoryEntry>[
  for (final event in events)
    for (final item in event.items) (source: event.source, item: item),
];

/// Computes the quiet inline pill copy aligned 1:1 with the web client.
String formatAgentMemoryUpdatePillLabel(
  List<AgentMemoryUpdateEvent> events, {
  Set<String> revokedIds = const <String>{},
}) {
  final entries = _flattenMemoryEntries(events);
  if (entries.isEmpty) return '';
  final active = entries
      .where((e) => !e.item.revoked && !revokedIds.contains(e.item.id))
      .toList();
  if (active.isEmpty) return '已撤销记忆变更';
  if (active.length == 1) {
    final single = active.single;
    final topic = single.item.topic.trim().isEmpty
        ? '个人偏好'
        : single.item.topic.trim();
    if (single.item.action == 'forgotten') {
      return '已遗忘 · $topic';
    }
    if (single.source == 'background') {
      return single.item.action == 'updated'
          ? '已自动更新 · $topic'
          : '已自动记住 · $topic';
    }
    return single.item.action == 'updated'
        ? '已更新记忆 · $topic'
        : '已记住 · $topic';
  }
  final count = active.length;
  final hasBackground = active.any((e) => e.source == 'background');
  return hasBackground ? '已自动更新 $count 条记忆' : '已更新 $count 条记忆';
}

/// Quiet inline receipt pill rendered beneath a task turn (or at the thread
/// tail for orphan updates) summarizing personal long-term memory changes.
///
/// Tapping opens a responsive modal bottom sheet on compact/Android viewports
/// or a compact dialog on wide/macOS viewports for inspection and 1-click undo.
class AgentMemoryUpdatePill extends StatefulWidget {
  const AgentMemoryUpdatePill({
    super.key,
    required this.events,
    this.onRevokeMemory,
    this.onOpenMemorySettings,
  });

  final List<AgentMemoryUpdateEvent> events;
  final AgentMemoryRevokeCallback? onRevokeMemory;
  final VoidCallback? onOpenMemorySettings;

  @override
  State<AgentMemoryUpdatePill> createState() => _AgentMemoryUpdatePillState();
}

class _AgentMemoryUpdatePillState extends State<AgentMemoryUpdatePill> {
  bool _hovered = false;
  final Set<String> _locallyRevokedIds = <String>{};

  void _markLocallyRevoked(String memoryId) {
    if (!mounted) return;
    setState(() => _locallyRevokedIds.add(memoryId));
  }

  Future<void> _openDetailSheet() async {
    final entries = _flattenMemoryEntries(widget.events);
    if (entries.isEmpty) return;
    await showAgentAdaptiveSheet<void>(
      context: context,
      title: '长期记忆更新',
      maxDialogWidth: 460,
      maxDialogHeight: 540,
      scrollable: true,
      contentPadding: const EdgeInsets.fromLTRB(16, 12, 16, 18),
      headerTrailing: Builder(
        builder: (headerContext) => Row(
          mainAxisSize: MainAxisSize.min,
          children: <Widget>[
            if (widget.onOpenMemorySettings case final openSettings?) ...<Widget>[
              ShadButton.outline(
                key: const ValueKey('agent-memory-manage-button'),
                size: ShadButtonSize.sm,
                onPressed: () {
                  Navigator.of(headerContext).pop();
                  openSettings();
                },
                child: const Text('管理记忆'),
              ),
              const SizedBox(width: 4),
            ],
            IconButton(
              tooltip: '关闭',
              visualDensity: VisualDensity.compact,
              onPressed: () => Navigator.of(headerContext).pop(),
              icon: Icon(
                LucideIcons.x,
                size: 15,
                color: headerContext.kb.fgMuted,
              ),
            ),
          ],
        ),
      ),
      builder: (sheetContext) => _AgentMemoryUpdateDetailBody(
        entries: entries,
        initialRevokedIds: _locallyRevokedIds,
        onRevokeMemory: widget.onRevokeMemory,
        onItemRevoked: _markLocallyRevoked,
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final entries = _flattenMemoryEntries(widget.events);
    if (entries.isEmpty) return const SizedBox.shrink();
    final kb = context.kb;
    final label = formatAgentMemoryUpdatePillLabel(
      widget.events,
      revokedIds: _locallyRevokedIds,
    );
    final allRevoked = entries.every(
      (e) => e.item.revoked || _locallyRevokedIds.contains(e.item.id),
    );
    final bg = _hovered ? kb.well : kb.subtle.withValues(alpha: 0.72);
    final fg = allRevoked ? kb.fgFaint : kb.fgMuted;

    return Semantics(
      button: true,
      label: label,
      child: MouseRegion(
        cursor: SystemMouseCursors.click,
        onEnter: (_) => setState(() => _hovered = true),
        onExit: (_) => setState(() => _hovered = false),
        child: Material(
          color: Colors.transparent,
          borderRadius: BorderRadius.circular(999),
          child: InkWell(
            key: const ValueKey('agent-memory-update-pill'),
            borderRadius: BorderRadius.circular(999),
            onTap: _openDetailSheet,
            child: AnimatedContainer(
              duration: KbMotion.fastOf(context),
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4.5),
              decoration: BoxDecoration(
                color: bg,
                borderRadius: BorderRadius.circular(999),
                border: Border.all(color: kb.hairline, width: 0.5),
              ),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: <Widget>[
                  Icon(
                    allRevoked ? LucideIcons.rotateCcw : LucideIcons.brain,
                    size: 12,
                    color: fg,
                  ),
                  const SizedBox(width: 5),
                  Flexible(
                    child: Text(
                      label,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: kb.uiTextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.w500,
                        color: fg,
                      ),
                    ),
                  ),
                  const SizedBox(width: 3),
                  Icon(LucideIcons.chevronRight, size: 12, color: kb.fgFaint),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _AgentMemoryUpdateDetailBody extends StatefulWidget {
  const _AgentMemoryUpdateDetailBody({
    required this.entries,
    required this.initialRevokedIds,
    required this.onRevokeMemory,
    required this.onItemRevoked,
  });

  final List<_FlattenedMemoryEntry> entries;
  final Set<String> initialRevokedIds;
  final AgentMemoryRevokeCallback? onRevokeMemory;
  final ValueChanged<String> onItemRevoked;

  @override
  State<_AgentMemoryUpdateDetailBody> createState() =>
      _AgentMemoryUpdateDetailBodyState();
}

class _AgentMemoryUpdateDetailBodyState
    extends State<_AgentMemoryUpdateDetailBody> {
  final Set<String> _revokingIds = <String>{};
  late final Set<String> _revokedIds = Set<String>.of(widget.initialRevokedIds);

  bool _isRevoked(AgentMemoryUpdateItem item) =>
      item.revoked || _revokedIds.contains(item.id);

  Future<void> _handleRevoke(AgentMemoryUpdateItem item) async {
    final callback = widget.onRevokeMemory;
    if (callback == null || _revokingIds.contains(item.id) || _isRevoked(item)) {
      return;
    }
    setState(() => _revokingIds.add(item.id));
    try {
      final result = await callback(item.id, item.revision);
      if (!mounted) return;
      setState(() {
        _revokingIds.remove(item.id);
        if (result.revoked) {
          _revokedIds.add(item.id);
        }
      });
      if (result.revoked) {
        widget.onItemRevoked(item.id);
        showKbToast(
          context,
          result.message ?? '已撤销这条记忆',
          tone: KbStatusTone.success,
        );
      } else {
        showKbToast(
          context,
          result.message ?? '撤销记忆失败，请稍后重试',
          tone: KbStatusTone.warning,
        );
      }
    } catch (_) {
      if (!mounted) return;
      setState(() => _revokingIds.remove(item.id));
      showKbToast(context, '撤销记忆失败，请稍后重试', tone: KbStatusTone.danger);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      mainAxisSize: MainAxisSize.min,
      children: <Widget>[
        for (var i = 0; i < widget.entries.length; i++) ...<Widget>[
          _buildItemCard(context, widget.entries[i]),
          if (i < widget.entries.length - 1) const SizedBox(height: 10),
        ],
      ],
    );
  }

  Widget _buildItemCard(BuildContext context, _FlattenedMemoryEntry entry) {
    final kb = context.kb;
    final item = entry.item;
    final revoked = _isRevoked(item);
    final revoking = _revokingIds.contains(item.id);
    final sourceLabel = entry.source == 'background' ? '自动提炼' : '对话保存';
    final actionLabel = switch (item.action) {
      'saved' => '新增',
      'updated' => '更新',
      'forgotten' => '遗忘',
      _ => item.action,
    };
    final topicText = item.topic.trim().isEmpty ? '个人偏好' : item.topic.trim();
    final canRevoke =
        !revoked && item.action != 'forgotten' && widget.onRevokeMemory != null;

    return Container(
      key: ValueKey('agent-memory-item-${item.id}'),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: kb.well.withValues(alpha: revoked ? 0.25 : 0.48),
        borderRadius: kb.borderRadiusTile,
        border: Border.all(color: kb.hairline, width: 0.5),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              Expanded(
                child: Wrap(
                  spacing: 6,
                  runSpacing: 6,
                  crossAxisAlignment: WrapCrossAlignment.center,
                  children: <Widget>[
                    Text(
                      topicText,
                      style: kb.uiTextStyle(
                        fontSize: 13.5,
                        fontWeight: FontWeight.w600,
                        color: revoked ? kb.fgMuted : kb.ink,
                      ).copyWith(
                        decoration: revoked ? TextDecoration.lineThrough : null,
                      ),
                    ),
                    _MiniTag(label: sourceLabel),
                    _MiniTag(
                      label: actionLabel,
                      accent: item.action == 'saved' && !revoked,
                    ),
                  ],
                ),
              ),
              const SizedBox(width: 8),
              if (revoked)
                Container(
                  key: ValueKey('agent-memory-revoked-${item.id}'),
                  padding: const EdgeInsets.symmetric(
                    horizontal: 8,
                    vertical: 3,
                  ),
                  decoration: BoxDecoration(
                    color: kb.subtle,
                    borderRadius: BorderRadius.circular(999),
                    border: Border.all(color: kb.hairline, width: 0.5),
                  ),
                  child: Text(
                    '已撤销',
                    style: kb.uiTextStyle(
                      fontSize: 11.5,
                      fontWeight: FontWeight.w500,
                      color: kb.fgFaint,
                    ),
                  ),
                )
              else if (canRevoke)
                ShadButton.outline(
                  key: ValueKey('agent-memory-revoke-${item.id}'),
                  size: ShadButtonSize.sm,
                  onPressed: revoking ? null : () => _handleRevoke(item),
                  leading: revoking
                      ? SizedBox(
                          width: 12,
                          height: 12,
                          child: CircularProgressIndicator(
                            strokeWidth: 1.6,
                            color: kb.fgMuted,
                          ),
                        )
                      : Icon(
                          LucideIcons.rotateCcw,
                          size: 12,
                          color: kb.fgMuted,
                        ),
                  child: Text(revoking ? '撤销中…' : '撤销'),
                ),
            ],
          ),
          if (item.content.trim().isNotEmpty) ...<Widget>[
            const SizedBox(height: 8),
            Text(
              item.content,
              style: kb.uiTextStyle(
                fontSize: 13,
                height: 1.5,
                color: revoked ? kb.fgFaint : kb.fg,
              ),
            ),
          ],
        ],
      ),
    );
  }
}

class _MiniTag extends StatelessWidget {
  const _MiniTag({required this.label, this.accent = false});

  final String label;
  final bool accent;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 6.5, vertical: 2),
      decoration: BoxDecoration(
        color: accent ? kb.accentSoft.withValues(alpha: 0.72) : kb.subtle,
        borderRadius: BorderRadius.circular(999),
        border: Border.all(color: kb.hairline, width: 0.5),
      ),
      child: Text(
        label,
        style: kb.uiTextStyle(
          fontSize: 11,
          fontWeight: FontWeight.w500,
          color: accent ? kb.accentFg : kb.fgMuted,
        ),
      ),
    );
  }
}
