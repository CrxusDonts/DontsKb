import 'dart:math' as math;

import 'package:flutter/rendering.dart';
import 'package:flutter/widgets.dart';

import 'kb_motion_tokens.dart';

/// Synchronously measures variable-width (or equal-width when [expand] is true)
/// peer items and glides a single [thumb] indicator smoothly across selections
/// with zero post-frame measurement jump.
///
/// When [thumbHeight] is `null`, [thumb] fills the active item's full bounds
/// (capsule pill for `KbSegmentedControl` and `WorkspaceMobileBottomNav`).
/// When [thumbHeight] is set (e.g. `2.0`), [thumb] aligns along the bottom edge
/// of the active item (sliding underline tab indicator).
class KbSlidingTrack extends StatefulWidget {
  const KbSlidingTrack({
    super.key,
    required this.selectedIndex,
    required this.thumb,
    required this.children,
    this.expand = false,
    this.spacing = 0.0,
    this.duration = KbMotion.segment,
    this.curve = KbMotion.curve,
    this.thumbHeight,
    this.thumbHorizontalInset = 0.0,
  });

  final int selectedIndex;
  final Widget thumb;
  final List<Widget> children;
  final bool expand;
  final double spacing;
  final Duration duration;
  final Curve curve;
  final double? thumbHeight;
  final double thumbHorizontalInset;

  @override
  State<KbSlidingTrack> createState() => _KbSlidingTrackState();
}

class _KbSlidingTrackState extends State<KbSlidingTrack>
    with SingleTickerProviderStateMixin {
  late final AnimationController _controller = AnimationController(
    vsync: this,
    duration: widget.duration,
    value: 1,
  );

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (KbMotion.isReduced(context)) {
      _controller.value = 1;
    }
  }

  @override
  void didUpdateWidget(KbSlidingTrack oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.duration != widget.duration) {
      _controller.duration = widget.duration;
    }
    final changed = oldWidget.selectedIndex != widget.selectedIndex;
    final bothValid =
        oldWidget.selectedIndex >= 0 &&
        oldWidget.selectedIndex < oldWidget.children.length &&
        widget.selectedIndex >= 0 &&
        widget.selectedIndex < widget.children.length;
    if (changed) {
      if (bothValid && !KbMotion.isReduced(context)) {
        _controller.forward(from: 0);
      } else {
        _controller.value = 1;
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final textDirection = Directionality.maybeOf(context) ?? TextDirection.ltr;
    return _KbSlidingTrackRenderWidget(
      selectedIndex: widget.selectedIndex,
      expand: widget.expand,
      spacing: widget.spacing,
      animation: _controller,
      curve: widget.curve,
      textDirection: textDirection,
      thumbHeight: widget.thumbHeight,
      thumbHorizontalInset: widget.thumbHorizontalInset,
      children: <Widget>[widget.thumb, ...widget.children],
    );
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }
}

class _KbSlidingTrackParentData extends ContainerBoxParentData<RenderBox> {}

class _KbSlidingTrackRenderWidget extends MultiChildRenderObjectWidget {
  const _KbSlidingTrackRenderWidget({
    required this.selectedIndex,
    required this.expand,
    required this.spacing,
    required this.animation,
    required this.curve,
    required this.textDirection,
    required this.thumbHeight,
    required this.thumbHorizontalInset,
    required super.children,
  });

  final int selectedIndex;
  final bool expand;
  final double spacing;
  final Animation<double> animation;
  final Curve curve;
  final TextDirection textDirection;
  final double? thumbHeight;
  final double thumbHorizontalInset;

  @override
  _RenderKbSlidingTrack createRenderObject(BuildContext context) =>
      _RenderKbSlidingTrack(
        selectedIndex,
        expand,
        spacing,
        animation,
        curve,
        textDirection,
        thumbHeight,
        thumbHorizontalInset,
      );

  @override
  void updateRenderObject(
    BuildContext context,
    _RenderKbSlidingTrack renderObject,
  ) {
    renderObject
      ..selectedIndex = selectedIndex
      ..expand = expand
      ..spacing = spacing
      ..animation = animation
      ..curve = curve
      ..textDirection = textDirection
      ..thumbHeight = thumbHeight
      ..thumbHorizontalInset = thumbHorizontalInset;
  }
}

class _RenderKbSlidingTrack extends RenderBox
    with
        ContainerRenderObjectMixin<RenderBox, _KbSlidingTrackParentData>,
        RenderBoxContainerDefaultsMixin<RenderBox, _KbSlidingTrackParentData> {
  _RenderKbSlidingTrack(
    this._selectedIndex,
    this._expand,
    this._spacing,
    this._animation,
    this._curve,
    this._textDirection,
    this._thumbHeight,
    this._thumbHorizontalInset,
  );

  int _selectedIndex;
  bool _expand;
  double _spacing;
  Animation<double> _animation;
  Curve _curve;
  TextDirection _textDirection;
  double? _thumbHeight;
  double _thumbHorizontalInset;

  Rect? _currentThumbRect;
  Rect? _fromRect;

  set selectedIndex(int value) {
    if (_selectedIndex == value) return;
    final previous = _selectedIndex;
    _selectedIndex = value;
    if (previous >= 0 && value >= 0 && _currentThumbRect != null) {
      _fromRect = _currentThumbRect;
    } else {
      _fromRect = null;
    }
    markNeedsLayout();
  }

  set expand(bool value) {
    if (_expand == value) return;
    _expand = value;
    markNeedsLayout();
  }

  set spacing(double value) {
    if (_spacing == value) return;
    _spacing = value;
    markNeedsLayout();
  }

  set animation(Animation<double> value) {
    if (_animation == value) return;
    if (attached) _animation.removeListener(_onAnimationTick);
    _animation = value;
    if (attached) _animation.addListener(_onAnimationTick);
    markNeedsLayout();
  }

  set curve(Curve value) {
    if (_curve == value) return;
    _curve = value;
    markNeedsLayout();
  }

  set textDirection(TextDirection value) {
    if (_textDirection == value) return;
    _textDirection = value;
    markNeedsLayout();
  }

  set thumbHeight(double? value) {
    if (_thumbHeight == value) return;
    _thumbHeight = value;
    markNeedsLayout();
  }

  set thumbHorizontalInset(double value) {
    if (_thumbHorizontalInset == value) return;
    _thumbHorizontalInset = value;
    markNeedsLayout();
  }

  void _onAnimationTick() {
    markNeedsLayout();
  }

  @override
  void attach(PipelineOwner owner) {
    super.attach(owner);
    _animation.addListener(_onAnimationTick);
  }

  @override
  void detach() {
    _animation.removeListener(_onAnimationTick);
    super.detach();
  }

  @override
  void setupParentData(RenderBox child) {
    if (child.parentData is! _KbSlidingTrackParentData) {
      child.parentData = _KbSlidingTrackParentData();
    }
  }

  List<RenderBox> _items() {
    final result = <RenderBox>[];
    var child = firstChild;
    if (child == null) return result;
    child = childAfter(child); // skip child 0 (thumb)
    while (child != null) {
      result.add(child);
      child = childAfter(child);
    }
    return result;
  }

  Rect _resolveThumbRect(Rect itemRect) {
    if (_thumbHeight case final h?) {
      final height = h.clamp(0.0, itemRect.height);
      final inset = _thumbHorizontalInset.clamp(0.0, itemRect.width / 2);
      return Rect.fromLTWH(
        itemRect.left + inset,
        itemRect.bottom - height,
        math.max(0.0, itemRect.width - inset * 2),
        height,
      );
    }
    return itemRect;
  }

  @override
  double computeMinIntrinsicWidth(double height) {
    final items = _items();
    if (items.isEmpty) return 0;
    final totalGap = _spacing * math.max(0, items.length - 1);
    if (_expand) {
      var maxItem = 0.0;
      for (final item in items) {
        maxItem = math.max(maxItem, item.getMinIntrinsicWidth(height));
      }
      return maxItem * items.length + totalGap;
    }
    var sum = totalGap;
    for (final item in items) {
      sum += item.getMinIntrinsicWidth(height);
    }
    return sum;
  }

  @override
  double computeMaxIntrinsicWidth(double height) {
    final items = _items();
    if (items.isEmpty) return 0;
    final totalGap = _spacing * math.max(0, items.length - 1);
    if (_expand) {
      var maxItem = 0.0;
      for (final item in items) {
        maxItem = math.max(maxItem, item.getMaxIntrinsicWidth(height));
      }
      return maxItem * items.length + totalGap;
    }
    var sum = totalGap;
    for (final item in items) {
      sum += item.getMaxIntrinsicWidth(height);
    }
    return sum;
  }

  @override
  double computeMinIntrinsicHeight(double width) {
    final items = _items();
    var maxH = 0.0;
    for (final item in items) {
      maxH = math.max(maxH, item.getMinIntrinsicHeight(width));
    }
    return maxH;
  }

  @override
  double computeMaxIntrinsicHeight(double width) {
    final items = _items();
    var maxH = 0.0;
    for (final item in items) {
      maxH = math.max(maxH, item.getMaxIntrinsicHeight(width));
    }
    return maxH;
  }

  @override
  double? computeDistanceToActualBaseline(TextBaseline baseline) {
    var child = firstChild;
    if (child == null) return null;
    child = childAfter(child);
    double? result;
    while (child != null) {
      final value = child.getDistanceToActualBaseline(baseline);
      if (value != null) {
        final offset = (child.parentData! as _KbSlidingTrackParentData).offset;
        final candidate = value + offset.dy;
        result = result == null ? candidate : math.min(result, candidate);
      }
      child = childAfter(child);
    }
    return result;
  }

  @override
  void performLayout() {
    final thumb = firstChild;
    if (thumb == null) {
      size = constraints.smallest;
      return;
    }
    final items = _items();
    if (items.isEmpty) {
      thumb.layout(BoxConstraints.tight(Size.zero));
      (thumb.parentData! as _KbSlidingTrackParentData).offset = Offset.zero;
      _currentThumbRect = null;
      _fromRect = null;
      size = constraints.smallest;
      return;
    }

    final totalGap = _spacing * math.max(0, items.length - 1);
    final hasBoundedWidth = constraints.hasBoundedWidth;
    final minH = constraints.minHeight;
    final maxH = constraints.maxHeight;
    double finalWidth;
    double contentHeight = minH;

    if (_expand && hasBoundedWidth) {
      final avail = math.max(0.0, constraints.maxWidth - totalGap);
      final itemWidth = avail / items.length;
      final itemConstraints = BoxConstraints(
        minWidth: itemWidth,
        maxWidth: itemWidth,
        minHeight: minH,
        maxHeight: maxH,
      );
      for (final item in items) {
        item.layout(itemConstraints, parentUsesSize: true);
        contentHeight = math.max(contentHeight, item.size.height);
      }
      contentHeight = constraints.constrainHeight(contentHeight);
      for (final item in items) {
        if ((item.size.height - contentHeight).abs() > 0.01) {
          item.layout(
            BoxConstraints.tightFor(width: itemWidth, height: contentHeight),
            parentUsesSize: true,
          );
        }
      }
      finalWidth = constraints.constrainWidth(constraints.maxWidth);
    } else {
      final itemMaxW = hasBoundedWidth
          ? math.max(0.0, constraints.maxWidth - totalGap)
          : double.infinity;
      final loose = BoxConstraints(
        minWidth: 0,
        maxWidth: itemMaxW,
        minHeight: minH,
        maxHeight: maxH,
      );
      var sumWidth = 0.0;
      for (final item in items) {
        item.layout(loose, parentUsesSize: true);
        sumWidth += item.size.width;
      }
      if (hasBoundedWidth && sumWidth + totalGap > constraints.maxWidth) {
        final avail = math.max(0.0, constraints.maxWidth - totalGap);
        final scale = sumWidth > 0 ? avail / sumWidth : 0.0;
        sumWidth = 0.0;
        for (final item in items) {
          final maxW = (item.size.width * scale).clamp(0.0, avail);
          item.layout(
            BoxConstraints(
              minWidth: 0,
              maxWidth: maxW,
              minHeight: minH,
              maxHeight: maxH,
            ),
            parentUsesSize: true,
          );
          sumWidth += item.size.width;
        }
      }
      for (final item in items) {
        contentHeight = math.max(contentHeight, item.size.height);
      }
      contentHeight = constraints.constrainHeight(contentHeight);
      for (final item in items) {
        if ((item.size.height - contentHeight).abs() > 0.01) {
          item.layout(
            BoxConstraints.tightFor(
              width: item.size.width,
              height: contentHeight,
            ),
            parentUsesSize: true,
          );
        }
      }
      finalWidth = constraints.constrainWidth(sumWidth + totalGap);
    }

    final itemRects = List<Rect>.filled(items.length, Rect.zero);
    var x = _textDirection == TextDirection.rtl ? finalWidth : 0.0;
    for (var i = 0; i < items.length; i++) {
      final item = items[i];
      if (_textDirection == TextDirection.rtl) {
        x -= item.size.width;
      }
      (item.parentData! as _KbSlidingTrackParentData).offset = Offset(
        x,
        (contentHeight - item.size.height) / 2,
      );
      itemRects[i] = Rect.fromLTWH(x, 0, item.size.width, contentHeight);
      if (_textDirection == TextDirection.rtl) {
        x -= _spacing;
      } else {
        x += item.size.width + _spacing;
      }
    }

    if (_selectedIndex < 0 || _selectedIndex >= items.length) {
      _currentThumbRect = null;
      _fromRect = null;
      thumb.layout(BoxConstraints.tight(Size.zero));
      (thumb.parentData! as _KbSlidingTrackParentData).offset = Offset.zero;
    } else {
      final target = _resolveThumbRect(itemRects[_selectedIndex]);
      final Rect resolved;
      if (_fromRect != null && _animation.value < 1.0) {
        final t = _curve.transform(_animation.value.clamp(0.0, 1.0));
        resolved = Rect.lerp(_fromRect!, target, t)!;
      } else {
        resolved = target;
        _fromRect = null;
      }
      _currentThumbRect = resolved;
      thumb.layout(BoxConstraints.tight(resolved.size));
      (thumb.parentData! as _KbSlidingTrackParentData).offset =
          resolved.topLeft;
    }

    size = Size(finalWidth, contentHeight);
  }

  @override
  void paint(PaintingContext context, Offset offset) {
    final thumb = firstChild;
    if (thumb == null) return;
    if (_currentThumbRect != null && !_currentThumbRect!.isEmpty) {
      final thumbData = thumb.parentData! as _KbSlidingTrackParentData;
      context.paintChild(thumb, offset + thumbData.offset);
    }
    var child = childAfter(thumb);
    while (child != null) {
      final childData = child.parentData! as _KbSlidingTrackParentData;
      context.paintChild(child, offset + childData.offset);
      child = childAfter(child);
    }
  }

  @override
  bool hitTestChildren(BoxHitTestResult result, {required Offset position}) {
    final thumb = firstChild;
    if (thumb == null) return false;
    var child = lastChild;
    while (child != null && !identical(child, thumb)) {
      final childData = child.parentData! as _KbSlidingTrackParentData;
      final isHit = result.addWithPaintOffset(
        offset: childData.offset,
        position: position,
        hitTest: (BoxHitTestResult result, Offset transformed) {
          return child!.hitTest(result, position: transformed);
        },
      );
      if (isHit) return true;
      child = childBefore(child);
    }
    return false;
  }
}
