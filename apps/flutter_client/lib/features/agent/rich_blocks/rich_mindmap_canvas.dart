// Shares Flutter Material primitives with workspace widgets.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../../ui/core/ui_core.dart';
import 'rich_block_schema.dart';
import 'rich_mindmap_layout.dart';

class RichMindMapCanvasView extends StatelessWidget {
  const RichMindMapCanvasView({
    super.key,
    required this.data,
    required this.collapsedIds,
    required this.selectedId,
    required this.onToggleCollapse,
    required this.onSelectNode,
    required this.fullscreen,
    this.controller,
  });

  final RichMindMapData data;
  final Set<String> collapsedIds;
  final String? selectedId;
  final ValueChanged<String> onToggleCollapse;
  final ValueChanged<String> onSelectNode;
  final bool fullscreen;
  final TransformationController? controller;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final layout = computeRichMindMapLayout(data, collapsedIds);

    return ClipRect(
      child: ColoredBox(
        color: kb.readingSurfaceSolid,
        child: InteractiveViewer(
          transformationController: controller,
          constrained: false,
          boundaryMargin: const EdgeInsets.all(80),
          minScale: 0.4,
          maxScale: 2.0,
          child: SizedBox(
            width: layout.width,
            height: layout.height,
            child: Stack(
              clipBehavior: Clip.none,
              children: <Widget>[
                Positioned.fill(
                  child: CustomPaint(
                    painter: RichMindMapEdgesPainter(
                      root: layout.root,
                      lineColor: kb.ink3,
                    ),
                  ),
                ),
                for (final box in layout.all)
                  Positioned(
                    left: box.x,
                    top: box.y,
                    width: box.width,
                    height: box.height,
                    child: _MindMapNodeTile(
                      box: box,
                      selected: selectedId == box.node.id,
                      collapsed: collapsedIds.contains(box.node.id),
                      onTap: () => onSelectNode(box.node.id),
                      onToggleCollapse:
                          box.depth > 0 && box.node.children.isNotEmpty
                          ? () => onToggleCollapse(box.node.id)
                          : null,
                    ),
                  ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _MindMapNodeTile extends StatelessWidget {
  const _MindMapNodeTile({
    required this.box,
    required this.selected,
    required this.collapsed,
    required this.onTap,
    this.onToggleCollapse,
  });

  final RichMindMapLayoutBox box;
  final bool selected;
  final bool collapsed;
  final VoidCallback onTap;
  final VoidCallback? onToggleCollapse;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final isRoot = box.depth == 0;
    final isLevel1 = box.depth == 1;
    final hasNote = box.node.note?.trim().isNotEmpty ?? false;

    final fill = selected ? kb.accentSoft : kb.readingSurfaceSolid;
    final borderColor = selected
        ? kb.amber
        : (isRoot ? kb.lineStrong : kb.hairline);

    return Material(
      color: Colors.transparent,
      child: InkWell(
        onTap: onTap,
        borderRadius: kb.borderRadiusRibbon,
        child: Container(
          padding: EdgeInsets.symmetric(
            horizontal: isRoot ? 14 : 10,
            vertical: isRoot ? 8 : 5,
          ),
          decoration: BoxDecoration(
            color: fill,
            borderRadius: kb.borderRadiusRibbon,
            border: Border.all(
              color: borderColor,
              width: selected || isRoot ? 1.0 : 0.6,
            ),
          ),
          child: Row(
            children: <Widget>[
              Expanded(
                child: Text(
                  box.node.text,
                  maxLines: 3,
                  overflow: TextOverflow.ellipsis,
                  style: kb.uiTextStyle(
                    fontSize: isRoot ? 13.5 : (isLevel1 ? 12.5 : 12.0),
                    fontWeight: isRoot
                        ? FontWeight.w600
                        : (isLevel1 ? FontWeight.w500 : FontWeight.w400),
                    color: kb.ink,
                    height: 1.35,
                  ),
                ),
              ),
              if (hasNote) ...<Widget>[
                const SizedBox(width: 4),
                Container(
                  width: 6,
                  height: 6,
                  decoration: BoxDecoration(
                    color: kb.amber,
                    shape: BoxShape.circle,
                  ),
                ),
              ],
              if (onToggleCollapse != null) ...<Widget>[
                const SizedBox(width: 4),
                GestureDetector(
                  onTap: onToggleCollapse,
                  child: Icon(
                    collapsed
                        ? LucideIcons.chevronRight
                        : LucideIcons.chevronDown,
                    size: 13,
                    color: kb.ink2,
                  ),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}
