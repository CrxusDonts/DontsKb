import 'package:file_selector/file_selector.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import 'package:dontskb_client/ui/core/ui_core.dart';

import 'capture_models.dart';
import 'capture_repository.dart';
import 'capture_tags.dart';
import 'capture_widgets.dart';

/// Validates raw capture text, optional title, and initial entry lengths.
String? captureLengthError(String raw, {String title = '', String entry = ''}) {
  if (raw.runes.length > 20000) return '正文最多 20000 字。';
  if (title.runes.length > 300) return '自定义标题最多 300 字。';
  if (entry.runes.length > 10000) return '首条追记最多 10000 字。';
  return null;
}

/// Full capture creation modal rendered as a bottom sheet on compact viewports
/// or an alert dialog on desktop viewports.
class CaptureCreateForm extends StatefulWidget {
  const CaptureCreateForm({
    super.key,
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
  State<CaptureCreateForm> createState() => _CaptureCreateFormState();
}

class _CaptureCreateFormState extends State<CaptureCreateForm> {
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
    if (captureIsComposing(_tag)) return;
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
    if (_saving ||
        [_text, _url, _title, _entry, _tag].any(captureIsComposing)) {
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
    final validation = captureLengthError(raw, title: title, entry: entry);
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
                  const KbSheetGrabber(),
                  Padding(
                    padding: const EdgeInsets.fromLTRB(18, 2, 14, 10),
                    child: Row(
                      children: [
                        Expanded(
                          child: Text(
                            '快速收集',
                            style: kb.uiTextStyle(
                              fontSize: 17,
                              fontWeight: FontWeight.w700,
                              color: kb.ink,
                            ),
                          ),
                        ),
                        CaptureActionButton(
                          label: '取消',
                          compact: true,
                          onPressed: _saving
                              ? null
                              : () => Navigator.pop(context),
                        ),
                        const SizedBox(width: 8),
                        CaptureActionButton(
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
                  Divider(height: 0.5, thickness: 0.5, color: kb.hairline),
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
      backgroundColor: kb.readingSurfaceSolid,
      surfaceTintColor: Colors.transparent,
      shape: RoundedRectangleBorder(
        borderRadius: kb.borderRadiusHeroPanel,
        side: BorderSide(color: kb.rimFlat, width: 0.5),
      ),
      title: Text(
        '快速收集',
        style: kb.uiTextStyle(
          fontSize: 17,
          fontWeight: FontWeight.w700,
          color: kb.ink,
        ),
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
