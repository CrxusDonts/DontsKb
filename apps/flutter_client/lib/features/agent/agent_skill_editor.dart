import 'dart:convert';

// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shadcn_ui/shadcn_ui.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../data/api_client.dart';
import '../../ui/core/ui_core.dart';
import 'agent_protocol.dart';
import 'agent_skill_document.dart';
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
  final _files = <String, String>{};
  String _extra = '';
  String? _selected;
  Uri? _sourceLink;
  int? _revision;
  String? _error;
  bool _loading = false, _saving = false, _raw = false, _showFiles = false;
  bool _revisionConflict = false;
  late bool _readOnly = widget.skill?['builtin'] == true;
  String? get _id => widget.skill?['id'] as String?;
  bool get _ready => _id == null || _revision != null;
  SkillFields get _fields => (
    name: _name.text,
    description: _description.text,
    body: _instructions.text,
    extra: _extra,
  );

  @override
  void initState() {
    super.initState();
    if (_id != null) _load();
  }

  @override
  void dispose() {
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

  void _fillFields(SkillFields fields) {
    _name.text = fields.name;
    _description.text = fields.description;
    _instructions.text = fields.body;
    _extra = fields.extra;
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final data = agentMap(await widget.api.get(agentSkillPath(_id!)));
      final source = data['skillMd'];
      final revision = data['revision'];
      final files = agentList(data['files']);
      if (source is! String ||
          revision is! int ||
          files.any(
            (file) => file['path'] is! String || file['content'] is! String,
          )) {
        throw const FormatException('技能响应无效');
      }
      final fields = parseSkillFields(source);
      final reference = data['sourceRef'];
      final link = reference is String ? Uri.tryParse(reference) : null;
      if (!mounted) return;
      setState(() {
        _revision = revision;
        _revisionConflict = false;
        _readOnly = _readOnly || data['builtin'] == true;
        _source.text = source;
        _sourceLink =
            link?.scheme == 'https' &&
                link!.host.isNotEmpty &&
                link.userInfo.isEmpty
            ? link
            : null;
        _raw = _readOnly || fields == null;
        if (fields != null) _fillFields(fields);
        _files
          ..clear()
          ..addEntries(
            files.map(
              (file) =>
                  MapEntry(file['path'] as String, file['content'] as String),
            ),
          );
        _selectFile(_files.keys.firstOrNull);
      });
    } on Exception {
      if (mounted) setState(() => _error = '无法读取技能，请重试。');
    } finally {
      if (mounted) setState(() => _loading = false);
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

  void _selectFile(String? path) {
    _selected = path;
    _content.text = _files[path] ?? '';
  }

  void _addFile() {
    final path = _path.text.trim();
    final problem = _files.length >= maxSkillFiles
        ? '最多支持 $maxSkillFiles 个附带文件。'
        : skillFilePathError(path, _files.keys);
    setState(() {
      _error = problem;
      if (problem != null) return;
      _files[path] = '';
      _path.clear();
      _filter.clear();
      _selectFile(path);
    });
  }

  Future<void> _save() async {
    if (_readOnly || _saving || _loading || !_ready) return;
    final markdown = _raw ? _source.text : composeSkillMd(_fields);
    final markdownBytes = utf8.encode(markdown).length;
    final fields = _raw ? parseSkillFields(markdown) : _fields;
    if (fields != null) {
      final problem = skillFieldError(fields);
      if (problem != null) {
        setState(() => _error = problem);
        return;
      }
    }
    if (markdown.trim().isEmpty || markdownBytes > maxSkillFileBytes) {
      setState(() => _error = 'SKILL.md 须非空且不超过 512 KiB。');
      return;
    }
    var total = markdownBytes;
    for (final file in _files.entries) {
      final size = utf8.encode(file.value).length;
      if (size > maxSkillFileBytes) {
        setState(() => _error = '「${file.key}」超过 512 KiB。');
        return;
      }
      total += size;
    }
    if (total > maxSkillTotalBytes) {
      setState(() => _error = '技能总大小超过 10 MiB。');
      return;
    }
    setState(() {
      _saving = true;
      _error = null;
    });
    final id = _id;
    final data = {
      'skillMd': markdown,
      'files': [
        for (final file in _files.entries)
          {'path': file.key, 'content': file.value},
      ],
      if (id == null) 'enabled': true else 'baseRevision': _revision,
    };
    try {
      if (id == null) {
        await widget.api.post(agentSkillsPath, data: data);
      } else {
        await widget.api.put(agentSkillPath(id), data: data);
      }
      if (mounted) Navigator.pop(context, true);
    } on ApiException catch (failure) {
      if (!mounted) return;
      setState(() {
        _revisionConflict = failure.code == 'revision_conflict';
        _error = switch (failure.code) {
          'revision_conflict' => '技能已被其他窗口更新。重新载入会放弃本次编辑。',
          'operation_conflict' => '已存在同名技能，请更换名称。',
          'payload_too_large' => '技能内容超过体积上限。',
          _ => failure.message,
        };
      });
    } on Exception {
      if (mounted) setState(() => _error = '保存结果未确认，请重新读取后重试。');
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Widget _field(
    TextEditingController controller,
    String label, {
    int lines = 1,
    bool mono = false,
  }) {
    final kb = context.kb;
    final multiline = lines > 1;
    final outline = multiline
        ? OutlineInputBorder(
            borderRadius: kb.borderRadiusTile,
            borderSide: BorderSide(color: kb.hairline, width: 0.5),
          )
        : null;
    final focusedOutline = multiline
        ? OutlineInputBorder(
            borderRadius: kb.borderRadiusTile,
            borderSide: BorderSide(color: kb.amber, width: 1.2),
          )
        : null;
    return TextField(
      controller: controller,
      readOnly: _readOnly || _saving,
      minLines: lines,
      maxLines: lines == 1 ? 1 : null,
      style: mono
          ? kb.monoTextStyle(fontSize: 12.5, height: 1.55, color: kb.fg)
          : kb.uiTextStyle(fontSize: 13.5, height: 1.5, color: kb.fg),
      decoration: InputDecoration(
        labelText: label,
        border: outline,
        enabledBorder: outline,
        focusedBorder: focusedOutline,
      ),
    );
  }

  List<Widget> _mainTab() => <Widget>[
    if (!_readOnly)
      Align(
        alignment: Alignment.centerLeft,
        child: ShadTabs<bool>(
          value: _raw,
          onChanged: (value) {
            if (!_saving) _mode(value);
          },
          tabs: const <ShadTab<bool>>[
            ShadTab<bool>(value: false, child: Text('表单')),
            ShadTab<bool>(value: true, child: Text('源码')),
          ],
        ),
      ),
    const SizedBox(height: 12),
    if (_raw) ...<Widget>[
      _field(_source, 'SKILL.md 源码', lines: 8, mono: true),
      const SizedBox(height: 6),
      Align(
        alignment: Alignment.centerRight,
        child: ShadButton.outline(
          size: ShadButtonSize.sm,
          onPressed: () {
            Clipboard.setData(ClipboardData(text: _source.text));
            showKbToast(context, '已复制源码');
          },
          leading: const Icon(LucideIcons.copy, size: 13),
          child: const Text('复制源码'),
        ),
      ),
    ] else ...<Widget>[
      _field(_name, '技能名称'),
      const SizedBox(height: 12),
      _field(_description, '技能简介', lines: 2),
      const SizedBox(height: 12),
      _field(_instructions, '使用说明', lines: 5),
    ],
  ];

  List<Widget> _filesTab() {
    final filter = _filter.text.trim().toLowerCase();
    final visible = _files.keys
        .where((path) => path.toLowerCase().contains(filter))
        .toList();
    return <Widget>[
      if (!_readOnly)
        Row(
          children: <Widget>[
            Expanded(
              child: TextField(
                controller: _path,
                enabled: !_saving,
                decoration: const InputDecoration(
                  labelText: '文件路径',
                  hintText: 'references/guide.md',
                ),
                onSubmitted: (_) => _addFile(),
              ),
            ),
            const SizedBox(width: 8),
            ShadButton.outline(
              size: ShadButtonSize.sm,
              onPressed: _saving ? null : _addFile,
              child: const Text('添加文件'),
            ),
          ],
        ),
      if (_files.isEmpty)
        const KbEmptyState(icon: LucideIcons.fileCode, title: '暂无附带文件')
      else ...<Widget>[
        const SizedBox(height: 10),
        if (_files.length > 1) ...<Widget>[
          TextField(
            controller: _filter,
            onChanged: (_) => setState(() {}),
            decoration: const InputDecoration(labelText: '筛选附带文件'),
          ),
          const SizedBox(height: 10),
        ],
        if (visible.isEmpty)
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 8),
            child: Text(
              '没有匹配的附带文件',
              style: context.kb.uiTextStyle(
                fontSize: 12.5,
                color: context.kb.fgMuted,
              ),
            ),
          )
        else ...<Widget>[
          KbSelect<String>(
            key: ValueKey((_selected, filter)),
            label: '附带文件',
            value: visible.contains(_selected) ? _selected : null,
            enabled: !_saving,
            options: <KbSelectOption<String>>[
              for (final path in visible)
                KbSelectOption<String>(value: path, label: path),
            ],
            onChanged: _saving
                ? null
                : (path) => setState(() => _selectFile(path)),
          ),
          const SizedBox(height: 12),
          TextField(
            controller: _content,
            readOnly: _readOnly || _saving,
            minLines: 6,
            maxLines: null,
            onChanged: (value) {
              if (_selected case final path?) _files[path] = value;
            },
            decoration: InputDecoration(
              labelText: '文件内容',
              border: OutlineInputBorder(
                borderRadius: context.kb.borderRadiusTile,
                borderSide: BorderSide(color: context.kb.hairline, width: 0.5),
              ),
              enabledBorder: OutlineInputBorder(
                borderRadius: context.kb.borderRadiusTile,
                borderSide: BorderSide(color: context.kb.hairline, width: 0.5),
              ),
              focusedBorder: OutlineInputBorder(
                borderRadius: context.kb.borderRadiusTile,
                borderSide: BorderSide(color: context.kb.amber, width: 1.2),
              ),
            ),
          ),
        ],
        if (!_readOnly) ...<Widget>[
          const SizedBox(height: 8),
          Align(
            alignment: Alignment.centerRight,
            child: ShadButton.ghost(
              size: ShadButtonSize.sm,
              onPressed: _saving
                  ? null
                  : () => setState(() {
                      _files.remove(_selected);
                      _selectFile(_files.keys.firstOrNull);
                    }),
              child: const Text('移除附带文件'),
            ),
          ),
        ],
      ],
    ];
  }

  @override
  Widget build(BuildContext context) {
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
                          onChanged: (value) =>
                              setState(() => _showFiles = value),
                          tabs: <ShadTab<bool>>[
                            const ShadTab<bool>(
                              value: false,
                              child: Text('技能内容'),
                            ),
                            if (!_readOnly || _files.isNotEmpty)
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
                    const SizedBox(height: 12),
                    ...(_showFiles ? _filesTab() : _mainTab()),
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
