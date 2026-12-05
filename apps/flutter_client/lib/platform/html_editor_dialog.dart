import 'dart:convert';
import 'dart:math' as math;

import 'package:desktop_drop/desktop_drop.dart';
import 'package:file_selector/file_selector.dart';
import 'package:flutter/foundation.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../app/responsive_layout.dart';
import '../app/workspace_theme.dart';
import '../data/asset_service.dart';
import '../ui/core/ui_core.dart';
import 'html_author_session.dart';
import 'html_editor_body.dart';

export 'html_author_session.dart'
    show HtmlAuthorSession, HtmlCommitRejected, htmlAuthorLimit;

/// Returns complete htmlEmbed attributes. The caller owns document/session checks.
class HtmlEditorDialog extends StatefulWidget {
  const HtmlEditorDialog({
    super.key,
    required this.assets,
    this.initialAttributes,
    this.initialSource,
    this.initialFilename,
    this.onSubmit,
    this.isCurrent,
  });

  final AssetService assets;
  final Map<String, dynamic>? initialAttributes;
  final Uint8List? initialSource;
  final String? initialFilename;
  final Future<void> Function(Map<String, dynamic>)? onSubmit;
  final bool Function()? isCurrent;

  @override
  State<HtmlEditorDialog> createState() => _HtmlEditorDialogState();
}

class _HtmlEditorDialogState extends State<HtmlEditorDialog> {
  late final HtmlAuthorSession session;
  late final TextEditingController source, title, caption, height;
  bool loading = false,
      saving = false,
      dragging = false,
      externalResources = true;
  String? error, previewSource;
  bool previewExternal = false;
  bool titleEdited = false;
  int previewRevision = 0;
  Map<String, dynamic>? pendingSubmission;
  bool get locked => saving || pendingSubmission != null;
  bool get current => widget.isCurrent?.call() ?? true;

  @override
  void initState() {
    super.initState();
    final attrs = widget.initialAttributes;
    titleEdited = attrs != null;
    final name = widget.initialFilename?.split(RegExp(r'[/\\]')).last;
    session = HtmlAuthorSession(
      assets: widget.assets,
      initialAttributes: attrs,
      initialFilename: name,
    );
    source = TextEditingController();
    final base =
        (attrs?['title'] as String?) ??
        (name == null
            ? 'HTML 内容'
            : name.replaceFirst(RegExp(r'\.html?$', caseSensitive: false), ''));
    title = TextEditingController(text: kbNonEmptyString(base) ?? 'HTML 内容');
    caption = TextEditingController(text: attrs?['caption'] as String? ?? '');
    height = TextEditingController(text: '${attrs?['height'] ?? 420}');
    externalResources = attrs?['externalResources'] as bool? ?? true;
    if (widget.initialSource != null) {
      try {
        if (attrs == null) {
          session.setSource(widget.initialSource!, name ?? 'embed.html');
        } else {
          session.loadOriginal(widget.initialSource!);
        }
        source.text = session.source ?? '';
        if (!titleEdited) {
          title.text = suggestHtmlTitle(source.text, session.filename);
        }
      } catch (e) {
        error = '$e';
      }
    } else if (attrs?['assetId'] is String) {
      _loadOriginal(attrs!['assetId'] as String);
    }
  }

  @override
  void dispose() {
    source.dispose();
    title.dispose();
    caption.dispose();
    height.dispose();
    super.dispose();
  }

  Future<void> _loadOriginal(String id) async {
    if (!current) {
      error = '编辑会话已变化，请重新打开。';
      return;
    }
    loading = true;
    try {
      final bytes = await widget.assets.readWithLimit(id, htmlAuthorLimit);
      if (!mounted || !current) return;
      session.loadOriginal(bytes);
      source.text = session.source ?? '';
    } catch (e) {
      if (mounted) error = '无法读取原 HTML；可重试或仅修改元数据：$e';
    } finally {
      if (mounted) setState(() => loading = false);
    }
  }

  Future<void> _pickFile() async {
    final file = await openFile(
      acceptedTypeGroups: [
        const XTypeGroup(label: 'HTML', extensions: ['html', 'htm']),
      ],
    );
    if (file != null && mounted) {
      await _acceptFile(file);
    }
  }

  Future<void> _acceptFile(XFile file) async {
    if (locked || loading || !current) return;
    setState(() {
      loading = true;
      error = null;
    });
    try {
      final size = await file.length();
      if (size <= 0 || size > htmlAuthorLimit) {
        throw const FormatException('HTML 必须为非空 UTF-8，且不超过 5 MiB。');
      }
      final bytes = await file.readAsBytes();
      if (!mounted || !current) return;
      session.setSource(bytes, file.name);
      source.text = session.source!;
      if (!titleEdited) {
        title.text = suggestHtmlTitle(source.text, session.filename);
      }
      setState(() {
        previewSource = null;
        error = null;
      });
    } catch (e) {
      if (mounted) setState(() => error = '$e');
    } finally {
      if (mounted) setState(() => loading = false);
    }
  }

  Future<void> _drop(DropDoneDetails details) async {
    if (locked || loading) return;
    setState(() => dragging = false);
    if (details.files.length != 1 || details.files.first is DropItemDirectory) {
      setState(() => error = '请拖入一个 HTML 文件。');
      return;
    }
    final file = details.files.first, bookmark = file.extraAppleBookmark;
    var accessed = false;
    try {
      if (bookmark != null && bookmark.isNotEmpty) {
        accessed = await DesktopDrop.instance
            .startAccessingSecurityScopedResource(bookmark: bookmark);
        if (!accessed) throw StateError('无法访问拖入的文件。');
      }
      await _acceptFile(file);
    } catch (e) {
      if (mounted) setState(() => error = '$e');
    } finally {
      if (accessed && bookmark != null) {
        try {
          await DesktopDrop.instance.stopAccessingSecurityScopedResource(
            bookmark: bookmark,
          );
        } catch (_) {}
      }
    }
  }

  Future<void> _submit() async {
    if (saving || loading) return;
    setState(() {
      saving = true;
      error = null;
    });
    try {
      if (!current) throw StateError('编辑会话已变化，请重新打开。');
      if (pendingSubmission == null) _normalizeSourceAndTitle();
      final metadata =
          pendingSubmission ??
          await session.save(
            title: title.text,
            caption: caption.text,
            height: int.tryParse(height.text.trim()) ?? 0,
            externalResources: externalResources,
            isCurrent: widget.isCurrent,
          );
      if (!mounted || !current) throw StateError('编辑会话已变化，请重新打开。');
      if (widget.onSubmit != null) {
        pendingSubmission = Map<String, dynamic>.from(metadata);
        await widget.onSubmit!(Map<String, dynamic>.from(pendingSubmission!));
        if (!mounted || !current) throw StateError('编辑会话已变化，请重新打开。');
      }
      if (!mounted) return;
      setState(() {
        saving = false;
        pendingSubmission = null;
      });
      await WidgetsBinding.instance.endOfFrame;
      if (mounted && current) Navigator.of(context).pop(metadata);
    } catch (e) {
      if (mounted) {
        setState(() {
          if (e is HtmlCommitRejected) {
            pendingSubmission = null;
            error = e.message;
          } else {
            error = pendingSubmission == null
                ? '保存失败，请重试：$e'
                : '提交结果未确认，请重试同一次操作：$e';
          }
        });
      }
    } finally {
      if (mounted && saving) setState(() => saving = false);
    }
  }

  Future<void> _abandon() async {
    final confirmed = await showKbDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('放弃并关闭？'),
        content: const Text('上次提交的结果可能未知，关闭后无法在此继续重试。请先检查是否已创建内容。'),
        actions: [
          ShadButton.ghost(
            size: ShadButtonSize.sm,
            onPressed: () => Navigator.pop(context, false),
            child: const Text('继续重试'),
          ),
          ShadButton.destructive(
            size: ShadButtonSize.sm,
            onPressed: () => Navigator.pop(context, true),
            child: const Text('放弃并关闭'),
          ),
        ],
      ),
    );
    if (confirmed == true && mounted) {
      setState(() => pendingSubmission = null);
      await WidgetsBinding.instance.endOfFrame;
      if (mounted) Navigator.of(context).pop();
    }
  }

  void _preview() {
    try {
      final value = _normalizeSourceAndTitle();
      final bytes = utf8.encode(value);
      if (value.trim().isEmpty ||
          value.contains('\u0000') ||
          bytes.length > htmlAuthorLimit) {
        throw const FormatException('HTML 必须为非空 UTF-8，且不超过 5 MiB。');
      }
      setState(() {
        previewSource = value;
        previewExternal = externalResources;
        previewRevision++;
        error = null;
      });
    } catch (e) {
      setState(() => error = '$e');
    }
  }

  String _normalizeSourceAndTitle() {
    final value = widget.initialAttributes != null && !session.hasSourceChanges
        ? source.text
        : unwrapHtmlSource(source.text);
    if (source.text != value) {
      source.text = value;
      session.setText(value);
    }
    if (!titleEdited || title.text.trim().isEmpty) {
      title.text = suggestHtmlTitle(value, session.filename);
    }
    return value;
  }

  void _handleClose() {
    if (pendingSubmission != null) {
      _abandon();
    } else {
      Navigator.of(context).pop();
    }
  }

  Widget _buildBody(bool compact) => HtmlEditorBody(
    compact: compact,
    filename: session.filename,
    loading: loading,
    locked: locked,
    dragging: dragging,
    externalResources: externalResources,
    error: error,
    canRetryOriginal:
        error != null &&
        widget.initialAttributes?['assetId'] is String &&
        source.text.isEmpty &&
        !loading,
    sourceController: source,
    titleController: title,
    captionController: caption,
    heightController: height,
    previewSource: previewSource,
    previewExternal: previewExternal,
    previewRevision: previewRevision,
    excludedOrigin: widget.assets.api.origin,
    onPickFile: locked || loading ? null : _pickFile,
    onRetryLoadOriginal: locked
        ? null
        : () => _loadOriginal(widget.initialAttributes!['assetId'] as String),
    onTitleChanged: (_) => titleEdited = true,
    onExternalResourcesChanged: locked
        ? null
        : (value) => setState(() => externalResources = value),
    onDragEntered: (_) => setState(() => dragging = true),
    onDragExited: (_) => setState(() => dragging = false),
    onDragDone: _drop,
    onSourceChanged: (value) => session.setText(value),
  );

  List<Widget> _buildActions() => buildHtmlEditorActions(
    saving: saving,
    locked: locked,
    loading: loading,
    hasPendingSubmission: pendingSubmission != null,
    onCancel: _handleClose,
    onPreview: _preview,
    onSubmit: _submit,
  );

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final viewport = MediaQuery.sizeOf(context);
    final compact = isCompactViewport(context);
    final dialogTitle = widget.initialAttributes == null
        ? '添加 HTML'
        : '编辑 HTML';
    if (compact) {
      return ensureKbShadTheme(
        context,
        child: PopScope<Map<String, dynamic>>(
          canPop: !locked,
          child: Dialog.fullscreen(
            backgroundColor: kb.canvas,
            child: SafeArea(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Container(
                    height: 48,
                    padding: const EdgeInsets.symmetric(horizontal: 12),
                    decoration: BoxDecoration(
                      color: kb.readingSurfaceSolid,
                      border: Border(
                        bottom: BorderSide(color: kb.hairline, width: 0.5),
                      ),
                    ),
                    child: Row(
                      children: [
                        Expanded(
                          child: Text(
                            dialogTitle,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: kb.uiTextStyle(
                              fontSize: 15,
                              fontWeight: FontWeight.w600,
                              color: kb.fg,
                            ),
                          ),
                        ),
                        ShadButton.ghost(
                          size: ShadButtonSize.sm,
                          width: 32,
                          height: 32,
                          padding: EdgeInsets.zero,
                          onPressed: saving ? null : _handleClose,
                          child: Icon(
                            LucideIcons.x,
                            size: 16,
                            color: kb.fgMuted,
                          ),
                        ),
                      ],
                    ),
                  ),
                  Expanded(child: _buildBody(true)),
                  Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 16,
                      vertical: 10,
                    ),
                    decoration: BoxDecoration(
                      color: kb.readingSurfaceSolid,
                      border: Border(
                        top: BorderSide(color: kb.hairline, width: 0.5),
                      ),
                    ),
                    child: Wrap(
                      spacing: 8,
                      runSpacing: 6,
                      alignment: WrapAlignment.end,
                      children: _buildActions(),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      );
    }
    final maxWidth = math.min(math.max(0.0, viewport.width - 24), 900.0);
    final maxHeight = math.min(math.max(0.0, viewport.height * 0.65), 650.0);
    return ensureKbShadTheme(
      context,
      child: PopScope<Map<String, dynamic>>(
        canPop: !locked,
        child: AlertDialog(
          title: Text(dialogTitle),
          content: ConstrainedBox(
            constraints: BoxConstraints(
              maxWidth: maxWidth,
              maxHeight: maxHeight,
            ),
            child: SizedBox(
              width: maxWidth,
              height: maxHeight,
              child: _buildBody(false),
            ),
          ),
          actions: _buildActions(),
        ),
      ),
    );
  }
}
