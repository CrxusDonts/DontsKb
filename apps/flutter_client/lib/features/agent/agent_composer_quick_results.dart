// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../app/responsive_layout.dart';
import '../../ui/core/ui_core.dart';
import 'agent_quick_menu.dart';

class AgentComposerQuickResults extends StatelessWidget {
  const AgentComposerQuickResults({
    super.key,
    required this.quick,
    required this.documentId,
    required this.captureId,
    required this.selectedDocuments,
    required this.selectedCaptures,
    required this.selectedSkills,
    required this.onSelect,
  });

  final AgentQuickMenu quick;
  final String? documentId, captureId;
  final Map<String, String> selectedDocuments, selectedCaptures, selectedSkills;
  final ValueChanged<QuickItem> onSelect;

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: quick,
    builder: (context, child) => quick.trigger == null
        ? const SizedBox.shrink()
        : _buildResults(context),
  );

  Widget _buildResults(BuildContext context) {
    final kb = context.kb;
    final compact = isCompactViewport(context);
    final touch =
        compact ||
        const {
          TargetPlatform.android,
          TargetPlatform.iOS,
        }.contains(Theme.of(context).platform);
    final viewport = MediaQuery.sizeOf(context);
    final keyboardInset = MediaQuery.viewInsetsOf(context).bottom;
    final availableHeight = (viewport.height - keyboardInset).clamp(
      240.0,
      viewport.height,
    );
    final listMaxHeight = compact
        ? (availableHeight * 0.28).clamp(96.0, 168.0)
        : 196.0;
    return Container(
      margin: const EdgeInsets.fromLTRB(12, 10, 12, 2),
      decoration: BoxDecoration(
        color: kb.readingSurfaceSolid,
        borderRadius: kb.borderRadiusTile,
        border: Border.all(color: kb.rimFlat, width: 0.5),
        boxShadow: kb.shadowOverlay,
      ),
      clipBehavior: Clip.antiAlias,
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          if (quick.loading)
            Semantics(
              label: '正在搜索',
              child: ExcludeSemantics(
                child: Padding(
                  padding: const EdgeInsets.all(12),
                  child: KbSkeleton(
                    enabled: true,
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      mainAxisSize: MainAxisSize.min,
                      children: <Widget>[
                        Container(
                          height: 12,
                          width: 180,
                          decoration: BoxDecoration(
                            color: kb.line,
                            borderRadius: kb.borderRadiusMenuItem,
                          ),
                        ),
                        const SizedBox(height: 8),
                        Container(
                          height: 12,
                          width: 120,
                          decoration: BoxDecoration(
                            color: kb.line,
                            borderRadius: kb.borderRadiusMenuItem,
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
            )
          else if (quick.error != null)
            Padding(
              padding: const EdgeInsets.all(12),
              child: Text(
                '未能读取列表，请稍后重试。',
                style: kb.uiTextStyle(fontSize: 12.5, color: kb.danger),
              ),
            )
          else if (quick.items.isEmpty)
            Padding(
              padding: const EdgeInsets.all(12),
              child: Text(
                '没有匹配结果',
                style: kb.uiTextStyle(fontSize: 12.5, color: kb.fgMuted),
              ),
            )
          else
            ConstrainedBox(
              constraints: BoxConstraints(maxHeight: listMaxHeight),
              child: ListView.builder(
                shrinkWrap: true,
                padding: const EdgeInsets.symmetric(vertical: 4),
                itemCount: quick.items.length,
                itemBuilder: (context, index) {
                  final item = quick.items[index];
                  final active = index == quick.active;
                  final attached = item.kind == 'document'
                      ? selectedDocuments.containsKey(item.id) ||
                            documentId == item.id
                      : item.kind == 'capture'
                      ? selectedCaptures.containsKey(item.id) ||
                            captureId == item.id
                      : selectedSkills.containsKey(item.id);

                  return Padding(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 6,
                      vertical: 1,
                    ),
                    child: Material(
                      color: active ? kb.well : Colors.transparent,
                      borderRadius: kb.borderRadiusRibbon,
                      child: InkWell(
                        borderRadius: kb.borderRadiusRibbon,
                        onTap: () => onSelect(item),
                        child: Container(
                          constraints: BoxConstraints(
                            minHeight: compact ? 44 : 0,
                          ),
                          padding: EdgeInsets.symmetric(
                            horizontal: 10,
                            vertical: compact ? 10 : 7,
                          ),
                          child: Row(
                            children: <Widget>[
                              Icon(
                                item.kind == 'skill'
                                    ? LucideIcons.sparkles
                                    : item.kind == 'capture'
                                    ? LucideIcons.inbox
                                    : LucideIcons.fileText,
                                size: 15,
                                color: active ? kb.amber : kb.ink2,
                              ),
                              const SizedBox(width: 9),
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  mainAxisSize: MainAxisSize.min,
                                  children: <Widget>[
                                    Text(
                                      item.title,
                                      maxLines: 1,
                                      overflow: TextOverflow.ellipsis,
                                      style: kb.uiTextStyle(
                                        fontSize: 13,
                                        fontWeight: active
                                            ? FontWeight.w600
                                            : FontWeight.w500,
                                        color: kb.ink,
                                      ),
                                    ),
                                    if (item.description.isNotEmpty)
                                      Text(
                                        item.description,
                                        maxLines: 1,
                                        overflow: TextOverflow.ellipsis,
                                        style: kb.uiTextStyle(
                                          fontSize: 11.5,
                                          color: kb.ink2,
                                        ),
                                      ),
                                  ],
                                ),
                              ),
                              if (attached) ...<Widget>[
                                const SizedBox(width: 8),
                                Text(
                                  '已挂载',
                                  style: kb.uiTextStyle(
                                    fontSize: 11,
                                    color: kb.ink2,
                                  ),
                                ),
                              ],
                            ],
                          ),
                        ),
                      ),
                    ),
                  );
                },
              ),
            ),
          if (!touch)
            Container(
              decoration: BoxDecoration(
                color: kb.well.withValues(alpha: 0.5),
                border: Border(top: BorderSide(color: kb.hairline, width: 0.5)),
              ),
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 5),
              child: Text(
                '↑↓ 选择 · Enter 挂载 · Esc 关闭',
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: kb.uiTextStyle(fontSize: 11, color: kb.ink3),
              ),
            ),
        ],
      ),
    );
  }
}
