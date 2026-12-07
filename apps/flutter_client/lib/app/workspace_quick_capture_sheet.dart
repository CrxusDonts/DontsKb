import 'dart:async';

import 'package:file_selector/file_selector.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../data/api_client.dart';
import '../data/asset_service.dart';
import '../features/captures/capture_create_form.dart';
import '../features/captures/capture_models.dart';
import '../features/captures/capture_repository.dart';
import '../features/captures/capture_tags.dart';
import '../features/captures/capture_widgets.dart';
import '../platform/pasteboard.dart';
import '../ui/core/ui_core.dart';
import 'workspace_quick_capture_controls.dart';
import 'workspace_theme.dart';

/// Result returned when [WorkspaceQuickCaptureSheet] successfully creates a
/// capture card.
typedef WorkspaceQuickCaptureResult = ({
  String captureId,
  bool openInAgent,
});

/// Opens the shared shell Quick Capture Bottom Sheet from any primary route
/// (Agent, Captures, Documents, FoldableWide Rail, or quick capture shortcut).
Future<WorkspaceQuickCaptureResult?> showWorkspaceQuickCaptureSheet({
  required BuildContext context,
  required ApiClient api,
  required AssetService assets,
  required Object? Function() authenticatedScope,
  CaptureRepository? repository,
  Future<List<XFile>> Function()? pickFiles,
  Future<Uint8List?> Function()? clipboardImage,
  String initialText = '',
}) {
  return showKbBottomSheet<WorkspaceQuickCaptureResult>(
    context: context,
    builder: (sheetContext) => ensureKbShadTheme(
      sheetContext,
      child: WorkspaceQuickCaptureSheet(
        api: api,
        assets: assets,
        authenticatedScope: authenticatedScope,
        repository: repository,
        pickFiles: pickFiles,
        clipboardImage: clipboardImage,
        initialText: initialText,
      ),
    ),
  );
}

/// Shared shell Quick Capture Bottom Sheet reusing [CaptureRepository],
/// [AssetService], and `file_selector` (no native camera plugin):
/// - Auto-focuses the note/link input
/// - Supports pasting clipboard text or images, picking files/images, and tags
/// - Primary「保存」returns `(captureId, openInAgent: false)` so the caller
///   stays on the current route, updates capture count, and shows a toast with「查看」
/// - Secondary「保存并让 Agent 整理」returns `(captureId, openInAgent: true)` so
///   the caller opens `/agent?capture=<id>` (or companion Agent in wide mode)
///   WITHOUT auto-sending any LLM request.
class WorkspaceQuickCaptureSheet extends StatefulWidget {
  const WorkspaceQuickCaptureSheet({
    super.key,
    required this.api,
    required this.assets,
    required this.authenticatedScope,
    this.repository,
    this.pickFiles,
    this.clipboardImage,
    this.initialText = '',
  });

  final ApiClient api;
  final AssetService assets;
  final Object? Function() authenticatedScope;
  final CaptureRepository? repository;
  final Future<List<XFile>> Function()? pickFiles;
  final Future<Uint8List?> Function()? clipboardImage;
  final String initialText;

  @override
  State<WorkspaceQuickCaptureSheet> createState() =>
      _WorkspaceQuickCaptureSheetState();
}

class _WorkspaceQuickCaptureSheetState
    extends State<WorkspaceQuickCaptureSheet> {
  static const int _maxFiles = 20;
  static const int _maxFileBytes = 6 * 1024 * 1024;

  late final CaptureRepository _repository =
      widget.repository ??
      CaptureRepository(
        request: (method, path, {data, query}) => switch (method) {
          'GET' => widget.api.get(path, query: query),
          'POST' => widget.api.post(path, data: data, query: query),
          'PATCH' => widget.api.patch(path, data: data, query: query),
          'DELETE' => widget.api.delete(path, data: data, query: query),
          _ => throw ArgumentError('Unsupported method: $method'),
        },
      );
  late final TextEditingController _text = TextEditingController(
    text: widget.initialText,
  );
  final TextEditingController _tagInput = TextEditingController();
  final FocusNode _textFocus = FocusNode();
  final List<String> _manualTags = <String>[];
  final Set<String> _dismissedTags = <String>{};
  final List<CaptureDraftFile> _files = <CaptureDraftFile>[];

  bool _showTagField = false;
  bool _reading = false;
  bool _saving = false;
  bool _savingForAgent = false;
  String? _error;

  @override
  void dispose() {
    _text.dispose();
    _tagInput.dispose();
    _textFocus.dispose();
    super.dispose();
  }

  List<String> get _tags => mergeCaptureTags(
    extractInlineTags(_text.text),
    _dismissedTags,
    _manualTags,
  );

  bool get _canSubmit =>
      !_saving &&
      !_reading &&
      (_text.text.trim().isNotEmpty || _files.isNotEmpty);

  void _addTag([String? explicitTag]) {
    if (explicitTag == null && captureIsComposing(_tagInput)) return;
    final name = normalizeCaptureTag(explicitTag ?? _tagInput.text);
    if (name == null) {
      setState(() => _error = '标签不能包含空格且最多 50 个字符。');
      return;
    }
    final lower = name.toLowerCase();
    if (_tags.length >= 20 && !_tags.any((t) => t.toLowerCase() == lower)) {
      setState(() => _error = '每张卡片最多添加 20 个标签。');
      return;
    }
    setState(() {
      _dismissedTags.remove(lower);
      if (!extractInlineTags(_text.text).any((t) => t.toLowerCase() == lower) &&
          !_manualTags.any((t) => t.toLowerCase() == lower)) {
        _manualTags.add(name);
      }
      if (explicitTag == null) _tagInput.clear();
      _error = null;
    });
  }

  void _removeTag(String value) {
    final lower = value.toLowerCase();
    setState(() {
      _manualTags.removeWhere((t) => t.toLowerCase() == lower);
      if (extractInlineTags(_text.text).any((t) => t.toLowerCase() == lower)) {
        _dismissedTags.add(lower);
      }
    });
  }

  Future<void> _stageFiles(List<XFile> selected) async {
    if (selected.isEmpty) return;
    if (_files.length + selected.length > _maxFiles) {
      if (mounted) setState(() => _error = '最多添加 $_maxFiles 个附件');
      return;
    }
    try {
      final staged = <CaptureDraftFile>[];
      for (final file in selected) {
        final size = await file.length();
        if (size <= 0 || size > _maxFileBytes) {
          throw StateError('请选择不超过 6 MiB 的非空附件');
        }
        final bytes = await file.readAsBytes();
        if (bytes.isEmpty || bytes.length > _maxFileBytes) {
          throw StateError('请选择不超过 6 MiB 的非空附件');
        }
        staged.add(CaptureDraftFile(file)..bytes = bytes);
      }
      if (!mounted) return;
      setState(() {
        _files.addAll(staged);
        _error = null;
      });
    } catch (e) {
      if (mounted) setState(() => _error = '无法读取附件：$e');
    }
  }

  Future<void> _pickFiles() async {
    if (_saving || _reading) return;
    setState(() => _reading = true);
    try {
      final picker = widget.pickFiles ?? () => openFiles();
      final selected = await picker();
      if (mounted) await _stageFiles(selected);
    } catch (e) {
      if (mounted) setState(() => _error = '无法选择文件：$e');
    } finally {
      if (mounted) setState(() => _reading = false);
    }
  }

  Future<void> _pasteClipboard() async {
    if (_saving || _reading) return;
    setState(() => _reading = true);
    try {
      Uint8List? imageBytes;
      try {
        final reader = widget.clipboardImage ?? readClipboardImage;
        imageBytes = await reader();
      } on MissingPluginException {
        imageBytes = null;
      } on PlatformException {
        imageBytes = null;
      }
      if (!mounted) return;
      if (imageBytes != null && imageBytes.isNotEmpty) {
        await _stageFiles(<XFile>[
          XFile.fromData(
            imageBytes,
            name: '剪贴板图片.png',
            path: '剪贴板图片.png',
            mimeType: 'image/png',
          ),
        ]);
        return;
      }
      final data = await Clipboard.getData(Clipboard.kTextPlain);
      if (!mounted) return;
      final clipText = data?.text;
      if (clipText == null || clipText.isEmpty) {
        setState(() => _error = '剪贴板为空');
        return;
      }
      final value = _text.value;
      final selection = value.selection.isValid
          ? value.selection
          : TextSelection.collapsed(offset: value.text.length);
      _text.value = TextEditingValue(
        text: value.text.replaceRange(selection.start, selection.end, clipText),
        selection: TextSelection.collapsed(
          offset: selection.start + clipText.length,
        ),
      );
      setState(() => _error = null);
    } catch (e) {
      if (mounted) setState(() => _error = '无法读取剪贴板：$e');
    } finally {
      if (mounted) setState(() => _reading = false);
    }
  }

  Future<List<String>?> _uploadFiles(bool Function() isCurrent) async {
    for (final file in _files) {
      if (!isCurrent()) return null;
      if (file.assetId != null) continue;
      final bytes = file.bytes ??= await file.file.readAsBytes();
      if (!isCurrent()) return null;
      if (bytes.isEmpty || bytes.length > _maxFileBytes) {
        throw StateError('请选择不超过 6 MiB 的非空附件');
      }
      final mime = file.resolvedMimeType;
      final uploaded = await widget.assets.upload(
        filename: file.file.name,
        mimeType: mime,
        bytes: bytes,
        kind: mime.startsWith('image/') ? 'image' : 'attachment',
        operationId: file.operationId,
      );
      if (!isCurrent()) return null;
      file.assetId = uploaded['id'] as String;
    }
    return isCurrent() ? [for (final f in _files) f.assetId!] : null;
  }

  Future<void> _submit({required bool openInAgent}) async {
    if (_saving ||
        _reading ||
        captureIsComposing(_text) ||
        captureIsComposing(_tagInput)) {
      return;
    }
    if (_tagInput.text.trim().isNotEmpty) {
      _addTag();
      if (_error != null) return;
    }
    final raw = _text.text;
    if (raw.trim().isEmpty && _files.isEmpty) {
      setState(() => _error = '请输入文字、链接或选择附件');
      return;
    }
    if (captureLengthError(raw) case final problem?) {
      setState(() => _error = problem);
      return;
    }
    final scope = widget.authenticatedScope();
    if (scope == null) {
      setState(() => _error = '请重新登录后保存收集卡片');
      return;
    }
    bool isCurrent() => mounted && widget.authenticatedScope() == scope;

    setState(() {
      _saving = true;
      _savingForAgent = openInAgent;
      _error = null;
    });
    try {
      final assetIds = await _uploadFiles(isCurrent);
      if (assetIds == null) return;
      final receipt = await _repository.create(
        rawText: raw,
        assetIds: assetIds,
        tags: _tags,
      );
      if (!mounted || !isCurrent()) return;
      Navigator.of(context).pop<WorkspaceQuickCaptureResult>((
        captureId: receipt['id'] as String,
        openInAgent: openInAgent,
      ));
    } catch (e) {
      if (mounted && isCurrent()) {
        setState(() {
          _saving = false;
          _savingForAgent = false;
          _error = '保存结果未确认，请保留内容并重试：$e';
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final viewInsets = MediaQuery.viewInsetsOf(context);
    final viewport = MediaQuery.sizeOf(context);
    final tags = _tags;

    return PopScope(
      canPop: !_saving,
      child: SafeArea(
        top: false,
        child: Padding(
          padding: EdgeInsets.only(bottom: viewInsets.bottom),
          child: ConstrainedBox(
            constraints: BoxConstraints(
              maxHeight: (viewport.height - viewInsets.bottom) * 0.88,
            ),
            child: SingleChildScrollView(
              padding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: <Widget>[
                  const KbSheetGrabber(),
                  Row(
                    children: <Widget>[
                      Expanded(
                        child: Text(
                          '随手记卡片',
                          style: kb.uiTextStyle(
                            fontSize: 16.5,
                            fontWeight: FontWeight.w700,
                            color: kb.ink,
                          ),
                        ),
                      ),
                      KbGlassCircleButton(
                        key: const ValueKey('quick-capture-close'),
                        tooltip: '关闭',
                        icon: LucideIcons.x,
                        size: 34,
                        iconSize: 16,
                        enableBlur: false,
                        showShadow: false,
                        onPressed: _saving
                            ? null
                            : () => Navigator.of(context).pop(),
                      ),
                    ],
                  ),
                  const SizedBox(height: 10),
                  DecoratedBox(
                    decoration: BoxDecoration(
                      color: kb.well.withValues(alpha: 0.55),
                      borderRadius: kb.borderRadiusTile,
                      border: Border.all(color: kb.hairline, width: 0.5),
                    ),
                    child: TextField(
                      key: const ValueKey('quick-capture-input'),
                      controller: _text,
                      focusNode: _textFocus,
                      autofocus: true,
                      readOnly: _saving,
                      minLines: 3,
                      maxLines: 6,
                      onChanged: (_) => setState(() {}),
                      style: kb.uiTextStyle(
                        fontSize: 15.5,
                        height: 1.45,
                        color: kb.ink,
                      ),
                      decoration: InputDecoration(
                        hintText: '写下想法、摘录或粘贴链接，支持 #标签…',
                        hintStyle: kb.uiTextStyle(fontSize: 15, color: kb.ink3),
                        border: InputBorder.none,
                        contentPadding: const EdgeInsets.all(14),
                      ),
                    ),
                  ),
                  const SizedBox(height: 10),
                  Wrap(
                    spacing: 8,
                    runSpacing: 6,
                    children: <Widget>[
                      QuickCaptureToolChip(
                        key: const ValueKey('quick-capture-paste'),
                        icon: LucideIcons.clipboardPaste,
                        label: '粘贴剪贴板',
                        onTap: _saving || _reading ? null : _pasteClipboard,
                      ),
                      QuickCaptureToolChip(
                        key: const ValueKey('quick-capture-pick-files'),
                        icon: LucideIcons.paperclip,
                        label: '图片/文件',
                        onTap: _saving || _reading ? null : _pickFiles,
                      ),
                      QuickCaptureToolChip(
                        key: const ValueKey('quick-capture-tag-toggle'),
                        icon: LucideIcons.hash,
                        label: '标签',
                        active: _showTagField || tags.isNotEmpty,
                        onTap: _saving
                            ? null
                            : () => setState(
                                () => _showTagField = !_showTagField,
                              ),
                      ),
                    ],
                  ),
                  if (_showTagField) ...<Widget>[
                    const SizedBox(height: 8),
                    QuickCaptureTagInputRow(
                      controller: _tagInput,
                      enabled: !_saving,
                      onSubmit: _addTag,
                    ),
                  ],
                  if (tags.isNotEmpty || _files.isNotEmpty) ...<Widget>[
                    const SizedBox(height: 8),
                    Wrap(
                      spacing: 6,
                      runSpacing: 6,
                      children: <Widget>[
                        for (final tag in tags)
                          CaptureTagChip(
                            label: tag,
                            active: true,
                            deleteTooltip: '移除标签：$tag',
                            onDelete: _saving ? null : () => _removeTag(tag),
                          ),
                        for (final file in _files)
                          CaptureTagChip(
                            label: file.file.name,
                            prefix: '',
                            deleteTooltip: '移除附件 ${file.file.name}',
                            onDelete: _saving
                                ? null
                                : () => setState(() => _files.remove(file)),
                          ),
                      ],
                    ),
                  ],
                  if (_error != null) ...<Widget>[
                    const SizedBox(height: 10),
                    KbBanner(
                      message: _error!,
                      tone: KbStatusTone.danger,
                      rounded: true,
                      bordered: true,
                      padding: const EdgeInsets.symmetric(
                        horizontal: 12,
                        vertical: 8,
                      ),
                    ),
                  ],
                  const SizedBox(height: 14),
                  Row(
                    children: <Widget>[
                      Expanded(
                        child: QuickCaptureActionButton(
                          key: const ValueKey('quick-capture-save-and-agent'),
                          label: _saving && _savingForAgent
                              ? '保存中…'
                              : '保存并让 Agent 整理',
                          icon: LucideIcons.sparkles,
                          primary: false,
                          enabled: _canSubmit,
                          onTap: () => unawaited(_submit(openInAgent: true)),
                        ),
                      ),
                      const SizedBox(width: 10),
                      QuickCaptureActionButton(
                        key: const ValueKey('quick-capture-save'),
                        label: _saving && !_savingForAgent ? '保存中…' : '保存',
                        primary: true,
                        enabled: _canSubmit,
                        minWidth: 96,
                        onTap: () => unawaited(_submit(openInAgent: false)),
                      ),
                    ],
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
