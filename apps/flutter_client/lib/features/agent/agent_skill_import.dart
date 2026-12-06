import 'package:desktop_drop/desktop_drop.dart';
import 'package:dio/dio.dart';
import 'package:file_selector/file_selector.dart';
// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../data/api_client.dart';
import '../../ui/core/ui_core.dart';
import 'agent_protocol.dart';
import 'agent_skill_api.dart';
import 'agent_skill_document.dart';
import 'agent_ui_kit.dart';

int? _skillUploadLimit(String name) {
  final lower = name.toLowerCase();
  if (lower.endsWith('.zip')) return maxSkillZipBytes;
  if (lower.endsWith('.md') || lower.endsWith('.markdown')) {
    return maxSkillFileBytes;
  }
  return null;
}

Future<void> uploadAgentSkillFile(
  ApiClient api,
  XFile file, {
  bool Function()? sessionCurrent,
}) async {
  final length = await file.length();
  final limit = _skillUploadLimit(file.name);
  if (limit == null || length <= 0 || length > limit) {
    throw const ApiException(message: '文件为空或超过体积上限。');
  }
  final bytes = await file.readAsBytes();
  if (bytes.isEmpty || bytes.length > limit) {
    throw const ApiException(message: '文件为空或超过体积上限。');
  }
  final form = FormData.fromMap({
    'file': MultipartFile.fromBytes(bytes, filename: file.name),
  });
  if (sessionCurrent?.call() == false) {
    throw const ApiException(message: '登录已变更，请重新打开这版技能。');
  }
  await api.post('$agentSkillsPath/import', data: form);
}

class AgentSkillImport extends StatefulWidget {
  const AgentSkillImport({super.key, required this.api, this.pickFile});
  final ApiClient api;
  final Future<XFile?> Function()? pickFile;

  @override
  State<AgentSkillImport> createState() => _AgentSkillImportState();
}

class _AgentSkillImportState extends State<AgentSkillImport> {
  final _url = TextEditingController();
  final _selected = <String>{}, _installed = <String>{};
  List<Map<String, dynamic>> _candidates = [];
  XFile? _file;
  String? _canonical, _error, _progress;
  bool _fileTab = false, _dragging = false, _busy = false;

  @override
  void dispose() {
    _url.dispose();
    super.dispose();
  }

  bool _available(Map<String, dynamic> item) =>
      item['alreadyInstalled'] != true &&
      item['conflictWithBuiltIn'] != true &&
      !_installed.contains(item['skillPath']);

  Set<String> get _availablePaths => {
    for (final item in _candidates)
      if (_available(item)) item['skillPath'] as String,
  };

  String _failure(Object error) {
    if (error is! ApiException) return '操作未确认，请重新读取技能后重试。';
    if (isUpstreamTimeoutError(error)) return upstreamTimeoutMessage;
    return switch (error.code) {
      'operation_conflict' => '已存在同名技能，请先处理重名技能。',
      'payload_too_large' => '文件或解压后的技能超过体积上限。',
      'dependency_unavailable' => '暂时无法连接远程来源，请确认仓库公开。',
      'invalid_input' => '未找到有效的标准 SKILL.md，请检查文件或公开链接。',
      _ => error.message,
    };
  }

  Future<void> _chooseFile() async {
    if (_busy) return;
    setState(() => _busy = true);
    try {
      final file =
          await (widget.pickFile?.call() ??
              openFile(
                acceptedTypeGroups: const [
                  XTypeGroup(
                    label: '技能文件',
                    extensions: ['md', 'markdown', 'zip'],
                  ),
                ],
              ));
      if (file != null && mounted) await _checkFile(file);
    } on Exception {
      if (mounted) setState(() => _error = '无法读取文件，请重新选择。');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _checkFile(XFile file) async {
    final limit = _skillUploadLimit(file.name);
    final length = limit == null ? 0 : await file.length();
    if (!mounted) return;
    setState(() {
      _error = switch (limit) {
        null => '请选择 Markdown 或 ZIP 技能文件。',
        _ when length == 0 => '所选文件为空。',
        _ when length > limit => '文件超过体积上限。',
        _ => null,
      };
      _file = _error == null ? file : null;
    });
  }

  Future<void> _drop(XFile file) async {
    if (_busy) return;
    setState(() {
      _busy = true;
      _dragging = false;
    });
    try {
      await _checkFile(file);
    } on Exception {
      if (mounted) setState(() => _error = '无法读取文件，请重新选择。');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _importFile() async {
    final file = _file;
    if (file == null || _busy) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await uploadAgentSkillFile(widget.api, file);
      if (mounted) Navigator.pop(context);
    } on Exception catch (error) {
      if (mounted) setState(() => _error = _failure(error));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _inspect() async {
    if (_busy) return;
    final raw = _url.text.trim();
    final uri = Uri.tryParse(raw);
    final repo =
        RegExp(r'^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,99}/[a-zA-Z0-9_.-]{1,100}$')
            .hasMatch(raw) &&
        !raw.split('/').any((part) => part == '.' || part == '..');
    if (raw.length > 1024 ||
        (!repo &&
            (uri?.scheme != 'https' ||
                uri!.host.isEmpty ||
                uri.userInfo.isNotEmpty))) {
      setState(() => _error = '请输入公开 HTTPS 链接或 GitHub owner/repo。');
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
      _canonical = null;
      _candidates = [];
      _selected.clear();
      _installed.clear();
    });
    try {
      final result = agentMap(
        await widget.api.post(
          '$agentSkillsPath/inspect-url',
          data: {'url': raw},
        ),
      );
      final canonical = result['canonicalUrl'];
      final candidates = agentList(result['skills']);
      if (canonical is! String ||
          candidates.any((item) => item['skillPath'] is! String)) {
        throw const FormatException('导入目录响应无效');
      }
      if (!mounted) return;
      setState(() {
        _canonical = canonical;
        _candidates = candidates;
        final choices = _availablePaths;
        if (choices.length == 1) _selected.add(choices.single);
      });
    } on Exception catch (error) {
      if (mounted) setState(() => _error = _failure(error));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _importUrl() async {
    final url = _canonical;
    final paths = _availablePaths.where(_selected.contains).toList();
    if (url == null || _busy || paths.isEmpty) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    var done = 0;
    try {
      for (final path in paths) {
        if (!mounted) return;
        setState(() => _progress = '正在导入 ${done + 1} / ${paths.length}');
        await widget.api.post(
          '$agentSkillsPath/import-url',
          data: {'url': url, 'skillPath': path},
        );
        if (!mounted) return;
        setState(() {
          _installed.add(path);
          _selected.remove(path);
        });
        done++;
      }
      if (mounted) Navigator.pop(context);
    } on Exception catch (error) {
      if (mounted) {
        setState(
          () => _error = done == 0
              ? _failure(error)
              : '已导入 $done 项。其余导入失败。${_failure(error)}',
        );
      }
    } finally {
      if (mounted) {
        setState(() {
          _busy = false;
          _progress = null;
        });
      }
    }
  }

  List<Widget> _urlTab() {
    final available = _availablePaths;
    return <Widget>[
      Row(
        children: <Widget>[
          Expanded(
            child: TextField(
              controller: _url,
              enabled: !_busy,
              decoration: const InputDecoration(labelText: '公开链接或 owner/repo'),
              onChanged: (_) => setState(() {
                _error = _canonical = null;
                _candidates = [];
                _selected.clear();
                _installed.clear();
              }),
              onSubmitted: (_) => _inspect(),
            ),
          ),
          const SizedBox(width: 8),
          ShadButton.outline(
            size: ShadButtonSize.sm,
            onPressed: _busy ? null : _inspect,
            child: const Text('检测链接'),
          ),
        ],
      ),
      if (_canonical != null && _candidates.isEmpty)
        const Padding(
          padding: EdgeInsets.only(top: 10),
          child: Text('没有找到可导入的技能。'),
        ),
      if (available.length > 1)
        Align(
          alignment: Alignment.centerLeft,
          child: Padding(
            padding: const EdgeInsets.only(top: 6),
            child: ShadButton.ghost(
              size: ShadButtonSize.sm,
              onPressed: _busy
                  ? null
                  : () => setState(() {
                      if (_selected.length == available.length) {
                        _selected.clear();
                      } else {
                        _selected.addAll(available);
                      }
                    }),
              child: Text(
                _selected.length == available.length ? '取消全选' : '全选可导入技能',
              ),
            ),
          ),
        ),
      for (final item in _candidates)
        CheckboxListTile(
          contentPadding: EdgeInsets.zero,
          controlAffinity: ListTileControlAffinity.leading,
          title: Text('${item['name']}'),
          subtitle: Text(
            [
              '${item['description']}',
              if (item['conflictWithBuiltIn'] == true)
                '与内置技能重名'
              else if (!_available(item))
                '已安装',
            ].join(' · '),
          ),
          value: _selected.contains(item['skillPath']),
          onChanged: _busy || !_available(item)
              ? null
              : (checked) {
                  final path = item['skillPath'] as String;
                  setState(() {
                    if (checked == true) {
                      _selected.add(path);
                    } else {
                      _selected.remove(path);
                    }
                  });
                },
        ),
    ];
  }

  Widget _filePicker() {
    final kb = context.kb;
    return DropTarget(
      onDragEntered: (_) {
        if (!_busy) setState(() => _dragging = true);
      },
      onDragExited: (_) => setState(() => _dragging = false),
      onDragDone: (details) {
        if (details.files.isNotEmpty) _drop(details.files.first);
      },
      child: Container(
        padding: const EdgeInsets.all(24),
        decoration: BoxDecoration(
          color: _dragging ? kb.accentSoft : kb.well.withValues(alpha: 0.45),
          borderRadius: kb.borderRadiusTile,
          border: Border.all(
            color: _dragging ? kb.amber : kb.hairline,
            width: _dragging ? 1.5 : 0.5,
          ),
        ),
        child: Column(
          children: <Widget>[
            Icon(
              LucideIcons.upload,
              size: 20,
              color: _dragging ? kb.amber : kb.fgMuted,
            ),
            const SizedBox(height: 8),
            Text(
              _file?.name ?? '拖入一个 SKILL.md 或 ZIP 技能包',
              style: kb.uiTextStyle(
                fontSize: 13,
                fontWeight: FontWeight.w500,
                color: kb.fg,
              ),
            ),
            const SizedBox(height: 10),
            ShadButton.outline(
              size: ShadButtonSize.sm,
              onPressed: _busy ? null : _chooseFile,
              child: const Text('选择技能文件'),
            ),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return ensureKbShadTheme(
      context,
      child: PopScope(
        canPop: !_busy,
        child: AlertDialog(
          title: const Text('导入技能'),
          content: SizedBox(
            width: 560,
            child: SingleChildScrollView(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                mainAxisSize: MainAxisSize.min,
                children: <Widget>[
                  Align(
                    alignment: Alignment.centerLeft,
                    child: ShadTabs<bool>(
                      value: _fileTab,
                      onChanged: (value) {
                        if (!_busy) {
                          setState(() {
                            _fileTab = value;
                            _error = null;
                          });
                        }
                      },
                      tabs: const <ShadTab<bool>>[
                        ShadTab<bool>(value: false, child: Text('网址')),
                        ShadTab<bool>(value: true, child: Text('文件')),
                      ],
                    ),
                  ),
                  const SizedBox(height: 14),
                  if (_fileTab) _filePicker() else ..._urlTab(),
                  if (_busy && _progress == null)
                    const KbLoadingStatus('正在处理导入…'),
                  if (_progress case final progress?)
                    Padding(
                      padding: const EdgeInsets.only(top: 8),
                      child: _busy ? KbLoadingStatus(progress) : Text(progress),
                    ),
                  if (_error case final error?)
                    KbBanner(
                      message: error,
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
            ShadButton.ghost(
              onPressed: _busy ? null : () => Navigator.pop(context),
              child: const Text('关闭'),
            ),
            ShadButton(
              onPressed: _busy
                  ? null
                  : _fileTab
                  ? (_file == null ? null : _importFile)
                  : (_selected.isEmpty ? null : _importUrl),
              child: Text(_fileTab ? '导入文件' : '导入所选技能'),
            ),
          ],
        ),
      ),
    );
  }
}
