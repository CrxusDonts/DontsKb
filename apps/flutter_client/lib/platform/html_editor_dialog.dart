import 'dart:convert';
import 'dart:math' as math;

import 'package:crypto/crypto.dart';
import 'package:desktop_drop/desktop_drop.dart';
import 'package:file_selector/file_selector.dart';
import 'package:flutter/foundation.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';
import 'package:uuid/uuid.dart';

import '../app/responsive_layout.dart';
import '../app/workspace_theme.dart';
import '../data/asset_service.dart';
import '../ui/core/ui_core.dart';
import 'html_runtime_preview.dart';

const int htmlAuthorLimit = 5 * 1024 * 1024;

String _unwrapHtml(String source) =>
    RegExp(
      r'^\s*(`{3,}|~{3,})(?:html)?[^\S\n]*\n([\s\S]*?)\n\1\s*$',
      caseSensitive: false,
    ).firstMatch(source)?.group(2) ??
    source;

String _suggestTitle(String source, String filename) {
  final raw = RegExp(
    r'<title\b[^>]*>([\s\S]*?)</title\s*>',
    caseSensitive: false,
  ).firstMatch(source)?.group(1);
  final decoded = raw
      ?.replaceAllMapped(
        RegExp(
          r'&(#(?:x[0-9a-f]+|[0-9]+)|amp|quot|apos|lt|gt|nbsp);',
          caseSensitive: false,
        ),
        (match) {
          final entity = match[1]!.toLowerCase();
          final named = const {
            'amp': '&',
            'quot': '"',
            'apos': "'",
            'lt': '<',
            'gt': '>',
            'nbsp': ' ',
          }[entity];
          if (named != null) return named;
          final hexadecimal = entity.startsWith('#x');
          final value = int.tryParse(
            entity.substring(hexadecimal ? 2 : 1),
            radix: hexadecimal ? 16 : 10,
          );
          return value == null ||
                  value <= 0 ||
                  value > 0x10ffff ||
                  (value >= 0xd800 && value <= 0xdfff)
              ? match[0]!
              : String.fromCharCode(value);
        },
      )
      .replaceAll(RegExp(r'\s+'), ' ')
      .trim();
  final fromFile = filename == 'embed.html'
      ? ''
      : filename
            .replaceFirst(RegExp(r'\.html?$', caseSensitive: false), '')
            .trim();
  final title = decoded?.isNotEmpty == true
      ? decoded!
      : fromFile.isEmpty
      ? 'HTML 内容'
      : fromFile;
  if (title.length <= 200) return title;
  final end = title.codeUnitAt(199);
  return title.substring(0, end >= 0xd800 && end <= 0xdbff ? 199 : 200);
}

class HtmlCommitRejected implements Exception {
  const HtmlCommitRejected(this.message);
  final String message;
}

/// Keeps source bytes and upload receipts only for the lifetime of the dialog.
class HtmlAuthorSession {
  HtmlAuthorSession({
    required this.assets,
    Map<String, dynamic>? initialAttributes,
    Uint8List? initialSource,
    String? initialFilename,
    String Function()? operationId,
  }) : original = initialAttributes == null
           ? null
           : Map<String, dynamic>.from(initialAttributes),
       _operationId = operationId ?? const Uuid().v4,
       blockId = initialAttributes?['blockId'] as String? ?? const Uuid().v4(),
       filename =
           initialAttributes?['filename'] as String? ??
           initialFilename ??
           'embed.html' {
    if (initialSource != null) loadOriginal(initialSource);
  }
  final AssetService assets;
  final Map<String, dynamic>? original;
  final String Function() _operationId;
  final String blockId;
  final _operations = <String, String>{};
  final _uploaded = <String, String>{};
  Uint8List? _originalBytes;
  String? source;
  String filename;
  bool _changed = false;

  void loadOriginal(List<int> bytes) {
    final validated = _validateBytes(bytes);
    final decoded = utf8.decode(validated);
    _originalBytes = validated;
    if (!_changed) source = decoded;
  }

  void setSource(List<int> bytes, String name) {
    if (!RegExp(r'\.html?$', caseSensitive: false).hasMatch(name)) {
      throw const FormatException('请选择 .html 或 .htm 文件。');
    }
    final validated = _validateBytes(bytes);
    final decoded = utf8.decode(validated);
    source = decoded;
    filename = name;
    _changed = true;
  }

  void setText(String value) {
    source = value;
    _changed = true;
  }

  Uint8List _validateBytes(List<int> bytes) {
    if (bytes.isEmpty || bytes.length > htmlAuthorLimit) {
      throw const FormatException('HTML 必须为非空 UTF-8，且不超过 5 MiB。');
    }
    final copied = Uint8List.fromList(bytes);
    final String decoded;
    try {
      decoded = utf8.decode(copied);
    } on FormatException {
      throw const FormatException('HTML 文件必须使用有效的 UTF-8 编码。');
    }
    if (decoded.trim().isEmpty || decoded.contains('\u0000')) {
      throw const FormatException('HTML 内容为空或包含无效字符。');
    }
    return copied;
  }

  Future<Map<String, dynamic>> save({
    required String title,
    required String caption,
    required int height,
    required bool externalResources,
    bool Function()? isCurrent,
  }) async {
    bool current() => isCurrent?.call() ?? true;
    if (!current()) throw StateError('编辑会话已变化，请重新打开。');
    final cleanTitle = title.trim();
    if (cleanTitle.isEmpty || cleanTitle.length > 200) {
      throw const FormatException('标题不能为空且最多 200 字符。');
    }
    if (caption.length > 2000) throw const FormatException('说明最多 2000 字符。');
    if (height < 280 || height > 960) {
      throw const FormatException('高度须在 280 到 960 之间。');
    }
    final existingId = original?['assetId'];
    var reuse = existingId is String && existingId.isNotEmpty && !_changed;
    Uint8List? bytes;
    if (_changed || !reuse) {
      bytes = _validateBytes(utf8.encode(source ?? ''));
      if (existingId is String &&
          _originalBytes != null &&
          listEquals(bytes, _originalBytes) &&
          filename == original?['filename']) {
        reuse = true;
      }
    }
    String assetId;
    int size;
    if (reuse) {
      assetId = existingId as String;
      size = original!['size'] as int;
    } else {
      bytes ??= _validateBytes(utf8.encode(source ?? ''));
      final fingerprint = '${sha256.convert(bytes)}\u0000$filename';
      final saved = _uploaded[fingerprint];
      if (saved != null) {
        assetId = saved;
      } else {
        final operation = _operations.putIfAbsent(fingerprint, _operationId);
        final response = await assets.upload(
          filename: filename,
          mimeType: 'text/html',
          bytes: bytes,
          kind: 'attachment',
          operationId: operation,
        );
        if (!current()) throw StateError('编辑会话已变化，请重新打开。');
        assetId = response['id'] as String;
        _uploaded[fingerprint] = assetId;
      }
      size = bytes.length;
    }
    if (!current()) throw StateError('编辑会话已变化，请重新打开。');
    return {
      if (original?.containsKey('blockHeight') == true)
        'blockHeight': original!['blockHeight'],
      if (original?.containsKey('widthPercent') == true)
        'widthPercent': original!['widthPercent'],
      if (original?.containsKey('alignment') == true)
        'alignment': original!['alignment'],
      'blockId': blockId,
      'assetId': assetId,
      'filename': filename,
      'mimeType': 'text/html',
      'size': size,
      'title': cleanTitle,
      'caption': caption.trim().isEmpty ? null : caption.trim(),
      'height': height,
      'externalResources': externalResources,
    };
  }
}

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
    title = TextEditingController(text: base.trim().isEmpty ? 'HTML 内容' : base);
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
          title.text = _suggestTitle(source.text, session.filename);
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
        title.text = _suggestTitle(source.text, session.filename);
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
    final value = widget.initialAttributes != null && !session._changed
        ? source.text
        : _unwrapHtml(source.text);
    if (source.text != value) {
      source.text = value;
      session.setText(value);
    }
    if (!titleEdited || title.text.trim().isEmpty) {
      title.text = _suggestTitle(value, session.filename);
    }
    return value;
  }

  Widget _buildBody(BuildContext context, {required bool compact}) {
    final kb = context.kb;
    final fileControls = Wrap(
      spacing: 8,
      runSpacing: 6,
      crossAxisAlignment: WrapCrossAlignment.center,
      children: [
        ShadButton.outline(
          size: ShadButtonSize.sm,
          onPressed: locked || loading
              ? null
              : () async {
                  final file = await openFile(
                    acceptedTypeGroups: [
                      const XTypeGroup(
                        label: 'HTML',
                        extensions: ['html', 'htm'],
                      ),
                    ],
                  );
                  if (file != null && mounted) {
                    await _acceptFile(file);
                  }
                },
          leading: const Icon(LucideIcons.upload, size: 14),
          child: const Text('选择 HTML 文件'),
        ),
        Text(
          session.filename,
          style: kb.uiTextStyle(fontSize: 12.5, color: kb.fgMuted),
        ),
        if (loading)
          KbLoadingStatus(
            '正在读取…',
            style: kb.uiTextStyle(fontSize: 12.5, color: kb.fgMuted),
          ),
        if (error != null &&
            widget.initialAttributes?['assetId'] is String &&
            source.text.isEmpty &&
            !loading)
          ShadButton.ghost(
            size: ShadButtonSize.sm,
            onPressed: locked
                ? null
                : () => _loadOriginal(
                    widget.initialAttributes!['assetId'] as String,
                  ),
            child: const Text('重试读取'),
          ),
      ],
    );
    final titleField = TextField(
      controller: title,
      readOnly: locked,
      onChanged: (_) => titleEdited = true,
      maxLength: 200,
      decoration: const InputDecoration(labelText: '标题'),
    );
    final captionField = TextField(
      controller: caption,
      readOnly: locked,
      maxLength: 2000,
      decoration: const InputDecoration(labelText: '说明（可选）'),
    );
    final heightField = TextField(
      controller: height,
      readOnly: locked,
      keyboardType: TextInputType.number,
      decoration: const InputDecoration(labelText: '高度（280–960）'),
    );
    final metadataFields = compact
        ? Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              titleField,
              const SizedBox(height: 6),
              captionField,
              const SizedBox(height: 6),
              heightField,
            ],
          )
        : Wrap(
            spacing: 12,
            runSpacing: 8,
            children: [
              SizedBox(width: 260, child: titleField),
              SizedBox(width: 260, child: captionField),
              SizedBox(width: 120, child: heightField),
            ],
          );
    final externalResourcesSwitch = SwitchListTile(
      contentPadding: EdgeInsets.zero,
      title: const Text('加载外部资源'),
      subtitle: const Text('预览仅允许经检查的公共 HTTPS 静态资源，排除知识库 API；关闭后仅使用内嵌资源。'),
      value: externalResources,
      onChanged: locked
          ? null
          : (value) => setState(() => externalResources = value),
    );
    final editor = DropTarget(
      enable: !locked && !loading,
      onDragEntered: (_) => setState(() => dragging = true),
      onDragExited: (_) => setState(() => dragging = false),
      onDragDone: _drop,
      child: Container(
        padding: const EdgeInsets.all(10),
        decoration: BoxDecoration(
          color: dragging ? kb.accentSoft : kb.well.withValues(alpha: 0.55),
          border: Border.all(
            color: dragging ? kb.amber : kb.hairline,
            width: dragging ? 1.0 : 0.5,
          ),
          borderRadius: kb.borderRadiusTile,
        ),
        child: TextField(
          controller: source,
          readOnly: locked || loading,
          expands: !compact,
          maxLines: compact ? 8 : null,
          minLines: compact ? 6 : null,
          onChanged: (value) => session.setText(value),
          style: kb.monoTextStyle(fontSize: 12.5),
          decoration: const InputDecoration(
            labelText: 'HTML 源码',
            hintText: '粘贴源码或拖入 .html / .htm 文件',
            border: InputBorder.none,
            enabledBorder: InputBorder.none,
            focusedBorder: InputBorder.none,
            filled: false,
          ),
        ),
      ),
    );
    final preview = Container(
      decoration: BoxDecoration(
        border: Border.all(color: kb.hairline, width: 0.5),
        borderRadius: kb.borderRadiusTile,
      ),
      child: previewSource == null
          ? Center(
              child: Text(
                '选择“更新预览”以隔离运行',
                style: kb.uiTextStyle(fontSize: 12.5, color: kb.fgFaint),
              ),
            )
          : HtmlRuntimePreview(
              key: ValueKey(previewRevision),
              html: previewSource!,
              externalResources: previewExternal,
              excludedOrigins: [widget.assets.api.origin],
            ),
    );

    if (compact) {
      return SingleChildScrollView(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            fileControls,
            const SizedBox(height: 10),
            metadataFields,
            externalResourcesSwitch,
            if (error != null) ...[
              Text(
                error!,
                style: kb.uiTextStyle(fontSize: 12.5, color: kb.danger),
              ),
              const SizedBox(height: 8),
            ],
            editor,
            const SizedBox(height: 10),
            SizedBox(height: 220, child: preview),
          ],
        ),
      );
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        fileControls,
        const SizedBox(height: 8),
        metadataFields,
        externalResourcesSwitch,
        if (error != null)
          Text(error!, style: kb.uiTextStyle(fontSize: 12.5, color: kb.danger)),
        const SizedBox(height: 8),
        Expanded(
          child: LayoutBuilder(
            builder: (context, constraints) {
              if (constraints.maxWidth < 600) {
                return Column(
                  children: [
                    Expanded(child: editor),
                    const SizedBox(height: 8),
                    Expanded(child: preview),
                  ],
                );
              }
              return Row(
                children: [
                  Expanded(child: editor),
                  const SizedBox(width: 12),
                  Expanded(child: preview),
                ],
              );
            },
          ),
        ),
      ],
    );
  }

  List<Widget> _buildActions(BuildContext context) => [
    ShadButton.ghost(
      size: ShadButtonSize.sm,
      onPressed: saving
          ? null
          : pendingSubmission != null
          ? _abandon
          : () => Navigator.of(context).pop(),
      child: Text(pendingSubmission != null ? '放弃并关闭' : '取消'),
    ),
    ShadButton.outline(
      size: ShadButtonSize.sm,
      onPressed: locked || loading ? null : _preview,
      child: const Text('更新预览'),
    ),
    ShadButton(
      size: ShadButtonSize.sm,
      onPressed: saving || loading ? null : _submit,
      child: KbBusyLabel(
        busy: saving,
        label: pendingSubmission != null ? '重试提交' : '保存',
        busyLabel: '正在保存',
      ),
    ),
  ];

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
                          onPressed: saving
                              ? null
                              : pendingSubmission != null
                              ? _abandon
                              : () => Navigator.of(context).pop(),
                          child: Icon(
                            LucideIcons.x,
                            size: 16,
                            color: kb.fgMuted,
                          ),
                        ),
                      ],
                    ),
                  ),
                  Expanded(child: _buildBody(context, compact: true)),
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
                      children: _buildActions(context),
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
              child: _buildBody(context, compact: false),
            ),
          ),
          actions: _buildActions(context),
        ),
      ),
    );
  }
}
