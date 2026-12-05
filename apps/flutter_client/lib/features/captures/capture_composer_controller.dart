import 'dart:async';

// ignore: deprecated_member_use
import 'package:desktop_drop/desktop_drop.dart';
import 'package:file_selector/file_selector.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import 'package:dontskb_client/app/responsive_layout.dart';
import 'package:dontskb_client/app/workspace_theme.dart';
import 'package:dontskb_client/data/asset_service.dart';
import 'package:dontskb_client/ui/core/ui_core.dart';

import 'capture_models.dart';
import 'capture_repository.dart';
import 'capture_tags.dart';
import 'capture_widgets.dart';

/// Owns the capture drafts across inline composition and the full form.
class CaptureComposerController extends ChangeNotifier {
  CaptureComposerController({
    required this._repository,
    required this._assets,
    required this._currentScope,
    required this._refreshInbox,
    required this._openCapture,
  }) {
    text.addListener(_textChanged);
  }

  final CaptureRepository _repository;
  final AssetService _assets;
  final Object? Function() _currentScope;
  final Future<void> Function() _refreshInbox;
  final Future<void> Function(String) _openCapture;

  final text = TextEditingController();
  final tagInput = TextEditingController();
  final _manualTags = <String>[];
  final _dismissedTags = <String>{};
  String _textValue = '';
  final focus = FocusNode();
  final _files = <CaptureDraftFile>[];
  String? _confirmation;
  Timer? _confirmTimer;

  bool get hasDraft =>
      text.text.trim().isNotEmpty ||
      _files.isNotEmpty ||
      _manualTags.isNotEmpty ||
      tagInput.text.trim().isNotEmpty;

  bool _saving = false, _reading = false, _dragging = false;
  String? _error;
  bool _disposed = false;

  bool get saving => _saving;
  bool get reading => _reading;
  bool get dragging => _dragging;
  String? get error => _error;
  String? get confirmation => _confirmation;
  List<CaptureDraftFile> get files => List.unmodifiable(_files);

  void setDragging(bool active) => _update(() => _dragging = active);

  void removeFile(CaptureDraftFile file) => _update(() => _files.remove(file));

  Future<void> pickFiles() async {
    final selected = await openFiles();
    if (!_disposed) await addFiles(selected);
  }

  void _update(VoidCallback update) {
    update();
    notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    _confirmTimer?.cancel();
    text.removeListener(_textChanged);
    text.dispose();
    tagInput.dispose();
    focus.dispose();
    super.dispose();
  }

  Future<void> addFiles(List<XFile> files) async {
    if (_saving || _reading || files.isEmpty) return;
    _update(() => _reading = true);
    try {
      await _stageFiles(files);
    } finally {
      if (!_disposed) _update(() => _reading = false);
    }
  }

  Future<void> _stageFiles(List<XFile> files) async {
    if (_files.length + files.length > 20) {
      if (!_disposed) _update(() => _error = '最多添加 20 个附件');
      return;
    }
    try {
      final next = <CaptureDraftFile>[];
      for (final file in files) {
        final size = await file.length();
        if (size <= 0 || size > 6 * 1024 * 1024) {
          throw StateError('请选择不超过 6 MiB 的非空附件');
        }
        final bytes = await file.readAsBytes();
        if (bytes.isEmpty || bytes.length > 6 * 1024 * 1024) {
          throw StateError('请选择不超过 6 MiB 的非空附件');
        }
        next.add(CaptureDraftFile(file)..bytes = bytes);
      }
      if (!_disposed) {
        _update(() {
          _files.addAll(next);
          _error = null;
        });
      }
    } catch (e) {
      if (!_disposed) _update(() => _error = '无法读取附件：$e');
    }
  }

  Future<void> paste(Future<Uint8List?> Function() clipboardImage) async {
    if (_saving || _reading) return;
    _update(() => _reading = true);
    try {
      final bytes = await clipboardImage();
      if (_disposed) return;
      if (bytes != null) {
        await _stageFiles([
          XFile.fromData(
            bytes,
            name: '截图.png',
            path: '截图.png',
            mimeType: 'image/png',
          ),
        ]);
      } else {
        final data = await Clipboard.getData(Clipboard.kTextPlain);
        if (_disposed || data?.text == null || !focus.hasFocus) return;
        final value = text.value;
        final selection = value.selection.isValid
            ? value.selection
            : TextSelection.collapsed(offset: value.text.length);
        final content = value.text.replaceRange(
          selection.start,
          selection.end,
          data!.text!,
        );
        text.value = TextEditingValue(
          text: content,
          selection: TextSelection.collapsed(
            offset: selection.start + data.text!.length,
          ),
        );
      }
    } catch (e) {
      if (!_disposed) _update(() => _error = '无法读取剪贴板图片：$e');
    } finally {
      if (!_disposed) _update(() => _reading = false);
    }
  }

  Future<void> drop(DropDoneDetails details) async {
    if (_disposed || _saving || _reading) return;
    _update(() {
      _dragging = false;
      _reading = true;
    });
    if (details.files.any((file) => file is DropItemDirectory)) {
      if (!_disposed) {
        _update(() {
          _error = '请拖入文件，暂不支持文件夹';
          _reading = false;
        });
      }
      return;
    }
    final bookmarks = <Uint8List>[];
    try {
      for (final file in details.files) {
        final bookmark = file.extraAppleBookmark;
        if (bookmark != null && bookmark.isNotEmpty) {
          if (!await DesktopDrop.instance.startAccessingSecurityScopedResource(
            bookmark: bookmark,
          )) {
            throw StateError('无法访问拖入的文件');
          }
          bookmarks.add(bookmark);
        }
      }
      await _stageFiles(details.files);
    } catch (e) {
      if (!_disposed) _update(() => _error = '无法读取拖入的文件：$e');
    } finally {
      for (final bookmark in bookmarks) {
        try {
          await DesktopDrop.instance.stopAccessingSecurityScopedResource(
            bookmark: bookmark,
          );
        } catch (_) {
          // Each scope must be released independently, even if another fails.
        }
      }
      if (!_disposed) _update(() => _reading = false);
    }
  }

  List<String> get tags => mergeCaptureTags(
    extractInlineTags(text.text),
    _dismissedTags,
    _manualTags,
  );

  void _textChanged() {
    if (text.text == _textValue) return;
    _textValue = text.text;
    if (!_disposed) notifyListeners();
  }

  void addTag([String? explicitTag]) {
    if (explicitTag == null && _isComposing(tagInput)) return;
    final name = normalizeCaptureTag(explicitTag ?? tagInput.text);
    if (name == null) {
      _update(() => _error = '标签不能包含空格且最多 50 个字符。');
      return;
    }
    final lower = name.toLowerCase();
    if (tags.length >= 20 && !tags.any((tag) => tag.toLowerCase() == lower)) {
      _update(() => _error = '每张卡片最多添加 20 个标签。');
      return;
    }
    _update(() {
      _dismissedTags.remove(lower);
      if (!extractInlineTags(text.text)
              .any((tag) => tag.toLowerCase() == lower) &&
          !_manualTags.any((tag) => tag.toLowerCase() == lower)) {
        _manualTags.add(name);
      }
      if (explicitTag == null) tagInput.clear();
      _error = null;
    });
  }

  void removeTag(String value) {
    final lower = value.toLowerCase();
    _update(() {
      _manualTags.removeWhere((tag) => tag.toLowerCase() == lower);
      if (extractInlineTags(text.text)
          .any((tag) => tag.toLowerCase() == lower)) {
        _dismissedTags.add(lower);
      }
    });
  }

  Future<void> submit() async {
    final input = text.text;
    final submittedTags = tags;
    if (tagInput.text.trim().isNotEmpty) {
      _update(() => _error = '请先添加或清空标签输入。');
      return;
    }
    if ((input.trim().isEmpty && _files.isEmpty) || _saving || _reading) {
      return;
    }
    if (_captureLengthError(input) case final problem?) {
      _update(() => _error = problem);
      return;
    }
    final scope = _currentScope();
    if (scope == null) return;
    bool current() => !_disposed && _currentScope() == scope;
    _update(() {
      _saving = true;
      _error = null;
    });
    try {
      final assetIds = await _uploadCaptureFiles(_files, current);
      if (assetIds == null) return;
      await _repository.create(
        rawText: input,
        assetIds: assetIds,
        tags: submittedTags,
      );
      if (!current()) return;
      _clearDraft();
      _flashConfirmation('已收集到收集箱');
      await _refreshInbox();
      if (!_disposed) focus.requestFocus();
    } catch (e) {
      if (current()) _update(() => _error = '保存结果未确认，请保留内容并重试：$e');
    } finally {
      if (!_disposed) _update(() => _saving = false);
    }
  }

  void _flashConfirmation(String message) {
    _confirmTimer?.cancel();
    _update(() => _confirmation = message);
    _confirmTimer = Timer(const Duration(seconds: 3), () {
      if (!_disposed) _update(() => _confirmation = null);
    });
  }

  Future<List<String>?> _uploadCaptureFiles(
    List<CaptureDraftFile> files,
    bool Function() current,
  ) async {
    for (final file in files) {
      if (!current()) return null;
      if (file.assetId != null) continue;
      final bytes = file.bytes ??= await file.file.readAsBytes();
      if (!current()) return null;
      if (bytes.isEmpty || bytes.length > 6 * 1024 * 1024) {
        throw StateError('请选择不超过 6 MiB 的非空附件');
      }
      final mime = file.resolvedMimeType;
      final uploaded = await _assets.upload(
        filename: file.file.name,
        mimeType: mime,
        bytes: bytes,
        kind: mime.startsWith('image/') ? 'image' : 'attachment',
        operationId: file.operationId,
      );
      if (!current()) return null;
      file.assetId = uploaded['id'] as String;
    }
    return current() ? [for (final file in files) file.assetId!] : null;
  }

  void _clearDraft() {
    text.clear();
    _update(() {
      _files.clear();
      _manualTags.clear();
      _dismissedTags.clear();
      tagInput.clear();
      _error = null;
    });
  }

  Future<void> openForm(
    BuildContext context, {
    bool fromQuick = false,
    List<CaptureTagSummary> availableTags = const [],
  }) async {
    if (!(ModalRoute.of(context)?.isCurrent ?? true) ||
        (fromQuick &&
            (_saving ||
                _reading ||
                _isComposing(text) ||
                _isComposing(tagInput)))) {
      return;
    }
    final scope = _currentScope();
    if (scope == null) return;
    final initialQuick = fromQuick ? text.text : '';
    final compact = isCompactViewport(context);
    Widget buildForm({required bool asBottomSheet}) => _CaptureCreateForm(
      text: initialQuick,
      tagInput: fromQuick ? tagInput.text : '',
      manualTags: [if (fromQuick) ..._manualTags],
      dismissedTags: {if (fromQuick) ..._dismissedTags},
      files: [if (fromQuick) ..._files],
      availableTags: availableTags,
      asBottomSheet: asBottomSheet,
      repository: _repository,
      uploadFiles: _uploadCaptureFiles,
      scopeCurrent: () => !_disposed && _currentScope() == scope,
      onCreated: (id) async {
        if (fromQuick && text.text == initialQuick) _clearDraft();
        await _refreshInbox();
        if (!_disposed && _currentScope() == scope) {
          await _openCapture(id);
        }
      },
    );
    if (compact) {
      await showModalBottomSheet<void>(
        context: context,
        useRootNavigator: true,
        isScrollControlled: true,
        useSafeArea: true,
        backgroundColor: context.kb.surface,
        barrierColor: context.kb.scrim,
        shape: const RoundedRectangleBorder(
          borderRadius: BorderRadius.vertical(top: Radius.circular(18)),
        ),
        builder: (sheetContext) => ensureKbShadTheme(
          sheetContext,
          child: buildForm(asBottomSheet: true),
        ),
      );
      return;
    }
    final route = DialogRoute<void>(
      context: context,
      barrierDismissible: false,
      barrierColor: context.kb.scrim,
      builder: (_) => buildForm(asBottomSheet: false),
    );
    await Navigator.of(context).push(route);
    await route.completed;
  }
}

class _CaptureCreateForm extends StatefulWidget {
  const _CaptureCreateForm({
    required this.text,
    required this.tagInput,
    required this.manualTags,
    required this.dismissedTags,
    required this.files,
    required this.availableTags,
    required this.asBottomSheet,
    required this.repository,
    required this.uploadFiles,
    required this.scopeCurrent,
    required this.onCreated,
  });

  final String text, tagInput;
  final List<String> manualTags;
  final Set<String> dismissedTags;
  final List<CaptureDraftFile> files;
  final List<CaptureTagSummary> availableTags;
  final bool asBottomSheet;
  final CaptureRepository repository;
  final Future<List<String>?> Function(
    List<CaptureDraftFile> files,
    bool Function() current,
  )
  uploadFiles;
  final bool Function() scopeCurrent;
  final Future<void> Function(String) onCreated;

  @override
  State<_CaptureCreateForm> createState() => _CaptureCreateFormState();
}

class _CaptureCreateFormState extends State<_CaptureCreateForm> {
  late final _text = TextEditingController(text: widget.text);
  late final _tag = TextEditingController(text: widget.tagInput);
  final _url = TextEditingController();
  final _title = TextEditingController();
  final _entry = TextEditingController();
  late final _manualTags = [...widget.manualTags];
  late final _dismissedTags = {...widget.dismissedTags};
  late final _files = [...widget.files];
  bool _saving = false;
  String? _problem;

  List<String> _tags() => mergeCaptureTags(
    extractInlineTags(_text.text),
    _dismissedTags,
    _manualTags,
  );

  @override
  void dispose() {
    _text.dispose();
    _tag.dispose();
    _url.dispose();
    _title.dispose();
    _entry.dispose();
    super.dispose();
  }

  void _addFormTag() {
    if (_isComposing(_tag)) return;
    final name = normalizeCaptureTag(_tag.text);
    if (name == null) {
      setState(() => _problem = '标签不能包含空格且最多 50 个字符。');
      return;
    }
    final lower = name.toLowerCase();
    if (_tags().length >= 20 &&
        !_tags().any((tag) => tag.toLowerCase() == lower)) {
      setState(() => _problem = '每张卡片最多添加 20 个标签。');
      return;
    }
    setState(() {
      _dismissedTags.remove(lower);
      if (!extractInlineTags(_text.text)
              .any((tag) => tag.toLowerCase() == lower) &&
          !_manualTags.any((tag) => tag.toLowerCase() == lower)) {
        _manualTags.add(name);
      }
      _tag.clear();
      _problem = null;
    });
  }

  void _removeTag(String name) {
    final lower = name.toLowerCase();
    setState(() {
      _manualTags.removeWhere((tag) => tag.toLowerCase() == lower);
      if (extractInlineTags(_text.text)
          .any((tag) => tag.toLowerCase() == lower)) {
        _dismissedTags.add(lower);
      }
    });
  }

  Future<void> _pickFiles() async {
    final selected = await openFiles();
    if (!mounted) return;
    setState(() {
      final exceedsLimit = selected.length + _files.length > 20;
      for (final file in selected) {
        if (_files.length < 20) _files.add(CaptureDraftFile(file));
      }
      if (exceedsLimit) _problem = '最多添加 20 个附件';
    });
  }

  Future<void> _save() async {
    if (_saving || [_text, _url, _title, _entry, _tag].any(_isComposing)) {
      return;
    }
    if (_tag.text.trim().isNotEmpty) {
      setState(() => _problem = '请先添加或清空标签输入。');
      return;
    }
    final raw = _text.text;
    final source = _url.text.trim();
    final title = _title.text;
    final entry = _entry.text;
    final tags = _tags();
    if (raw.trim().isEmpty && source.isEmpty && _files.isEmpty) {
      setState(() => _problem = '请输入文字、链接或选择文件');
      return;
    }
    final validation = _captureLengthError(raw, title: title, entry: entry);
    if (validation != null ||
        (source.isNotEmpty &&
            (source.length > 4096 || captureHttpUri(source) == null))) {
      setState(() => _problem = validation ?? '请输入有效的 HTTP 或 HTTPS 链接。');
      return;
    }
    bool current() =>
        mounted &&
        (ModalRoute.of(context)?.isCurrent ?? false) &&
        widget.scopeCurrent();
    if (!current()) return;
    final onCreated = widget.onCreated;
    setState(() {
      _saving = true;
      _problem = null;
    });
    try {
      final assetIds = await widget.uploadFiles(_files, current);
      if (assetIds == null) return;
      final receipt = await widget.repository.create(
        rawText: raw,
        sourceUrl: source,
        title: title.trim(),
        entry: entry.trim(),
        assetIds: assetIds,
        tags: tags,
      );
      if (!mounted || !current()) return;
      Navigator.pop(context);
      await onCreated(receipt['id'] as String);
    } catch (e) {
      if (current()) {
        setState(() {
          _saving = false;
          _problem = '保存结果未确认，请重试：$e';
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final tags = _tags();
    final assignedLower = tags.map((t) => t.toLowerCase()).toSet();
    final suggestedTags = widget.availableTags
        .where((item) => !assignedLower.contains(item.name.toLowerCase()))
        .take(12)
        .toList();

    final fields = Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        TextField(
          controller: _text,
          autofocus: widget.asBottomSheet,
          maxLines: 5,
          minLines: 3,
          readOnly: _saving,
          onChanged: (_) => setState(() {}),
          decoration: const InputDecoration(
            labelText: '文字',
            hintText: '粘贴链接、留下摘录，或写下一个念头…',
          ),
        ),
        const SizedBox(height: 12),
        TextField(
          controller: _url,
          readOnly: _saving,
          decoration: const InputDecoration(labelText: '链接（可选）'),
        ),
        const SizedBox(height: 12),
        TextField(
          controller: _title,
          readOnly: _saving,
          decoration: const InputDecoration(labelText: '自定义标题'),
        ),
        const SizedBox(height: 12),
        TextField(
          controller: _entry,
          readOnly: _saving,
          minLines: 2,
          maxLines: 4,
          decoration: const InputDecoration(labelText: '首条追记'),
        ),
        const SizedBox(height: 12),
        if (tags.isNotEmpty) ...[
          Wrap(
            spacing: 6,
            runSpacing: 6,
            children: [
              for (final name in tags)
                CaptureTagChip(
                  label: name,
                  active: true,
                  deleteTooltip: '移除标签：$name',
                  onDelete: _saving ? null : () => _removeTag(name),
                ),
            ],
          ),
          const SizedBox(height: 8),
        ],
        Row(
          children: [
            Expanded(
              child: TextField(
                controller: _tag,
                enabled: !_saving,
                textInputAction: TextInputAction.done,
                decoration: const InputDecoration(labelText: '添加表单标签'),
                onSubmitted: (_) => _addFormTag(),
              ),
            ),
            const SizedBox(width: 6),
            IconButton(
              onPressed: _saving ? null : _addFormTag,
              icon: const Icon(LucideIcons.plus, size: 16),
              tooltip: '添加表单标签',
            ),
          ],
        ),
        if (suggestedTags.isNotEmpty) ...[
          const SizedBox(height: 8),
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            child: Row(
              children: [
                for (final item in suggestedTags) ...[
                  CaptureTagChip(
                    label: item.name,
                    onTap: _saving
                        ? null
                        : () {
                            _tag.text = item.name;
                            _addFormTag();
                          },
                  ),
                  const SizedBox(width: 6),
                ],
              ],
            ),
          ),
        ],
        const SizedBox(height: 12),
        Wrap(
          spacing: 6,
          runSpacing: 6,
          crossAxisAlignment: WrapCrossAlignment.center,
          children: [
            for (final file in _files)
              CaptureTagChip(
                label: file.file.name,
                prefix: '',
                deleteTooltip: '移除附件 ${file.file.name}',
                onDelete: _saving
                    ? null
                    : () => setState(() => _files.remove(file)),
              ),
            TextButton.icon(
              onPressed: _saving ? null : _pickFiles,
              icon: const Icon(LucideIcons.paperclip, size: 14),
              label: const Text('添加图片或文件'),
            ),
          ],
        ),
        if (_problem != null) ...[
          const SizedBox(height: 10),
          KbBanner(
            message: _problem!,
            tone: KbStatusTone.danger,
            rounded: true,
            bordered: true,
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
          ),
        ],
      ],
    );

    if (widget.asBottomSheet) {
      final viewInsets = MediaQuery.viewInsetsOf(context);
      final viewport = MediaQuery.sizeOf(context);
      return PopScope(
        canPop: !_saving,
        child: SafeArea(
          top: false,
          child: Padding(
            padding: EdgeInsets.only(bottom: viewInsets.bottom),
            child: ConstrainedBox(
              constraints: BoxConstraints(
                maxHeight: (viewport.height - viewInsets.bottom) * 0.9,
              ),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Center(
                    child: Container(
                      width: 36,
                      height: 4,
                      margin: const EdgeInsets.only(top: 10, bottom: 8),
                      decoration: BoxDecoration(
                        color: kb.lineStrong,
                        borderRadius: BorderRadius.circular(999),
                      ),
                    ),
                  ),
                  Padding(
                    padding: const EdgeInsets.fromLTRB(16, 2, 12, 10),
                    child: Row(
                      children: [
                        Expanded(
                          child: Text(
                            '快速收集',
                            style: kb.uiTextStyle(
                              fontSize: 16,
                              fontWeight: FontWeight.w600,
                              color: kb.fg,
                            ),
                          ),
                        ),
                        CaptureEditorialButton(
                          label: '取消',
                          compact: true,
                          onPressed: _saving
                              ? null
                              : () => Navigator.pop(context),
                        ),
                        const SizedBox(width: 8),
                        CaptureEditorialButton(
                          label: '保存',
                          busyLabel: '保存中',
                          primary: true,
                          busy: _saving,
                          compact: true,
                          onPressed: _saving ? null : _save,
                        ),
                      ],
                    ),
                  ),
                  Divider(height: 1, thickness: 1, color: kb.line),
                  Flexible(
                    child: SingleChildScrollView(
                      padding: const EdgeInsets.fromLTRB(16, 14, 16, 18),
                      child: fields,
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      );
    }

    return AlertDialog(
      title: Text(
        '快速收集',
        style: kb.uiTextStyle(fontSize: 16, fontWeight: FontWeight.w600),
      ),
      scrollable: true,
      content: SizedBox(width: 520, child: fields),
      actions: [
        TextButton(
          onPressed: _saving ? null : () => Navigator.pop(context),
          child: const Text('取消'),
        ),
        FilledButton(
          onPressed: _saving ? null : _save,
          child: KbBusyLabel(busy: _saving, label: '保存', busyLabel: '保存中'),
        ),
      ],
    );
  }
}

String? _captureLengthError(
  String raw, {
  String title = '',
  String entry = '',
}) {
  if (raw.runes.length > 20000) return '正文最多 20000 字。';
  if (title.runes.length > 300) return '自定义标题最多 300 字。';
  if (entry.runes.length > 10000) return '首条追记最多 10000 字。';
  return null;
}

bool _isComposing(TextEditingController controller) {
  final range = controller.value.composing;
  return range.isValid && !range.isCollapsed;
}
