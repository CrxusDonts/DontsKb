import 'dart:async';

// ignore: deprecated_member_use
import 'package:desktop_drop/desktop_drop.dart';
import 'package:file_selector/file_selector.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import 'package:dontskb_client/app/responsive_layout.dart';
import 'package:dontskb_client/app/workspace_theme.dart';
import 'package:dontskb_client/data/asset_service.dart';
import 'package:dontskb_client/ui/core/ui_core.dart';

import 'capture_create_form.dart';
import 'capture_models.dart';
import 'capture_repository.dart';
import 'capture_tags.dart';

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
    if (explicitTag == null && captureIsComposing(tagInput)) return;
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
    if (captureLengthError(input) case final problem?) {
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
                captureIsComposing(text) ||
                captureIsComposing(tagInput)))) {
      return;
    }
    final scope = _currentScope();
    if (scope == null) return;
    final initialQuick = fromQuick ? text.text : '';
    final compact = isCompactViewport(context);
    Widget buildForm({required bool asBottomSheet}) => CaptureCreateForm(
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
      await showKbBottomSheet<void>(
        context: context,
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
