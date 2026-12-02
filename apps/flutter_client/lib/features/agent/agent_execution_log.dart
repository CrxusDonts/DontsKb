// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart' show RenderAbstractViewport;
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';

class AgentExecutionLog extends StatefulWidget {
  const AgentExecutionLog({
    super.key,
    required this.items,
    required this.loaded,
    required this.loading,
    required this.failed,
    required this.hasEarlier,
    required this.onRead,
    required this.buildItem,
    this.thinking,
    this.plan,
  });

  final List<Map<String, dynamic>> items;
  final bool loaded, loading, failed, hasEarlier;
  final Future<void> Function() onRead;
  final Widget Function(Map<String, dynamic>) buildItem;
  final Widget? thinking, plan;

  @override
  State<AgentExecutionLog> createState() => _AgentExecutionLogState();
}

class _AgentExecutionLogState extends State<AgentExecutionLog> {
  final _scroll = ScrollController();
  final _anchor = GlobalKey();
  Object? _anchorId;
  double? _beforeRead;

  @override
  void dispose() {
    _scroll.dispose();
    super.dispose();
  }

  double? _anchorOffset() {
    final row = _anchor.currentContext?.findRenderObject();
    if (row == null || !row.attached) return null;
    return RenderAbstractViewport.maybeOf(row)
        ?.getOffsetToReveal(row, 0)
        .offset;
  }

  Future<void> _readEarlier() async {
    _beforeRead = _anchorOffset();
    await widget.onRead();
  }

  @override
  void didUpdateWidget(covariant AgentExecutionLog oldWidget) {
    super.didUpdateWidget(oldWidget);
    final before = _beforeRead;
    if (before == null ||
        (widget.loading &&
            oldWidget.items.firstOrNull?['id'] ==
                widget.items.firstOrNull?['id'])) {
      return;
    }
    _beforeRead = null;
    // Account for scrolling while the request was in flight. The same
    // preceding rows move by the same distance when older rows are inserted.
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted || !_scroll.hasClients) return;
      final next = _anchorOffset();
      if (next != null) {
        final position = _scroll.position;
        final target = (position.pixels + next - before).clamp(
          position.minScrollExtent,
          position.maxScrollExtent,
        );
        if (target != position.pixels) position.jumpTo(target);
      }
      setState(() => _anchorId = null);
    });
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    _anchorId ??= widget.items.firstOrNull?['id'];
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Container(
          height: 40,
          padding: const EdgeInsets.symmetric(horizontal: 16),
          alignment: Alignment.center,
          child: widget.loading
              ? Text(
                  '正在读取…',
                  style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted),
                )
              : widget.failed || widget.hasEarlier
              ? Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    if (widget.failed) ...[
                      Flexible(
                        child: Text(
                          '无法读取执行记录',
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: kb.uiTextStyle(
                            fontSize: 12,
                            color: kb.fgMuted,
                          ),
                        ),
                      ),
                      const SizedBox(width: 8),
                    ],
                    ShadButton.outline(
                      size: ShadButtonSize.sm,
                      onPressed: _readEarlier,
                      leading: Icon(
                        widget.failed
                            ? LucideIcons.rotateCw
                            : LucideIcons.arrowUp,
                        size: 13,
                      ),
                      child: Text(widget.failed ? '重试' : '查看更早步骤'),
                    ),
                  ],
                )
              : null,
        ),
        Divider(height: 1, color: kb.line),
        Expanded(
          child: Scrollbar(
            controller: _scroll,
            thumbVisibility: true,
            child: SingleChildScrollView(
              key: const ValueKey('agent-execution-log-scroll'),
              controller: _scroll,
              primary: false,
              padding: const EdgeInsets.fromLTRB(20, 8, 20, 16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  ?widget.thinking,
                  if (widget.items.isEmpty && widget.loaded)
                    Padding(
                      padding: const EdgeInsets.symmetric(vertical: 8),
                      child: Text(
                        '暂无工具调用记录',
                        style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted),
                      ),
                    ),
                  for (final item in widget.items)
                    Container(
                      key: item['id'] == _anchorId
                          ? _anchor
                          : ValueKey(item['id']),
                      padding: const EdgeInsets.symmetric(
                        horizontal: 8,
                        vertical: 5,
                      ),
                      margin: const EdgeInsets.only(bottom: 5),
                      decoration: BoxDecoration(
                        color: kb.surface,
                        borderRadius: kb.borderRadiusMenuItem,
                        border: Border.all(color: kb.line),
                      ),
                      child: widget.buildItem(item),
                    ),
                  ?widget.plan,
                ],
              ),
            ),
          ),
        ),
      ],
    );
  }
}
