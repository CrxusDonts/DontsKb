import 'dart:collection';

// Shares Flutter Material primitives with workspace widgets.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../../ui/core/ui_core.dart';

class MermaidRenderResult {
  const MermaidRenderResult({
    required this.bytes,
    required this.width,
    required this.height,
  });

  final Uint8List bytes;
  final int width;
  final int height;
}

/// Bridges Dart widgets to the headless offline native Mermaid PNG rasterizer.
class MermaidDiagramService {
  MermaidDiagramService._();

  static const MethodChannel _channel = MethodChannel('dontskb/mermaid-render');
  static const int _maxCacheEntries = 32;

  static final LinkedHashMap<String, MermaidRenderResult> _cache =
      LinkedHashMap<String, MermaidRenderResult>();
  static final Map<String, Future<MermaidRenderResult?>> _inflight =
      <String, Future<MermaidRenderResult?>>{};

  /// Test hook replacing the platform method channel call in widget tests.
  @visibleForTesting
  static Future<MermaidRenderResult?> Function(
    String source,
    String theme,
    double pixelRatio,
  )?
  renderOverride;

  /// Clears cached diagrams and in-flight entries (primarily for tests).
  @visibleForTesting
  static void clearCache() {
    _cache.clear();
    _inflight.clear();
  }

  static String _cacheKey(String source, String theme) => '$theme\n$source';

  static MermaidRenderResult? getCached(String source, {required bool isDark}) {
    final key = _cacheKey(source, isDark ? 'dark' : 'light');
    final hit = _cache.remove(key);
    if (hit != null) _cache[key] = hit;
    return hit;
  }

  static Future<MermaidRenderResult?> render(
    String source, {
    required bool isDark,
    double pixelRatio = 2.0,
  }) {
    final trimmed = source.trim();
    if (trimmed.isEmpty) return Future<MermaidRenderResult?>.value(null);

    final theme = isDark ? 'dark' : 'light';
    final key = _cacheKey(trimmed, theme);
    final cached = _cache.remove(key);
    if (cached != null) {
      _cache[key] = cached;
      return Future<MermaidRenderResult?>.value(cached);
    }

    final existing = _inflight[key];
    if (existing != null) return existing;

    final future = _invokeRender(trimmed, theme, pixelRatio).then((result) {
      if (result != null && result.bytes.isNotEmpty) {
        _cache.remove(key);
        _cache[key] = result;
        while (_cache.length > _maxCacheEntries) {
          _cache.remove(_cache.keys.first);
        }
      }
      return result;
    });
    _inflight[key] = future;
    future.whenComplete(() => _inflight.remove(key));
    return future;
  }

  static Future<MermaidRenderResult?> _invokeRender(
    String source,
    String theme,
    double pixelRatio,
  ) async {
    final hook = renderOverride;
    if (hook != null) {
      try {
        return await hook(source, theme, pixelRatio);
      } on Exception {
        return null;
      }
    }
    try {
      final raw = await _channel.invokeMapMethod<Object?, Object?>(
        'render',
        <String, Object?>{
          'source': source,
          'theme': theme,
          'pixelRatio': pixelRatio.clamp(1.0, 3.0).toDouble(),
        },
      );
      if (raw == null) return null;
      final bytes = raw['bytes'];
      final width = raw['width'];
      final height = raw['height'];
      if (bytes is! Uint8List ||
          bytes.isEmpty ||
          width is! int ||
          height is! int ||
          width <= 0 ||
          height <= 0) {
        return null;
      }
      return MermaidRenderResult(bytes: bytes, width: width, height: height);
    } on MissingPluginException {
      return null;
    } on PlatformException {
      return null;
    }
  }
}

/// Offline Mermaid diagram viewer with theme-aware caching and fullscreen zoom.
class RichMermaidBlock extends StatefulWidget {
  const RichMermaidBlock({
    super.key,
    required this.source,
    this.streaming = false,
  });

  final String source;
  final bool streaming;

  @override
  State<RichMermaidBlock> createState() => _RichMermaidBlockState();
}

class _RichMermaidBlockState extends State<RichMermaidBlock> {
  MermaidRenderResult? _diagram;
  bool _loading = false;
  bool _failed = false;
  bool? _lastDark;
  double _lastPixelRatio = 2.0;
  int _generation = 0;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final dpr = MediaQuery.maybeDevicePixelRatioOf(context) ?? 2.0;
    final themeChanged = _lastDark != isDark;
    _lastDark = isDark;
    _lastPixelRatio = dpr.clamp(1.0, 3.0).toDouble();
    if (themeChanged) {
      _requestRender();
    }
  }

  @override
  void didUpdateWidget(covariant RichMermaidBlock oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.source != widget.source ||
        oldWidget.streaming != widget.streaming) {
      _requestRender();
    }
  }

  void _requestRender() {
    final isDark =
        _lastDark ?? (Theme.of(context).brightness == Brightness.dark);
    final source = widget.source.trim();
    if (widget.streaming) {
      _generation++;
      if (_loading || _failed) {
        setState(() {
          _loading = false;
          _failed = false;
        });
      }
      return;
    }
    if (source.isEmpty) {
      _generation++;
      setState(() {
        _diagram = null;
        _loading = false;
        _failed = false;
      });
      return;
    }

    final cached = MermaidDiagramService.getCached(source, isDark: isDark);
    if (cached != null) {
      _generation++;
      setState(() {
        _diagram = cached;
        _loading = false;
        _failed = false;
      });
      return;
    }

    final token = ++_generation;
    setState(() {
      _loading = true;
      _failed = false;
    });
    MermaidDiagramService.render(
      source,
      isDark: isDark,
      pixelRatio: _lastPixelRatio,
    ).then((result) {
      if (!mounted || token != _generation) return;
      setState(() {
        _diagram = result;
        _loading = false;
        _failed = result == null;
      });
    });
  }

  void _openFullscreen(MermaidRenderResult diagram) {
    showDialog<void>(
      context: context,
      builder: (dialogContext) => _MermaidZoomDialog(diagram: diagram),
    );
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final isDark = Theme.of(context).brightness == Brightness.dark;
    if (widget.streaming) {
      return _buildStatus(
        context,
        icon: LucideIcons.loaderCircle,
        text: '正在生成 Mermaid 图表…',
        accent: kb.accent,
      );
    }
    if (_loading && _diagram == null) {
      return _buildStatus(
        context,
        icon: LucideIcons.loaderCircle,
        text: '正在绘制 Mermaid 图表…',
        accent: kb.fgMuted,
      );
    }
    if (_diagram != null && !_failed) {
      final diagram = _diagram!;
      return GestureDetector(
        onTap: () => _openFullscreen(diagram),
        child: Container(
          decoration: BoxDecoration(
            color: isDark ? kb.panel : kb.surface,
            borderRadius: kb.borderRadiusControl,
            border: Border.all(color: kb.line),
          ),
          padding: const EdgeInsets.all(10),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              ConstrainedBox(
                constraints: const BoxConstraints(maxHeight: 420),
                child: Center(
                  child: Image.memory(
                    diagram.bytes,
                    fit: BoxFit.contain,
                    gaplessPlayback: true,
                    filterQuality: FilterQuality.medium,
                  ),
                ),
              ),
              const SizedBox(height: 6),
              Row(
                mainAxisAlignment: MainAxisAlignment.end,
                children: <Widget>[
                  Icon(LucideIcons.maximize2, size: 12, color: kb.fgFaint),
                  const SizedBox(width: 4),
                  Text(
                    '点击放大',
                    style: kb.uiTextStyle(fontSize: 11, color: kb.fgFaint),
                  ),
                ],
              ),
            ],
          ),
        ),
      );
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      mainAxisSize: MainAxisSize.min,
      children: <Widget>[
        _buildStatus(
          context,
          icon: LucideIcons.circleAlert,
          text: 'Mermaid 图表暂不可渲染，已显示源码',
          accent: kb.warning,
        ),
        const SizedBox(height: 10),
        SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          child: SelectableText(
            widget.source,
            style: kb.monoTextStyle(fontSize: 13, height: 1.65, color: kb.fg),
          ),
        ),
      ],
    );
  }

  Widget _buildStatus(
    BuildContext context, {
    required IconData icon,
    required String text,
    required Color accent,
  }) {
    final kb = context.kb;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
      decoration: BoxDecoration(
        color: kb.panel,
        borderRadius: kb.borderRadiusControl,
        border: Border.all(color: kb.line),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          Icon(icon, size: 14, color: accent),
          const SizedBox(width: 8),
          Flexible(
            child: Text(
              text,
              style: kb.uiTextStyle(fontSize: 12.5, color: kb.fgMuted),
            ),
          ),
        ],
      ),
    );
  }
}

class _MermaidZoomDialog extends StatelessWidget {
  const _MermaidZoomDialog({required this.diagram});

  final MermaidRenderResult diagram;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final isDark = Theme.of(context).brightness == Brightness.dark;
    return Dialog(
      backgroundColor: isDark ? kb.panel : kb.surface,
      insetPadding: const EdgeInsets.all(16),
      shape: RoundedRectangleBorder(
        borderRadius: kb.borderRadiusSurface,
        side: BorderSide(color: kb.lineStrong),
      ),
      child: SizedBox(
        width: double.infinity,
        height: MediaQuery.sizeOf(context).height * 0.78,
        child: Stack(
          children: <Widget>[
            Positioned.fill(
              child: ClipRRect(
                borderRadius: kb.borderRadiusSurface,
                child: InteractiveViewer(
                  minScale: 0.5,
                  maxScale: 6.0,
                  boundaryMargin: const EdgeInsets.all(64),
                  child: Center(
                    child: Padding(
                      padding: const EdgeInsets.all(16),
                      child: Image.memory(
                        diagram.bytes,
                        fit: BoxFit.contain,
                        filterQuality: FilterQuality.high,
                      ),
                    ),
                  ),
                ),
              ),
            ),
            Positioned(
              top: 10,
              right: 10,
              child: Material(
                color: kb.surface.withValues(alpha: 0.9),
                borderRadius: BorderRadius.circular(999),
                child: IconButton(
                  tooltip: '关闭',
                  icon: Icon(LucideIcons.x, size: 18, color: kb.fg),
                  onPressed: () => Navigator.of(context).pop(),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
