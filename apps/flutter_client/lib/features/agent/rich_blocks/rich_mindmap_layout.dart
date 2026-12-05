import 'dart:math' as math;

import 'package:flutter/rendering.dart';

import 'rich_block_schema.dart';

class RichMindMapLayoutBox {
  RichMindMapLayoutBox({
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
  final List<RichMindMapLayoutBox> children;
  double x = 0;
  double y = 0;
}

class RichMindMapLayoutResult {
  const RichMindMapLayoutResult({
    required this.width,
    required this.height,
    required this.root,
    required this.all,
  });

  final double width;
  final double height;
  final RichMindMapLayoutBox root;
  final List<RichMindMapLayoutBox> all;
}

RichMindMapLayoutResult computeRichMindMapLayout(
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

  RichMindMapLayoutBox measure(
    RichMindMapNode node,
    int depth,
    RichMindMapSide side,
  ) {
    final fontSize = depth == 0 ? 14.0 : (depth == 1 ? 13.0 : 12.5);
    final padX = depth == 0 ? 16.0 : 12.0;
    final padY = depth == 0 ? 10.0 : 7.0;
    final extras =
        (node.note != null ? 16.0 : 0.0) +
        (node.children.isNotEmpty ? 18.0 : 0.0);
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
        ? <RichMindMapLayoutBox>[]
        : node.children
              .map((child) => measure(child, depth + 1, side))
              .toList();
    final childrenHeight = childBoxes.isEmpty
        ? 0.0
        : childBoxes.fold<double>(0.0, (sum, c) => sum + c.subtreeHeight) +
              vGap * (childBoxes.length - 1);

    return RichMindMapLayoutBox(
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
    List<RichMindMapLayoutBox> boxes,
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
      final childAnchor = side == RichMindMapSide.right
          ? box.x + box.width
          : box.x;
      positionSide(box.children, childAnchor, boxCenterY, side);
      cursorY += box.subtreeHeight + vGap;
    }
  }

  final rightBoxes = <RichMindMapLayoutBox>[];
  final leftBoxes = <RichMindMapLayoutBox>[];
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
  final root = RichMindMapLayoutBox(
    node: data.root,
    depth: 0,
    side: RichMindMapSide.right,
    width: rootBoxMeasure.width,
    height: rootBoxMeasure.height,
    subtreeHeight: rootBoxMeasure.height,
    children: <RichMindMapLayoutBox>[...rightBoxes, ...leftBoxes],
  );
  root.x = 0;
  root.y = -root.height / 2;

  positionSide(rightBoxes, root.width, 0, RichMindMapSide.right);
  positionSide(leftBoxes, 0, 0, RichMindMapSide.left);

  final all = <RichMindMapLayoutBox>[];
  void collect(RichMindMapLayoutBox box) {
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

  return RichMindMapLayoutResult(
    width: math.max(320.0, maxX - minX + pad * 2),
    height: math.max(220.0, maxY - minY + pad * 2),
    root: root,
    all: all,
  );
}

class RichMindMapEdgesPainter extends CustomPainter {
  const RichMindMapEdgesPainter({required this.root, required this.lineColor});

  final RichMindMapLayoutBox root;
  final Color lineColor;

  @override
  void paint(Canvas canvas, Size size) {
    final paint = Paint()
      ..color = lineColor
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1.4
      ..strokeCap = StrokeCap.round;

    void walk(RichMindMapLayoutBox parent) {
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
  bool shouldRepaint(covariant RichMindMapEdgesPainter oldDelegate) =>
      oldDelegate.root != root || oldDelegate.lineColor != lineColor;
}
