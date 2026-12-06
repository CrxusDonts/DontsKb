import 'package:dio/dio.dart';
// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../data/api_client.dart';
import '../../ui/core/ui_core.dart';
import 'agent_skill_api.dart';
import 'agent_skill_document.dart';
import 'agent_skill_editor_tabs.dart';
import 'agent_ui_kit.dart';

class AgentSkillEditor extends StatefulWidget {
  const AgentSkillEditor({super.key, required this.api, this.skill});
  final ApiClient api;
  final Map<String, dynamic>? skill;

  @override
  State<AgentSkillEditor> createState() => _AgentSkillEditorState();
}

class _AgentSkillEditorState extends State<AgentSkillEditor> {
  final _name = TextEditingController();
  final _description = TextEditingController();
  final _instructions = TextEditingController(text: skillTemplateBody);
  final _source = TextEditingController();
  final _path = TextEditingController();
  final _content = TextEditingController();
  final _filter = TextEditingController();
  late final _budgetListenable = Listenable.merge(<Listenable>[
    _name,
    _description,
    _instructions,
    _source,
  ]);
  final _manifest = <String, AgentSkillFileSummary>{};
  final _loadedFiles = <String, String>{};
  final _dirtyFiles = <String, String>{};
  final _deletedPaths = <String>{};
  String _extra = '';
  String? _selected;
  Uri? _sourceLink;
  int? _revision;
  String? _error;
  bool _loading = false, _saving = false, _raw = false, _showFiles = false;
  bool _revisionConflict = false;
  bool _fileLoading = false;
  String? _fileError;
  int _fileRequestToken = 0;
  CancelToken? _fileCancelToken;
  late bool _readOnly =
      widget.skill?['builtin'] == true || widget.skill?['builtIn'] == true;

  String? get _id => widget.skill?['id'] as String?;
  bool get _ready => _id == null || _revision != null;
  SkillFields get _fields => (
    name: _name.text,
    description: _description.text,
    body: _instructions.text,
    extra: _extra,
  );
  List<String> get _activePaths => activeSkillFilePaths(
    manifest: _manifest,
    dirtyFiles: _dirtyFiles,
    deletedPaths: _deletedPaths,
  );

  @override
  void initState() {
    super.initState();
    if (_id != null) _load();
  }

  @override
  void dispose() {
    _cancelPendingFileLoad();
    for (final controller in [
      _name,
      _description,
      _instructions,
      _source,
      _path,
      _content,
      _filter,
    ]) {
      controller.dispose();
    }
    super.dispose();
  }

  void _cancelPendingFileLoad() {
    _fileRequestToken++;
    _fileCancelToken?.cancel('superseded');
    _fileCancelToken = null;
  }

  void _fillFields(SkillFields fields) {
    _name.text = fields.name;
    _description.text = fields.description;
    _instructions.text = fields.body;
    _extra = fields.extra;
  }

  String _currentSkillMd() => _raw ? _source.text : composeSkillMd(_fields);

  int _currentTotalBytes([String? markdown]) => computeSkillBundleBytes(
    skillMd: markdown ?? _currentSkillMd(),
    manifest: _manifest,
    dirtyFiles: _dirtyFiles,
    deletedPaths: _deletedPaths,
  );

  Future<void> _load() async {
    _cancelPendingFileLoad();
    setState(() {
      _loading = true;
      _error = null;
      _fileLoading = false;
      _fileError = null;
    });
    String? fileToLoad;
    try {
      final detail = await widget.api.getSkillDetail(_id!);
      final fields = parseSkillFields(detail.skillMd);
      if (!mounted) return;
      setState(() {
        _revision = detail.revision;
        _revisionConflict = false;
        _readOnly = _readOnly || detail.builtin;
        _source.text = detail.skillMd;
        _sourceLink = detail.sourceLink;
        _raw = _readOnly || fields == null;
        if (fields != null) _fillFields(fields);
        _manifest
          ..clear()
          ..addEntries(detail.files.map((file) => MapEntry(file.path, file)));
        _loadedFiles.clear();
        _dirtyFiles.clear();
        _deletedPaths.clear();
        _selected = _activePaths.firstOrNull;
        _content.text = '';
        _fileLoading = false;
        _fileError = null;
      });
      if (_showFiles && _selected != null) {
        fileToLoad = _selected;
      }
    } on Exception catch (error) {
      if (mounted) setState(() => _error = skillLoadErrorMessage(error));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
    if (fileToLoad != null && mounted) {
      await _ensureFileLoaded(fileToLoad);
    }
  }

  void _mode(bool raw) {
    if (raw == _raw) return;
    if (raw) {
      _source.text = composeSkillMd(_fields);
    } else {
      final fields = parseSkillFields(_source.text);
      if (fields == null) {
        setState(() => _error = '表单需要包含 name 和 description 的 YAML 文件头。');
        return;
      }
      _fillFields(fields);
    }
    setState(() {
      _raw = raw;
      _error = null;
    });
  }

  void _switchTab(bool showFiles) {
    if (showFiles == _showFiles) return;
    setState(() {
      _showFiles = showFiles;
      if (showFiles) {
        final active = _activePaths;
        if (_selected == null || !active.contains(_selected)) {
          _selected = active.firstOrNull;
        }
      }
    });
    if (showFiles && _selected != null) {
      _ensureFileLoaded(_selected!);
    }
  }

  void _selectFile(String? path, {bool fetchIfNeeded = true}) {
    _cancelPendingFileLoad();
    setState(() {
      _selected = path;
      _fileLoading = false;
      _fileError = null;
      if (path == null) {
        _content.text = '';
      } else if (_dirtyFiles.containsKey(path)) {
        _content.text = _dirtyFiles[path]!;
      } else if (_loadedFiles.containsKey(path)) {
        _content.text = _loadedFiles[path]!;
      } else {
        _content.text = '';
      }
    });
    if (fetchIfNeeded && path != null) {
      _ensureFileLoaded(path);
    }
  }

  Future<void> _ensureFileLoaded(String path, {bool force = false}) async {
    final id = _id;
    if (id == null) return;
    if (!force &&
        (_dirtyFiles.containsKey(path) || _loadedFiles.containsKey(path))) {
      final cached = _dirtyFiles[path] ?? _loadedFiles[path]!;
      if (_selected == path &&
          (_content.text != cached || _fileLoading || _fileError != null)) {
        setState(() {
          _fileLoading = false;
          _fileError = null;
          _content.text = cached;
        });
      }
      return;
    }
    if (!_manifest.containsKey(path) || _deletedPaths.contains(path)) return;
    if (!force &&
        _fileLoading &&
        _selected == path &&
        _fileCancelToken != null) {
      return;
    }
    _cancelPendingFileLoad();
    final token = _fileRequestToken;
    final cancelToken = CancelToken();
    _fileCancelToken = cancelToken;
    setState(() {
      _fileLoading = true;
      _fileError = null;
      _content.text = '';
    });
    try {
      final file = await widget.api.getSkillFile(
        id,
        path,
        cancelToken: cancelToken,
      );
      if (!mounted ||
          token != _fileRequestToken ||
          _selected != path ||
          _deletedPaths.contains(path) ||
          !_manifest.containsKey(path)) {
        return;
      }
      setState(() {
        _loadedFiles[path] = file.content;
        _fileLoading = false;
        _fileError = null;
        _content.text = _dirtyFiles[path] ?? file.content;
      });
    } on DioException catch (error) {
      if (CancelToken.isCancel(error)) return;
      if (!mounted || token != _fileRequestToken || _selected != path) return;
      setState(() {
        _fileLoading = false;
        _fileError = skillFileLoadErrorMessage(error);
      });
    } on Exception catch (error) {
      if (!mounted || token != _fileRequestToken || _selected != path) return;
      setState(() {
        _fileLoading = false;
        _fileError = skillFileLoadErrorMessage(error);
      });
    } finally {
      if (identical(_fileCancelToken, cancelToken)) {
        _fileCancelToken = null;
      }
    }
  }

  void _addFile() {
    final path = _path.text.trim();
    final active = _activePaths;
    final problem = active.length >= maxSkillFiles
        ? '最多支持 $maxSkillFiles 个附带文件。'
        : skillFilePathError(path, active);
    if (problem != null) {
      setState(() => _error = problem);
      return;
    }
    _cancelPendingFileLoad();
    setState(() {
      _error = null;
      _deletedPaths.remove(path);
      _loadedFiles.remove(path);
      _dirtyFiles[path] = '';
      _path.clear();
      _filter.clear();
      _selected = path;
      _fileLoading = false;
      _fileError = null;
      _content.text = '';
    });
  }

  void _onFileContentChanged(String value) {
    final path = _selected;
    if (path == null || _fileLoading || _fileError != null) return;
    setState(() {
      if (_manifest.containsKey(path) &&
          !_deletedPaths.contains(path) &&
          _loadedFiles.containsKey(path) &&
          _loadedFiles[path] == value) {
        _dirtyFiles.remove(path);
      } else {
        _dirtyFiles[path] = value;
      }
    });
  }

  void _removeSelectedFile() {
    final path = _selected;
    if (path == null) return;
    _cancelPendingFileLoad();
    setState(() {
      _error = null;
      _dirtyFiles.remove(path);
      _loadedFiles.remove(path);
      if (_manifest.containsKey(path)) {
        _deletedPaths.add(path);
      }
      final next = _activePaths.firstOrNull;
      _selected = next;
      _fileLoading = false;
      _fileError = null;
      _content.text = next == null
          ? ''
          : (_dirtyFiles[next] ?? _loadedFiles[next] ?? '');
    });
    if (_showFiles && _selected != null) {
      _ensureFileLoaded(_selected!);
    }
  }

  String? _validateBeforeSave(String markdown) {
    final fields = _raw ? parseSkillFields(markdown) : _fields;
    if (fields != null) {
      final problem = skillFieldError(fields);
      if (problem != null) return problem;
    }
    if (markdown.trim().isEmpty ||
        skillUtf8ByteLength(markdown) > maxSkillFileBytes) {
      return 'SKILL.md 须非空且不超过 512 KiB。';
    }
    if (_activePaths.length > maxSkillFiles) {
      return '最多支持 $maxSkillFiles 个附带文件。';
    }
    for (final entry in _dirtyFiles.entries) {
      if (_deletedPaths.contains(entry.key)) continue;
      if (skillUtf8ByteLength(entry.value) > maxSkillFileBytes) {
        return '「${entry.key}」超过 512 KiB。';
      }
    }
    if (_currentTotalBytes(markdown) > maxSkillTotalBytes) {
      return '技能总大小超过 10 MiB。';
    }
    return null;
  }

  Future<void> _save() async {
    if (_readOnly || _saving || _loading || !_ready) return;
    final markdown = _currentSkillMd();
    final validationError = _validateBeforeSave(markdown);
    if (validationError != null) {
      setState(() => _error = validationError);
      return;
    }
    setState(() {
      _saving = true;
      _error = null;
    });
    final id = _id;
    try {
      if (id == null) {
        await widget.api.createSkill(
          skillMd: markdown,
          files: <AgentSkillFileInput>[
            for (final entry in _dirtyFiles.entries)
              AgentSkillFileInput(path: entry.key, content: entry.value),
          ],
          enabled: true,
        );
      } else {
        final fileUpserts = <AgentSkillFileInput>[
          for (final entry in _dirtyFiles.entries)
            if (!_deletedPaths.contains(entry.key))
              AgentSkillFileInput(path: entry.key, content: entry.value),
        ];
        final fileDeletes = <String>[
          for (final path in _deletedPaths)
            if (_manifest.containsKey(path) && !_dirtyFiles.containsKey(path))
              path,
        ];
        await widget.api.updateSkill(
          id,
          baseRevision: _revision!,
          skillMd: markdown,
          fileUpserts: fileUpserts.isEmpty ? null : fileUpserts,
          fileDeletes: fileDeletes.isEmpty ? null : fileDeletes,
        );
      }
      if (mounted) Navigator.pop(context, true);
    } on ApiException catch (failure) {
      if (!mounted) return;
      setState(() {
        _revisionConflict = failure.code == 'revision_conflict';
        _error = skillSaveErrorMessage(failure);
      });
    } on Exception {
      if (mounted) setState(() => _error = '保存结果未确认，请重新读取后重试。');
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final activePaths = _activePaths;
    final selected = _selected;
    return ensureKbShadTheme(
      context,
      child: PopScope(
        canPop: !_saving,
        child: AlertDialog(
          title: Row(
            children: <Widget>[
              Expanded(
                child: Text(
                  _id == null
                      ? '新建技能'
                      : _readOnly
                      ? '查看技能'
                      : '编辑技能',
                ),
              ),
              if (_readOnly) const ShadBadge.secondary(child: Text('只读')),
            ],
          ),
          content: SizedBox(
            width: 650,
            child: SingleChildScrollView(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                mainAxisSize: MainAxisSize.min,
                children: <Widget>[
                  if (_loading) const AgentLoadingPlaceholder(lines: 3),
                  if (_ready) ...<Widget>[
                    Wrap(
                      spacing: 8,
                      runSpacing: 6,
                      crossAxisAlignment: WrapCrossAlignment.center,
                      children: <Widget>[
                        ShadTabs<bool>(
                          value: _showFiles,
                          onChanged: _switchTab,
                          tabs: <ShadTab<bool>>[
                            const ShadTab<bool>(
                              value: false,
                              child: Text('技能内容'),
                            ),
                            if (!_readOnly || activePaths.isNotEmpty)
                              const ShadTab<bool>(
                                value: true,
                                child: Text('附带文件'),
                              ),
                          ],
                        ),
                        if (_sourceLink case final link?)
                          ShadButton.ghost(
                            size: ShadButtonSize.sm,
                            onPressed: () => launchUrl(
                              link,
                              mode: LaunchMode.externalApplication,
                            ),
                            leading: const Icon(
                              LucideIcons.externalLink,
                              size: 13,
                            ),
                            child: const Text('打开来源'),
                          ),
                      ],
                    ),
                    const SizedBox(height: 8),
                    AgentSkillBudgetSummary(
                      listenable: _budgetListenable,
                      totalBytesBuilder: _currentTotalBytes,
                      fileCount: activePaths.length,
                    ),
                    const SizedBox(height: 12),
                    if (_showFiles)
                      AgentSkillFilesTab(
                        pathController: _path,
                        filterController: _filter,
                        contentController: _content,
                        activePaths: activePaths,
                        selectedPath: selected,
                        selectedFileBytes: selected == null
                            ? null
                            : activeSkillFileSize(
                                selected,
                                manifest: _manifest,
                                dirtyFiles: _dirtyFiles,
                                deletedPaths: _deletedPaths,
                              ),
                        selectedIsDirty:
                            selected != null &&
                            _dirtyFiles.containsKey(selected),
                        readOnly: _readOnly,
                        saving: _saving,
                        fileLoading: _fileLoading,
                        fileError: _fileError,
                        onAddFile: _addFile,
                        onFilterChanged: () => setState(() {}),
                        onSelectFile: (path) => _selectFile(path),
                        onContentChanged: _onFileContentChanged,
                        onRetryLoadFile: () {
                          if (_selected case final path?) {
                            _ensureFileLoaded(path, force: true);
                          }
                        },
                        onRemoveSelectedFile: _removeSelectedFile,
                      )
                    else
                      AgentSkillMainTab(
                        nameController: _name,
                        descriptionController: _description,
                        instructionsController: _instructions,
                        sourceController: _source,
                        readOnly: _readOnly,
                        saving: _saving,
                        raw: _raw,
                        onModeChanged: _mode,
                      ),
                  ],
                  if (_error case final message?)
                    KbBanner(
                      message: message,
                      tone: KbStatusTone.danger,
                      margin: const EdgeInsets.only(top: 10),
                      rounded: true,
                      padding: const EdgeInsets.symmetric(
                        horizontal: 12,
                        vertical: 9,
                      ),
                    ),
                ],
              ),
            ),
          ),
          actions: <Widget>[
            if (_id != null && !_loading && (!_ready || _revisionConflict))
              ShadButton.outline(
                onPressed: _saving ? null : _load,
                child: const Text('重新载入'),
              ),
            ShadButton.ghost(
              onPressed: _saving ? null : () => Navigator.pop(context),
              child: Text(_readOnly ? '关闭' : '取消'),
            ),
            if (!_readOnly && _ready)
              ShadButton(
                onPressed: _loading || _saving || _revisionConflict
                    ? null
                    : _save,
                child: KbBusyLabel(
                  busy: _saving,
                  label: '保存技能',
                  busyLabel: '正在保存',
                ),
              ),
          ],
        ),
      ),
    );
  }
}
