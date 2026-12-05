import 'dart:async';

import 'package:desktop_drop/desktop_drop.dart';
import 'package:flutter/foundation.dart'
    show defaultTargetPlatform, TargetPlatform;
import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../data/api_client.dart';
import '../../data/asset_service.dart';
import '../../ui/core/ui_core.dart';
import '../agent/agent_workspace_cache.dart';
import 'blog_cover_input.dart';
import 'blog_pending_writes.dart';

class BlogPostCover extends StatefulWidget {
  const BlogPostCover({
    super.key,
    required this.api,
    required this.assetId,
    required this.localBytes,
    required this.editable,
    required this.busy,
    required this.error,
    required this.onImport,
    required this.onRetry,
    required this.onDiscardUpload,
    required this.onRemove,
  });

  final ApiClient api;
  final String? assetId, error;
  final Uint8List? localBytes;
  final bool editable, busy;
  final void Function(Future<BlogImageUpload?> Function()) onImport;
  final VoidCallback? onRetry;
  final VoidCallback onRemove, onDiscardUpload;

  @override
  State<BlogPostCover> createState() => _BlogPostCoverState();
}

class _BlogPostCoverState extends State<BlogPostCover> {
  final _focus = FocusNode();
  bool _dragging = false;
  Uint8List? _loadedBytes;
  bool _loading = false;
  bool _failed = false;
  int _request = 0;

  bool get _mac => defaultTargetPlatform == TargetPlatform.macOS;
  bool get _desktop =>
      _mac ||
      defaultTargetPlatform == TargetPlatform.windows ||
      defaultTargetPlatform == TargetPlatform.linux;
  bool get _canPaste => _mac || defaultTargetPlatform == TargetPlatform.android;

  @override
  void initState() {
    super.initState();
    _syncPreview(notify: false);
  }

  void _syncPreview({bool bypassCache = false, bool notify = true}) {
    final id = widget.assetId;
    final req = ++_request;
    if (id == null || widget.localBytes != null) {
      _loadedBytes = null;
      _loading = false;
      _failed = false;
      if (notify && mounted) setState(() {});
      return;
    }
    final cache = AgentAssetMemoryCache.forApi(widget.api);
    if (!bypassCache) {
      final cached = cache.get(id);
      if (cached != null) {
        _loadedBytes = cached;
        _loading = false;
        _failed = false;
        if (notify && mounted) setState(() {});
        return;
      }
    } else {
      cache.removeAsset(id);
    }
    _loadedBytes = null;
    _loading = true;
    _failed = false;
    if (notify && mounted) setState(() {});
    final epoch = cache.epoch;
    final api = widget.api;
    unawaited(
      AssetService(api)
          .read(id)
          .then(
            (bytes) {
              cache.put(id, bytes, expectedEpoch: epoch);
              if (!mounted ||
                  req != _request ||
                  widget.api != api ||
                  widget.assetId != id) {
                return;
              }
              setState(() {
                _loadedBytes = bytes;
                _loading = false;
                _failed = false;
              });
            },
            onError: (Object _, StackTrace _) {
              if (!mounted ||
                  req != _request ||
                  widget.api != api ||
                  widget.assetId != id) {
                return;
              }
              setState(() {
                _loading = false;
                _failed = true;
              });
            },
          ),
    );
  }

  @override
  void didUpdateWidget(BlogPostCover oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.assetId != oldWidget.assetId ||
        widget.api != oldWidget.api ||
        widget.localBytes != oldWidget.localBytes) {
      _syncPreview(notify: false);
    }
    if (!widget.editable) _dragging = false;
  }

  @override
  void dispose() {
    _request++;
    _focus.dispose();
    super.dispose();
  }

  Widget _picture(Uint8List bytes) => Image(
    image: ResizeImage(
      MemoryImage(bytes),
      width: 1280,
      height: 504,
      policy: ResizeImagePolicy.fit,
    ),
    key: const ValueKey('blog-cover-image'),
    semanticLabel: '文章封面预览',
    fit: BoxFit.contain,
    gaplessPlayback: true,
    errorBuilder: (context, error, stack) =>
        const Center(child: Text('此设备无法预览这张图片。')),
  );

  Widget _previewBody(BuildContext context) {
    final kb = context.kb;
    if (widget.assetId == null) {
      return Center(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(LucideIcons.image, size: 23, color: kb.fgMuted),
            const SizedBox(height: 6),
            Text(
              _desktop ? '拖入一张封面图片' : '尚未添加封面',
              style: kb.uiTextStyle(fontSize: 13, color: kb.fgMuted),
            ),
          ],
        ),
      );
    }
    if (widget.localBytes case final bytes?) return _picture(bytes);
    if (_loadedBytes case final bytes?) return _picture(bytes);
    if (_failed) {
      return Center(
        child: ShadButton.ghost(
          onPressed: () => _syncPreview(bypassCache: true),
          child: const Text('封面读取失败，重试预览'),
        ),
      );
    }
    if (_loading) {
      return const Center(child: KbSpinner(size: 24, label: '正在读取封面'));
    }
    return const SizedBox.shrink();
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final ready = widget.editable && !widget.busy;
    Widget content = Focus(
      focusNode: _focus,
      onFocusChange: (_) => setState(() {}),
      onKeyEvent: (_, event) {
        final keys = HardwareKeyboard.instance;
        if (!ready ||
            !_canPaste ||
            event is! KeyDownEvent ||
            event.logicalKey != LogicalKeyboardKey.keyV ||
            !(keys.isMetaPressed || keys.isControlPressed) ||
            keys.isAltPressed ||
            keys.isShiftPressed) {
          return KeyEventResult.ignored;
        }
        widget.onImport(pasteBlogCover);
        return KeyEventResult.handled;
      },
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          GestureDetector(
            key: const ValueKey('blog-cover-area'),
            behavior: HitTestBehavior.opaque,
            onTap: ready ? _focus.requestFocus : null,
            child: Container(
              height: widget.assetId == null ? 92 : 168,
              clipBehavior: Clip.antiAlias,
              decoration: BoxDecoration(
                color: _dragging
                    ? kb.accentSoft
                    : kb.well.withValues(alpha: 0.45),
                border: Border.all(
                  color: _dragging || _focus.hasFocus ? kb.amber : kb.hairline,
                  width: _dragging || _focus.hasFocus ? 1.2 : 0.5,
                ),
                borderRadius: kb.borderRadiusTile,
              ),
              child: _previewBody(context),
            ),
          ),
          const SizedBox(height: 8),
          Wrap(
            spacing: 6,
            runSpacing: 4,
            children: [
              ShadButton.outline(
                size: ShadButtonSize.sm,
                enabled: ready,
                onPressed: ready ? () => widget.onImport(pickBlogCover) : null,
                leading: const Icon(LucideIcons.folderOpen, size: 14),
                child: Text(widget.assetId == null ? '选择图片' : '更换图片'),
              ),
              if (_canPaste)
                ShadButton.outline(
                  size: ShadButtonSize.sm,
                  enabled: ready,
                  onPressed: ready
                      ? () => widget.onImport(pasteBlogCover)
                      : null,
                  leading: const Icon(LucideIcons.clipboard, size: 14),
                  child: const Text('粘贴图片'),
                ),
              if (widget.assetId != null)
                ShadButton.ghost(
                  size: ShadButtonSize.sm,
                  enabled: ready,
                  onPressed: ready ? widget.onRemove : null,
                  child: const Text('移除封面'),
                ),
            ],
          ),
          const SizedBox(height: 4),
          Text(
            _mac
                ? 'PNG、JPEG、WebP、GIF、AVIF，最大 6 MiB。可粘贴 Finder 文件路径，或在选图窗口按 ⌘⇧G 输入路径。'
                : 'PNG、JPEG、WebP、GIF、AVIF，最大 6 MiB。',
            style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted),
          ),
          if (widget.busy) const KbLoadingStatus('正在导入封面…'),
          if (widget.error case final message?) ...[
            Text(
              message,
              style: kb.uiTextStyle(fontSize: 12, color: kb.danger),
            ),
            if (widget.onRetry != null)
              Wrap(
                spacing: 6,
                runSpacing: 4,
                children: [
                  ShadButton.outline(
                    size: ShadButtonSize.sm,
                    enabled: !widget.busy,
                    onPressed: widget.busy ? null : widget.onRetry,
                    child: const Text('重试上传'),
                  ),
                  ShadButton.ghost(
                    size: ShadButtonSize.sm,
                    enabled: !widget.busy,
                    onPressed: widget.busy ? null : widget.onDiscardUpload,
                    child: Text(widget.assetId == null ? '放弃本次上传' : '保留原封面'),
                  ),
                ],
              ),
          ],
        ],
      ),
    );
    if (_desktop) {
      content = DropTarget(
        enable: ready,
        onDragEntered: (_) => setState(() => _dragging = true),
        onDragExited: (_) => setState(() => _dragging = false),
        onDragDone: (event) {
          setState(() => _dragging = false);
          if (ready) widget.onImport(() => dropBlogCover(event.files));
        },
        child: content,
      );
    }
    return SettingsGroup(
      title: '文章封面',
      children: [Padding(padding: const EdgeInsets.all(14), child: content)],
    );
  }
}
