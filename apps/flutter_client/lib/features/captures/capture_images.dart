import 'dart:async';
import 'dart:math' as math;
import 'dart:ui' as ui;

// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import 'package:dontskb_client/ui/core/ui_core.dart';

typedef CaptureImageAsset = ({String id, int? width, int? height});
typedef CaptureImageLoader = Future<Uint8List> Function(String id);
typedef CaptureImagePeek = Uint8List? Function(String id);

int _thumbnailCacheWidth(double maxWidth, double devicePixelRatio) {
  final physical = (maxWidth * devicePixelRatio).ceil();
  if (physical <= 128) return 128;
  if (physical <= 256) return 256;
  if (physical <= 512) return 512;
  if (physical <= 768) return 768;
  return 1024;
}

List<CaptureImageAsset> captureImageAssets(Object? value) => [
  for (final item in (value as List? ?? []).whereType<Map>())
    if (item['assetId'] case final String id when id.isNotEmpty)
      (id: id, width: item['width'] as int?, height: item['height'] as int?),
];

class CaptureCardImages extends StatelessWidget {
  const CaptureCardImages({
    super.key,
    required this.assets,
    required this.load,
    required this.label,
    this.peek,
    this.fallbackRatio = 4 / 3,
  });

  final List<CaptureImageAsset> assets;
  final CaptureImageLoader load;
  final CaptureImagePeek? peek;
  final String label;
  final double fallbackRatio;

  @override
  Widget build(BuildContext context) {
    if (assets.isEmpty) return const SizedBox.shrink();
    final visible = assets.take(4).toList();
    final kb = context.kb;
    Widget cell(int index, double ratio) => AspectRatio(
      aspectRatio: ratio,
      child: Stack(
        fit: StackFit.expand,
        children: [
          CaptureImageThumbnail(
            bytes: load(visible[index].id),
            initialBytes: peek?.call(visible[index].id),
            label: visible.length == 1 ? label : '$label (${index + 1})',
          ),
          if (index == 3 && assets.length > 4)
            ColoredBox(
              color: kb.floatBg.withValues(alpha: 0.72),
              child: Center(
                child: Text(
                  '+${assets.length - 4}',
                  style: kb.uiTextStyle(
                    fontSize: 15,
                    fontWeight: FontWeight.w600,
                    color: kb.floatFg,
                  ),
                ),
              ),
            ),
        ],
      ),
    );

    final first = visible.first;
    final width = first.width ?? 0, height = first.height ?? 0;
    final ratio = width > 0 && height > 0
        ? (width / height).clamp(.55, 2.2).toDouble()
        : fallbackRatio;
    final firstPair = visible.length == 3 ? 1 : 0;
    return ClipRRect(
      borderRadius: kb.borderRadiusRibbon,
      child: DecoratedBox(
        decoration: BoxDecoration(color: kb.well),
        child: visible.length == 1
            ? cell(0, ratio)
            : Column(
                children: [
                  if (firstPair == 1) ...[
                    cell(0, 16 / 9),
                    const SizedBox(height: 2),
                  ],
                  for (var i = firstPair; i + 1 < visible.length; i += 2) ...[
                    if (i > firstPair) const SizedBox(height: 2),
                    Row(
                      children: [
                        Expanded(child: cell(i, 4 / 3)),
                        const SizedBox(width: 2),
                        Expanded(child: cell(i + 1, 4 / 3)),
                      ],
                    ),
                  ],
                ],
              ),
      ),
    );
  }
}

class CaptureImageThumbnail extends StatelessWidget {
  const CaptureImageThumbnail({
    super.key,
    required this.bytes,
    required this.label,
    this.initialBytes,
  });

  final Future<Uint8List> bytes;
  final Uint8List? initialBytes;
  final String label;

  Widget _buildImage(
    BuildContext context,
    Uint8List data,
    Widget placeholder,
  ) => LayoutBuilder(
    builder: (context, constraints) => Image.memory(
      data,
      width: double.infinity,
      height: double.infinity,
      fit: BoxFit.cover,
      gaplessPlayback: true,
      semanticLabel: label,
      cacheWidth: _thumbnailCacheWidth(
        constraints.maxWidth,
        MediaQuery.devicePixelRatioOf(context),
      ),
      errorBuilder: (_, _, _) => placeholder,
    ),
  );

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final placeholder = ColoredBox(
      color: kb.well,
      child: Center(child: Icon(LucideIcons.image, size: 18, color: kb.ink3)),
    );
    if (initialBytes case final cached?) {
      return _buildImage(context, cached, placeholder);
    }
    return FutureBuilder<Uint8List>(
      future: bytes,
      builder: (context, snapshot) {
        final data = snapshot.data;
        if (data == null || snapshot.connectionState != ConnectionState.done) {
          return placeholder;
        }
        return _buildImage(context, data, placeholder);
      },
    );
  }
}

/// Each mounted preview has its own Hero, even when two attachments refer
/// to the same private asset. The flight reuses the already loaded bytes.
class CaptureImageLink extends StatefulWidget {
  const CaptureImageLink({
    super.key,
    required this.bytes,
    required this.label,
    required this.asset,
    required this.child,
  });

  final Uint8List bytes;
  final String label;
  final CaptureImageAsset asset;
  final Widget child;

  @override
  State<CaptureImageLink> createState() => _CaptureImageLinkState();
}

class _CaptureImageLinkState extends State<CaptureImageLink> {
  final _tag = Object();

  void _open() {
    final navigator = Navigator.of(context, rootNavigator: true);
    final themes = InheritedTheme.capture(from: context, to: navigator.context);
    final duration = KbMotion.resolve(context, KbMotion.sharedElement);
    final viewer = CaptureImageViewer(
      bytes: widget.bytes,
      label: widget.label,
      asset: widget.asset,
      heroTag: _tag,
    );
    unawaited(
      navigator.push<void>(
        _ImageRoute(
          transitionDuration: duration,
          reverseTransitionDuration: duration,
          barrierColor: context.kb.scrim,
          barrierLabel: MaterialLocalizations.of(context)
              .modalBarrierDismissLabel,
          pageBuilder: (_, _, _) => themes.wrap(SafeArea(child: viewer)),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) => Tooltip(
    message: '放大查看图片',
    child: MouseRegion(
      cursor: SystemMouseCursors.zoomIn,
      child: GestureDetector(
        onTap: _open,
        child: _imageHero(
          tag: _tag,
          child: ClipRRect(
            borderRadius: context.kb.borderRadiusRibbon,
            child: widget.child,
          ),
        ),
      ),
    ),
  );
}

// Heroes need a PageRoute on both sides. Fade only the dialog chrome;
// the image itself is moved by the navigator, including a mid-flight pop.
class _ImageRoute extends PageRouteBuilder<void> {
  _ImageRoute({
    required super.pageBuilder,
    required super.transitionDuration,
    required super.reverseTransitionDuration,
    required super.barrierColor,
    required super.barrierLabel,
  }) : super(
         opaque: false,
         fullscreenDialog: true,
         allowSnapshotting: false,
         barrierDismissible: true,
       );

  @override
  Widget buildTransitions(
    BuildContext context,
    Animation<double> animation,
    Animation<double> secondaryAnimation,
    Widget child,
  ) {
    if (KbMotion.isReduced(context) && controller?.isAnimating == true) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (navigator != null && controller?.isAnimating == true) {
          controller!.value = controller!.status == AnimationStatus.reverse
              ? 0
              : 1;
        }
      });
    }
    return FadeTransition(opacity: animation, child: child);
  }
}

Widget _imageHero({required Object tag, required Widget child}) => Hero(
  tag: tag,
  curve: KbMotion.curve,
  createRectTween: (begin, end) => RectTween(begin: begin, end: end),
  child: child,
);

class CaptureImageViewer extends StatefulWidget {
  const CaptureImageViewer({
    super.key,
    required this.bytes,
    required this.label,
    required this.asset,
    this.heroTag,
  });

  final Object? heroTag;
  final Uint8List bytes;
  final String label;
  final CaptureImageAsset asset;

  @override
  State<CaptureImageViewer> createState() => _CaptureImageViewerState();
}

class _CaptureImageViewerState extends State<CaptureImageViewer> {
  final _transform = TransformationController();
  late final Future<Size> _dimensions = _imageDimensions();

  Size? get _knownSize {
    final width = widget.asset.width ?? 0, height = widget.asset.height ?? 0;
    if (width > 0 && height > 0) {
      return Size(width.toDouble(), height.toDouble());
    }
    return null;
  }

  Future<Size> _imageDimensions() async {
    if (_knownSize case final size?) return size;
    final buffer = await ui.ImmutableBuffer.fromUint8List(widget.bytes);
    try {
      final image = await ui.ImageDescriptor.encoded(buffer);
      try {
        return Size(image.width.toDouble(), image.height.toDouble());
      } finally {
        image.dispose();
      }
    } finally {
      buffer.dispose();
    }
  }

  @override
  void dispose() {
    _transform.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Dialog(
      backgroundColor: kb.floatBg,
      insetPadding: const EdgeInsets.all(24),
      clipBehavior: Clip.antiAlias,
      shape: RoundedRectangleBorder(
        borderRadius: kb.borderRadiusHeroPanel,
        side: BorderSide(color: kb.rimFlat, width: 0.5),
      ),
      child: SizedBox.expand(
        child: FutureBuilder<Size>(
          // HeroController matches destinations on the first layout.
          initialData: _knownSize,
          future: _dimensions,
          builder: (context, snapshot) {
            if (snapshot.data case final Size size) {
              return LayoutBuilder(
                builder: (context, constraints) =>
                    _viewer(size, constraints.biggest),
              );
            }
            return Center(
              child: snapshot.hasError
                  ? TextButton(
                      onPressed: () => Navigator.pop(context),
                      child: Text(
                        '无法查看原图，关闭',
                        style: kb.uiTextStyle(color: kb.floatFg),
                      ),
                    )
                  : KbLoadingStatus(
                      '正在打开原图…',
                      style: kb.uiTextStyle(fontSize: 13, color: kb.floatFg),
                    ),
            );
          },
        ),
      ),
    );
  }

  Widget _viewer(Size natural, Size window) {
    const toolbarHeight = 46.0;
    final kb = context.kb;
    final area = Size(window.width, math.max(1, window.height - toolbarHeight));
    final fit = math.min(
      1.0,
      math.min(area.width / natural.width, area.height / natural.height),
    );
    double zoom() => fit * _transform.value.getMaxScaleOnAxis();

    void setZoom(double target) {
      final scale = target.clamp(.1, 5.0) / fit;
      final center = area.center(Offset.zero);
      _transform.value = Matrix4.identity()
        ..translateByDouble(
          center.dx * (1 - scale),
          center.dy * (1 - scale),
          0,
          1,
        )
        ..scaleByDouble(scale, scale, scale, 1);
    }

    void zoomIn() => setZoom(zoom() + .25);
    void zoomOut() => setZoom(zoom() - .25);
    void fitWindow() => _transform.value = Matrix4.identity();
    void originalSize() => setZoom(1);

    final image = Image.memory(
      widget.bytes,
      width: natural.width * fit,
      height: natural.height * fit,
      fit: BoxFit.contain,
      gaplessPlayback: true,
      semanticLabel: widget.label,
    );
    return CallbackShortcuts(
      bindings: {
        const SingleActivator(LogicalKeyboardKey.equal): zoomIn,
        const SingleActivator(LogicalKeyboardKey.equal, shift: true): zoomIn,
        const SingleActivator(LogicalKeyboardKey.add): zoomIn,
        const SingleActivator(LogicalKeyboardKey.numpadAdd): zoomIn,
        const SingleActivator(LogicalKeyboardKey.minus): zoomOut,
        const SingleActivator(LogicalKeyboardKey.numpadSubtract): zoomOut,
        const SingleActivator(LogicalKeyboardKey.digit0): fitWindow,
        const SingleActivator(LogicalKeyboardKey.digit1): originalSize,
        const SingleActivator(LogicalKeyboardKey.escape): () =>
            Navigator.pop(context),
      },
      child: Focus(
        autofocus: true,
        child: Column(
          children: [
            Container(
              height: toolbarHeight,
              padding: const EdgeInsets.symmetric(horizontal: 12),
              decoration: BoxDecoration(
                color: kb.floatBg,
                border: Border(
                  bottom: BorderSide(color: kb.floatFg.withValues(alpha: 0.14)),
                ),
              ),
              child: ValueListenableBuilder<Matrix4>(
                valueListenable: _transform,
                builder: (context, _, _) => Row(
                  children: [
                    Expanded(
                      child: Text(
                        widget.label,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: kb.uiTextStyle(
                          fontSize: 13,
                          fontWeight: FontWeight.w500,
                          color: kb.floatFg,
                        ),
                      ),
                    ),
                    IconButton(
                      tooltip: '缩小',
                      onPressed: zoom() <= .1 ? null : zoomOut,
                      icon: Icon(
                        LucideIcons.zoomOut,
                        size: 16,
                        color: kb.floatFg,
                      ),
                    ),
                    Text(
                      '${(zoom() * 100).round()}%',
                      semanticsLabel: '缩放比例 ${(zoom() * 100).round()}%',
                      style: kb.tabularTextStyle(
                        fontSize: 12,
                        color: kb.floatFg.withValues(alpha: 0.72),
                      ),
                    ),
                    IconButton(
                      tooltip: '放大',
                      onPressed: zoom() >= 5 ? null : zoomIn,
                      icon: Icon(
                        LucideIcons.zoomIn,
                        size: 16,
                        color: kb.floatFg,
                      ),
                    ),
                    IconButton(
                      tooltip: '适应窗口',
                      onPressed: fitWindow,
                      icon: Icon(
                        LucideIcons.maximize2,
                        size: 15,
                        color: kb.floatFg,
                      ),
                    ),
                    IconButton(
                      tooltip: '原始大小',
                      onPressed: originalSize,
                      icon: Icon(
                        LucideIcons.rotateCcw,
                        size: 15,
                        color: kb.floatFg,
                      ),
                    ),
                    IconButton(
                      tooltip: '关闭原图',
                      onPressed: () => Navigator.pop(context),
                      icon: Icon(LucideIcons.x, size: 16, color: kb.floatFg),
                    ),
                  ],
                ),
              ),
            ),
            Expanded(
              child: ColoredBox(
                color: kb.floatBg,
                child: InteractiveViewer(
                  transformationController: _transform,
                  boundaryMargin: const EdgeInsets.all(double.infinity),
                  minScale: math.min(1, .1 / fit),
                  maxScale: 5 / fit,
                  trackpadScrollCausesScale: true,
                  child: SizedBox.expand(
                    child: Center(
                      child: widget.heroTag == null
                          ? image
                          : _imageHero(tag: widget.heroTag!, child: image),
                    ),
                  ),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
