// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';
import 'package:uuid/uuid.dart';

import '../../data/api_client.dart';
import '../../ui/core/ui_core.dart';
import 'agent_model_profiles.dart';
import 'agent_ui_kit.dart';

class AgentModelEditor extends StatefulWidget {
  const AgentModelEditor({
    super.key,
    required this.api,
    required this.provider,
    this.profile,
  });
  final ApiClient api;
  final Map<String, dynamic> provider;
  final Map<String, dynamic>? profile;

  @override
  State<AgentModelEditor> createState() => _AgentModelEditorState();
}

enum _Vision {
  unknown('未知', null),
  supported('支持', true),
  unsupported('不支持', false);

  const _Vision(this.label, this.value);
  final String label;
  final bool? value;
}

class _AgentModelEditorState extends State<AgentModelEditor> {
  final _fields = {
    for (final field in [
      'name',
      'modelName',
      'supportedEfforts',
      'reasoningEffort',
      'maxOutputTokens',
      'contextWindowTokens',
      'requestTimeoutSeconds',
    ])
      field: TextEditingController(),
  };
  late Map<String, dynamic>? _profile = widget.profile;
  late Map<String, Object?> _initial;
  Map<String, Object?>? _pending;
  String? _error;
  bool _busy = false, _conflict = false, _closing = false;
  bool _enabled = true, _summary = false;
  _Vision _vision = _Vision.unknown;

  bool get _locked => _busy || _pending != null || _conflict;

  @override
  void initState() {
    super.initState();
    _populate();
  }

  void _populate() {
    _initial = agentModelProfileBody(_profile);
    for (final entry in _fields.entries) {
      final value = _initial[entry.key];
      entry.value.text = value is List
          ? value.join(',')
          : value?.toString() ?? '';
    }
    _enabled = _initial['enabled'] == true;
    _summary = _initial['reasoningSummary'] == true;
    _vision = _Vision.values.singleWhere(
      (vision) => vision.value == _initial['supportsVision'],
    );
  }

  @override
  void dispose() {
    for (final field in _fields.values) {
      field.dispose();
    }
    _pending = null;
    super.dispose();
  }

  bool get _dirty =>
      _enabled != _initial['enabled'] ||
      _summary != _initial['reasoningSummary'] ||
      _vision.value != _initial['supportsVision'] ||
      _fields.entries.any((entry) {
        final value = _initial[entry.key];
        return entry.value.text !=
            (value is List ? value.join(',') : value?.toString() ?? '');
      });

  Future<void> _close() async {
    if (_busy || _closing) return;
    if (_dirty || _pending != null) {
      _closing = true;
      final confirmed = await showDialog<bool>(
        context: context,
        builder: (context) => ensureKbShadTheme(
          context,
          child: AlertDialog(
            title: Text(_pending == null ? '放弃本次编辑？' : '保存尚未确认'),
            content: _pending == null ? null : const Text('关闭后可在模型列表核对结果。'),
            actions: <Widget>[
              ShadButton.ghost(
                onPressed: () => Navigator.pop(context, false),
                child: const Text('继续编辑'),
              ),
              ShadButton(
                onPressed: () => Navigator.pop(context, true),
                child: const Text('关闭编辑'),
              ),
            ],
          ),
        ),
      );
      _closing = false;
      if (confirmed != true) return;
    }
    if (mounted) Navigator.pop(context);
  }

  String _text(String field) => _fields[field]!.text.trim();

  Map<String, Object?>? _draft() {
    final name = _text('name');
    final model = _text('modelName');
    final outputText = _text('maxOutputTokens');
    final output = int.tryParse(outputText);
    final contextWindowText = _text('contextWindowTokens');
    final contextWindow = int.tryParse(contextWindowText);
    final timeout = int.tryParse(_text('requestTimeoutSeconds'));
    final effort = _text('reasoningEffort');
    final supported = _text('supportedEfforts')
        .split(',')
        .map((word) => word.trim())
        .where((word) => word.isNotEmpty)
        .toSet()
        .toList();

    String? problem;
    if (name.isEmpty || model.isEmpty) {
      problem = '请填写配置名称和模型标识。';
    } else if (widget.provider['apiStyle'] == 'gemini' &&
        (!RegExp(r'^[A-Za-z0-9_-][A-Za-z0-9._-]*$').hasMatch(model) ||
            model.contains('..'))) {
      problem = '请填写模型标识，例如 gemini-flash-latest。';
    } else if (effort.isNotEmpty && !supported.contains(effort)) {
      problem = '推理强度须列在已支持的推理强度中。';
    } else if ((outputText.isNotEmpty &&
            (output == null || output < 1 || output > 2147483647)) ||
        timeout == null ||
        timeout < 30 ||
        timeout > 600) {
      problem = '最大输出 token 须为正整数，请求超时须为 30–600 秒。';
    } else if (contextWindowText.isNotEmpty &&
        (contextWindow == null ||
            contextWindow < 8192 ||
            contextWindow > 4000000)) {
      problem = '上下文窗口须为 8192–4000000 的整数。';
    } else if (contextWindow != null && contextWindow <= (output ?? 16384)) {
      problem = '上下文窗口须大于最大输出 token（当前有效值 ${output ?? 16384}）。';
    }
    if (problem != null) {
      setState(() => _error = problem);
      return null;
    }
    return {
      'operationId': const Uuid().v4(),
      'baseRevision': _initial['baseRevision'],
      'name': name,
      'providerId': widget.provider['id'],
      'modelName': model,
      'enabled': _enabled,
      'reasoningSummary': _summary,
      'reasoningEffort': effort.isEmpty ? null : effort,
      'maxOutputTokens': output,
      'contextWindowTokens': contextWindow,
      'requestTimeoutSeconds': timeout,
      'supportedEfforts': supported,
      'supportsVision': _vision.value,
    };
  }

  Future<void> _save() async {
    if (_busy || _conflict) return;
    final body = _pending ?? _draft();
    if (body == null) return;
    setState(() {
      _busy = true;
      _error = null;
      _pending = body;
    });
    try {
      final id = _profile?['id'] as String?;
      if (id == null) {
        await widget.api.post(agentModelProfilesPath, data: body);
      } else {
        await widget.api.put(agentModelProfilePath(id), data: body);
      }
      if (mounted) {
        _pending = null;
        Navigator.pop(context, true);
      }
    } on ApiException catch (failure) {
      if (!mounted) return;
      setState(() {
        if (agentModelMutationRejected(failure)) _pending = null;
        _conflict = failure.code == 'revision_conflict';
        _error = _conflict
            ? '其他设备已修改此配置，输入已保留。'
            : _pending == null
            ? '配置未保存，请检查输入。'
            : '保存尚未确认，重试会沿用原操作。';
      });
    } on Exception {
      if (mounted) setState(() => _error = '保存尚未确认，重试会沿用原操作。');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _reload() async {
    if (_busy) return;
    setState(() => _busy = true);
    try {
      final catalog = await readAgentModelCatalog(widget.api);
      if (!mounted) return;
      final id = _profile?['id'];
      final current = catalog.items
          .where((row) => row['id'] == id && row['archived'] != true)
          .firstOrNull;
      if (current == null) {
        setState(() => _error = '此配置已归档或不可用。');
        return;
      }
      setState(() {
        _profile = current;
        _populate();
        _error = null;
        _conflict = false;
      });
    } on Exception {
      if (mounted) setState(() => _error = '无法读取最新配置，原输入已保留。');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Widget _field(
    String field,
    String label, {
    int? limit,
    String? hint,
    String? placeholder,
  }) {
    final numeric =
        field == 'requestTimeoutSeconds' ||
        field == 'maxOutputTokens' ||
        field == 'contextWindowTokens';
    return Padding(
      padding: const EdgeInsets.only(top: 10),
      child: TextField(
        controller: _fields[field],
        enabled: !_locked,
        autocorrect: field == 'name',
        enableSuggestions: field == 'name',
        keyboardType: numeric ? TextInputType.number : TextInputType.text,
        maxLength: limit,
        decoration: InputDecoration(
          labelText: label,
          hintText: placeholder,
          helperText: hint,
          helperMaxLines: 2,
          counterText: '',
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return ensureKbShadTheme(
      context,
      child: PopScope(
        canPop: false,
        onPopInvokedWithResult: (didPop, _) {
          if (!didPop) _close();
        },
        child: AlertDialog(
          title: Text(_profile == null ? '添加模型' : '编辑模型'),
          content: SizedBox(
            width: 570,
            child: SingleChildScrollView(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                mainAxisSize: MainAxisSize.min,
                children: <Widget>[
                  Text('服务商 · ${widget.provider['name']}'),
                  _field('name', '名称', limit: 80),
                  _field('modelName', '模型标识', limit: 200),
                  const SizedBox(height: 12),
                  ShadAccordion<String>(
                    children: <Widget>[
                      ShadAccordionItem<String>(
                        value: 'advanced',
                        title: const Text('高级设置'),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: <Widget>[
                            SettingsGroup(
                              margin: const EdgeInsets.only(top: 6, bottom: 8),
                              children: <Widget>[
                                SettingsRow(
                                  title: '允许新任务',
                                  trailing: ShadSwitch(
                                    value: _enabled,
                                    enabled: !_locked,
                                    onChanged: (value) =>
                                        setState(() => _enabled = value),
                                  ),
                                ),
                                if (widget.provider['apiStyle'] == 'responses')
                                  SettingsRow(
                                    title: '显示推理摘要',
                                    trailing: ShadSwitch(
                                      value: _summary,
                                      enabled: !_locked,
                                      onChanged: (value) =>
                                          setState(() => _summary = value),
                                    ),
                                  ),
                              ],
                            ),
                            if (widget.provider['apiStyle'] == 'responses') ...[
                              _field(
                                'supportedEfforts',
                                '已支持的推理强度',
                                hint: '多个值用逗号分隔。',
                              ),
                              _field('reasoningEffort', '推理强度'),
                            ],
                            const SizedBox(height: 10),
                            DropdownButtonFormField<_Vision>(
                              key: ValueKey(_initial['baseRevision']),
                              initialValue: _vision,
                              decoration: const InputDecoration(
                                labelText: '图片输入能力',
                              ),
                              items: <DropdownMenuItem<_Vision>>[
                                for (final option in _Vision.values)
                                  DropdownMenuItem<_Vision>(
                                    value: option,
                                    child: Text(option.label),
                                  ),
                              ],
                              onChanged: _locked
                                  ? null
                                  : (value) {
                                      if (value != null) {
                                        setState(() => _vision = value);
                                      }
                                    },
                            ),
                            _field('maxOutputTokens', '最大输出 token', hint: '自动'),
                            _field(
                              'contextWindowTokens',
                              '上下文窗口（tokens）',
                              placeholder: '留空自动（按模型推断）',
                              hint: '如 128000 / 200000；达到约 75%~80% 或超限时自动压缩上下文',
                            ),
                            _field('requestTimeoutSeconds', '请求超时（秒）'),
                          ],
                        ),
                      ),
                    ],
                  ),
                  if (_busy) const AgentLoadingPlaceholder(lines: 1),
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
            if (_conflict)
              ShadButton.outline(
                onPressed: _busy ? null : _reload,
                child: const Text('重新读取并放弃本次修改'),
              ),
            ShadButton.ghost(
              onPressed: _busy ? null : _close,
              child: const Text('取消'),
            ),
            ShadButton(
              onPressed: _busy || _conflict ? null : _save,
              child: Text(_pending == null ? '保存模型' : '重试原保存'),
            ),
          ],
        ),
      ),
    );
  }
}
