import 'dart:math' as math;

// Shares Flutter Material primitives with workspace widgets.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../../ui/core/ui_core.dart';
import 'rich_block_schema.dart';

/// Native interactive read-only mind map renderer for Flutter Agent conversations.
/// Uses pure Dart layout + [CustomPaint] cubic curves + [InteractiveViewer]
/// (no WebView, no BackdropFilter overlay).
class RichMindMapBlock extends StatefulWidget {
  const RichMindMapBlock({super.key, required this.data});

  final RichMindMapData data;

  @override
  State<RichMindMapBlock> createState() => _RichMindMapBlockState();
}

class _RichMindMapBlockState extends State<RichMindMapBlock> {
  final Set<String> _collapsedIds = <String>{};
  String? _selectedId;
  bool _noteDismissed = false;
  final TransformationController _transform = TransformationController();

  @override
  void dispose() {
    _transform.dispose();
    super.dispose();
  }

  RichMindMapNode? _findNode(RichMindMapNode node, String id) {
    if (node.id == id) return node;
    for (final child in node.children) {
      final hit = _findNode(child, id);
      if (hit != null) return hit;
    }
    return null;
  }

  void _toggleCollapse(String nodeId) {
    setState(() {
      if (!_collapsedIds.remove(nodeId)) {
        _collapsedIds.add(nodeId);
      }
    });
  }

  void _selectNode(String nodeId) {
    setState(() {
      _selectedId = nodeId;
      _noteDismissed = false;
    });
  }

  void _zoomBy(double factor) {
    final currentScale = _transform.value.getMaxScaleOnAxis();
    final nextScale = (currentScale * factor).clamp(0.4, 2.0);
    final ratio = nextScale / currentScale;
    final matrix = Matrix4.copy(_transform.value);
    matrix.scaleByDouble(ratio, ratio, 1.0, 1.0);
    _transform.value = matrix;
  }

  void _resetZoom() {
    _transform.value = Matrix4.identity();
  }

  void _openFullscreen(BuildContext context) {
    final kb = context.kb;
    showDialog<void>(
      context: context,
      builder: (dialogContext) => Dialog(
        backgroundColor: kb.readingSurfaceSolid,
        insetPadding: const EdgeInsets.all(20),
        shape: RoundedRectangleBorder(
          borderRadius: kb.borderRadiusHeroPanel,
          side: BorderSide(color: kb.hairline, width: 0.5),
        ),
        child: SizedBox(
          width: double.infinity,
          height: MediaQuery.sizeOf(dialogContext).height * 0.82,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: <Widget>[
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
                decoration: BoxDecoration(
                  color: kb.well.withValues(alpha: 0.55),
                  borderRadius: const BorderRadius.vertical(
                    top: Radius.circular(28),
                  ),
                  border: Border(
                    bottom: BorderSide(color: kb.hairline, width: 0.5),
                  ),
                ),
                child: Row(
                  children: <Widget>[
                    Icon(LucideIcons.network, size: 15, color: kb.amber),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        widget.data.root.text,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: kb.uiTextStyle(
                          fontSize: 14,
                          fontWeight: FontWeight.w600,
                          color: kb.ink,
                        ),
                      ),
                    ),
                    Text(
                      '${widget.data.nodeCount} 个节点',
                      style: kb.tabularTextStyle(
                        fontSize: 11.5,
                        color: kb.ink2,
                      ),
                    ),
                    const SizedBox(width: 10),
                    TextButton(
                      onPressed: () => Navigator.of(dialogContext).pop(),
                      child: Text(
                        '完成',
                        style: kb.uiTextStyle(
                          fontSize: 12.5,
                          fontWeight: FontWeight.w500,
                          color: kb.ink,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
              Expanded(
                child: _MindMapCanvasView(
                  data: widget.data,
                  collapsedIds: _collapsedIds,
                  selectedId: _selectedId,
                  onToggleCollapse: _toggleCollapse,
                  onSelectNode: _selectNode,
                  fullscreen: true,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final selectedNode = _selectedId == null
        ? null
        : _findNode(widget.data.root, _selectedId!);
    final showNote =
        selectedNode != null &&
        (selectedNode.note?.trim().isNotEmpty ?? false) &&
        !_noteDismissed;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      mainAxisSize: MainAxisSize.min,
      children: <Widget>[
        SizedBox(
          height: 280,
          child: Stack(
            children: <Widget>[
              Positioned.fill(
                child: _MindMapCanvasView(
                  data: widget.data,
                  collapsedIds: _collapsedIds,
                  selectedId: _selectedId,
                  onToggleCollapse: _toggleCollapse,
                  onSelectNode: _selectNode,
                  controller: _transform,
                  fullscreen: false,
                ),
              ),
              Positioned(
                right: 10,
                bottom: 10,
                child: Container(
                  padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 3),
                  decoration: BoxDecoration(
                    color: kb.readingSurfaceSolid.withValues(alpha: 0.94),
                    borderRadius: kb.borderRadiusFull,
                    border: Border.all(color: kb.hairline, width: 0.5),
                  ),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: <Widget>[
                      _MiniCanvasButton(
                        tooltip: '缩小画布',
                        icon: LucideIcons.minus,
                        onPressed: () => _zoomBy(0.85),
                      ),
                      _MiniCanvasButton(
                        tooltip: '重置缩放',
                        icon: LucideIcons.scan,
                        onPressed: _resetZoom,
                      ),
                      _MiniCanvasButton(
                        tooltip: '放大画布',
                        icon: LucideIcons.plus,
                        onPressed: () => _zoomBy(1.15),
                      ),
                      Container(
                        width: 0.5,
                        height: 12,
                        margin: const EdgeInsets.symmetric(horizontal: 2),
                        color: kb.hairline,
                      ),
                      _MiniCanvasButton(
                        tooltip: '全屏查看思维导图',
                        icon: LucideIcons.maximize2,
                        onPressed: () => _openFullscreen(context),
                      ),
                    ],
                  ),
                ),
              ),
            ],
          ),
        ),
        if (showNote)
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
            decoration: BoxDecoration(
              color: kb.well.withValues(alpha: 0.5),
              border: Border(
                top: BorderSide(color: kb.hairline, width: 0.5),
              ),
            ),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                Container(
                  constraints: const BoxConstraints(maxWidth: 140),
                  padding: const EdgeInsets.symmetric(
                    horizontal: 8,
                    vertical: 2,
                  ),
                  decoration: BoxDecoration(
                    color: kb.accentSoft,
                    borderRadius: kb.borderRadiusRibbon,
                  ),
                  child: Text(
                    selectedNode.text,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: kb.uiTextStyle(
                      fontSize: 11.5,
                      fontWeight: FontWeight.w500,
                      color: kb.ink,
                    ),
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: SelectableText(
                    selectedNode.note!,
                    style: kb.uiTextStyle(
                      fontSize: 12,
                      height: 1.5,
                      color: kb.ink2,
                    ),
                  ),
                ),
                IconButton(
                  tooltip: '关闭备注',
                  visualDensity: VisualDensity.compact,
                  padding: EdgeInsets.zero,
                  constraints: const BoxConstraints(minWidth: 24, minHeight: 24),
                  icon: Icon(LucideIcons.x, size: 13, color: kb.ink3),
                  onPressed: () => setState(() => _noteDismissed = true),
                ),
              ],
            ),
          ),
      ],
    );
  }
}

class _MiniCanvasButton extends StatelessWidget {
  const _MiniCanvasButton({
    required this.tooltip,
    required this.icon,
    required this.onPressed,
  });

  final String tooltip;
  final IconData icon;
  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return IconButton(
      tooltip: tooltip,
      onPressed: onPressed,
      padding: EdgeInsets.zero,
      constraints: const BoxConstraints(minWidth: 26, minHeight: 26),
      icon: Icon(icon, size: 13, color: kb.ink2),
    );
  }
}

class _LayoutBox {
  _LayoutBox({
    required this.node,
    required this.depth,
    required this.side,
    required this.width,
    required this.height,
    required this.subtreeHeight,
    required this.children,
  });

  final RichMindMapNode node;
  final int depth;
  final RichMindMapSide side;
  final double width;
  final double height;
  final double subtreeHeight;
  final List<_LayoutBox> children;
  double x = 0;
  double y = 0;
}

class _MindMapLayoutResult {
  const _MindMapLayoutResult({
    required this.width,
    required this.height,
    required this.root,
    required this.all,
  });

  final double width;
  final double height;
  final _LayoutBox root;
  final List<_LayoutBox> all;
}

_MindMapLayoutResult _computeMindMapLayout(
  RichMindMapData data,
  Set<String> collapsedIds,
) {
  const double hGap = 36;
  const double vGap = 12;
  const double pad = 28;
  const double maxNodeWidth = 196;

  double estimateTextWidth(String text, double fontSize) {
    var width = 0.0;
    for (final rune in text.runes) {
      if ((rune >= 0x2E80 && rune <= 0x9FFF) ||
          (rune >= 0xAC00 && rune <= 0xD7AF) ||
          (rune >= 0xFF00 && rune <= 0xFFEF)) {
        width += fontSize;
      } else {
        width += fontSize * 0.56;
      }
    }
    return width;
  }

  _LayoutBox measure(
    RichMindMapNode node,
    int depth,
    RichMindMapSide side,
  ) {
    final fontSize = depth == 0 ? 14.0 : (depth == 1 ? 13.0 : 12.5);
    final padX = depth == 0 ? 16.0 : 12.0;
    final padY = depth == 0 ? 10.0 : 7.0;
    final extras =
        (node.note != null ? 16.0 : 0.0) + (node.children.isNotEmpty ? 18.0 : 0.0);
    final rawTextWidth = estimateTextWidth(node.text, fontSize);
    final innerMax = maxNodeWidth - padX * 2 - extras;
    final lines = math.max(1, (rawTextWidth / math.max(48.0, innerMax)).ceil());
    final width = math.max(
      76.0,
      math.min(maxNodeWidth, rawTextWidth + padX * 2 + extras + 4),
    );
    final height = math.max(32.0, lines * 18.5 + padY * 2);

    final isCollapsed = depth > 0 && collapsedIds.contains(node.id);
    final childBoxes = isCollapsed
        ? <_LayoutBox>[]
        : node.children
            .map((child) => measure(child, depth + 1, side))
            .toList();
    final childrenHeight = childBoxes.isEmpty
        ? 0.0
        : childBoxes.fold<double>(0.0, (sum, c) => sum + c.subtreeHeight) +
            vGap * (childBoxes.length - 1);

    return _LayoutBox(
      node: node,
      depth: depth,
      side: side,
      width: width,
      height: height,
      subtreeHeight: math.max(height, childrenHeight),
      children: childBoxes,
    );
  }

  void positionSide(
    List<_LayoutBox> boxes,
    double anchorX,
    double centerY,
    RichMindMapSide side,
  ) {
    if (boxes.isEmpty) return;
    final totalH =
        boxes.fold<double>(0.0, (sum, b) => sum + b.subtreeHeight) +
        vGap * (boxes.length - 1);
    var cursorY = centerY - totalH / 2;
    for (final box in boxes) {
      final boxCenterY = cursorY + box.subtreeHeight / 2;
      box.y = boxCenterY - box.height / 2;
      box.x = side == RichMindMapSide.right
          ? anchorX + hGap
          : anchorX - hGap - box.width;
      final childAnchor =
          side == RichMindMapSide.right ? box.x + box.width : box.x;
      positionSide(box.children, childAnchor, boxCenterY, side);
      cursorY += box.subtreeHeight + vGap;
    }
  }

  final rightBoxes = <_LayoutBox>[];
  final leftBoxes = <_LayoutBox>[];
  final total = data.root.children.length;
  for (var i = 0; i < total; i += 1) {
    final side = mindMapBranchSide(data.layout, i, total);
    final box = measure(data.root.children[i], 1, side);
    if (side == RichMindMapSide.right) {
      rightBoxes.add(box);
    } else {
      leftBoxes.add(box);
    }
  }

  final rootBoxMeasure = measure(
    RichMindMapNode(
      id: data.root.id,
      text: data.root.text,
      note: data.root.note,
      children: const <RichMindMapNode>[],
    ),
    0,
    RichMindMapSide.right,
  );
  final root = _LayoutBox(
    node: data.root,
    depth: 0,
    side: RichMindMapSide.right,
    width: rootBoxMeasure.width,
    height: rootBoxMeasure.height,
    subtreeHeight: rootBoxMeasure.height,
    children: <_LayoutBox>[...rightBoxes, ...leftBoxes],
  );
  root.x = 0;
  root.y = -root.height / 2;

  positionSide(rightBoxes, root.width, 0, RichMindMapSide.right);
  positionSide(leftBoxes, 0, 0, RichMindMapSide.left);

  final all = <_LayoutBox>[];
  void collect(_LayoutBox box) {
    all.add(box);
    for (final c in box.children) {
      collect(c);
    }
  }

  collect(root);

  var minX = double.infinity;
  var minY = double.infinity;
  var maxX = double.negativeInfinity;
  var maxY = double.negativeInfinity;
  for (final box in all) {
    minX = math.min(minX, box.x);
    minY = math.min(minY, box.y);
    maxX = math.max(maxX, box.x + box.width);
    maxY = math.max(maxY, box.y + box.height);
  }

  final dx = pad - minX;
  final dy = pad - minY;
  for (final box in all) {
    box.x += dx;
    box.y += dy;
  }

  return _MindMapLayoutResult(
    width: math.max(320.0, maxX - minX + pad * 2),
    height: math.max(220.0, maxY - minY + pad * 2),
    root: root,
    all: all,
  );
}

class _MindMapEdgesPainter extends CustomPainter {
  const _MindMapEdgesPainter({required this.root, required this.lineColor});

  final _LayoutBox root;
  final Color lineColor;

  @override
  void paint(Canvas canvas, Size size) {
    final paint = Paint()
      ..color = lineColor
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1.4
      ..strokeCap = StrokeCap.round;

    void walk(_LayoutBox parent) {
      for (final child in parent.children) {
        final startX = child.side == RichMindMapSide.right
            ? parent.x + parent.width
            : parent.x;
        final startY = parent.y + parent.height / 2;
        final endX = child.side == RichMindMapSide.right
            ? child.x
            : child.x + child.width;
        final endY = child.y + child.height / 2;
        final midX = (startX + endX) / 2;

        final path = Path()
          ..moveTo(startX, startY)
          ..cubicTo(midX, startY, midX, endY, endX, endY);
        canvas.drawPath(path, paint);
        walk(child);
      }
    }

    walk(root);
  }

  @override
  bool shouldRepaint(covariant _MindMapEdgesPainter oldDelegate) =>
      oldDelegate.root != root || oldDelegate.lineColor != lineColor;
}

class _MindMapCanvasView extends StatelessWidget {
  const _MindMapCanvasView({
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
    final layout = _computeMindMapLayout(data, collapsedIds);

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
                    painter: _MindMapEdgesPainter(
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

  final _LayoutBox box;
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
