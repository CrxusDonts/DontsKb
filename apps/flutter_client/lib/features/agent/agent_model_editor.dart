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
  const AgentModelEditor({super.key, required this.api, this.profile});
  final ApiClient api;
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
      'baseUrl',
      'modelName',
      'apiKey',
      'supportedEfforts',
      'reasoningEffort',
      'maxOutputTokens',
      'requestTimeoutSeconds',
    ])
      field: TextEditingController(),
  };
  late Map<String, dynamic>? _profile = widget.profile;
  late Map<String, Object?> _initial;
  Map<String, Object?>? _pending;
  String? _error;
  bool _busy = false, _conflict = false, _showKey = false, _closing = false;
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
    _showKey = false;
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
        builder: (context) => ensureAgentShadTheme(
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
    final url = _text('baseUrl');
    final model = _text('modelName');
    final uri = Uri.tryParse(url);
    final loopback =
        uri?.scheme == 'http' &&
        const {'127.0.0.1', 'localhost', '::1'}.contains(uri?.host);
    final output = int.tryParse(_text('maxOutputTokens'));
    final timeout = int.tryParse(_text('requestTimeoutSeconds'));
    final effort = _text('reasoningEffort');
    final supported = _text('supportedEfforts')
        .split(',')
        .map((word) => word.trim())
        .where((word) => word.isNotEmpty)
        .toSet()
        .toList();
    final key = _fields['apiKey']!.text;

    String? problem;
    if (name.isEmpty || model.isEmpty) {
      problem = '请填写配置名称和模型标识。';
    } else if (uri == null ||
        (uri.scheme != 'https' && !loopback) ||
        uri.host.isEmpty ||
        uri.userInfo.isNotEmpty ||
        uri.hasQuery ||
        uri.hasFragment ||
        uri.path.replaceFirst(RegExp(r'/+$'), '').endsWith('/responses')) {
      problem = '请输入有效的 API 基础地址，不包含末尾的 /responses。';
    } else if ((key.isEmpty && _profile?['hasApiKey'] != true) ||
        RegExp(r'[\s\x00-\x1f\x7f]').hasMatch(key)) {
      problem = '请填写有效的 API Key。';
    } else if (effort.isNotEmpty && !supported.contains(effort)) {
      problem = '推理强度须列在已支持的推理强度中。';
    } else if (output == null ||
        output < 1 ||
        output > 2147483647 ||
        timeout == null ||
        timeout < 30 ||
        timeout > 600) {
      problem = '最大输出 token 须为正整数，请求超时须为 30–600 秒。';
    }
    if (problem != null) {
      setState(() => _error = problem);
      return null;
    }
    return {
      'operationId': const Uuid().v4(),
      'baseRevision': _initial['baseRevision'],
      'name': name,
      'baseUrl': url,
      'modelName': model,
      'apiKey': key.isEmpty ? null : key,
      'enabled': _enabled,
      'reasoningSummary': _summary,
      'reasoningEffort': effort.isEmpty ? null : effort,
      'maxOutputTokens': output,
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
        _fields['apiKey']!.clear();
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

  Widget _field(String field, String label, {int? limit, String? hint}) {
    final kb = context.kb;
    final secret = field == 'apiKey';
    final numeric =
        field == 'requestTimeoutSeconds' || field == 'maxOutputTokens';
    return Padding(
      padding: const EdgeInsets.only(top: 10),
      child: TextField(
        controller: _fields[field],
        enabled: !_locked,
        autocorrect: !secret && field == 'name',
        enableSuggestions: !secret && field == 'name',
        obscureText: secret && !_showKey,
        keyboardType: numeric ? TextInputType.number : TextInputType.text,
        maxLength: limit,
        decoration: InputDecoration(
          labelText: label,
          helperText: hint,
          counterText: '',
          suffixIcon: secret
              ? IconButton(
                  tooltip: _showKey ? '隐藏 API Key' : '显示 API Key',
                  onPressed: _locked
                      ? null
                      : () => setState(() => _showKey = !_showKey),
                  icon: Icon(
                    _showKey ? LucideIcons.eyeOff : LucideIcons.eye,
                    size: 16,
                    color: kb.fgMuted,
                  ),
                )
              : null,
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return ensureAgentShadTheme(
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
                  _field('name', '名称', limit: 80),
                  _field(
                    'baseUrl',
                    'API 基础地址',
                    limit: 2048,
                    hint: '填写基础地址，不包含末尾的 /responses。',
                  ),
                  _field('modelName', '模型标识', limit: 200),
                  _field(
                    'apiKey',
                    'API Key',
                    limit: 4096,
                    hint: _profile?['hasApiKey'] == true ? '留空保留现有 Key。' : null,
                  ),
                  const SizedBox(height: 12),
                  const SettingsGroup(
                    margin: EdgeInsets.only(bottom: 8),
                    children: <Widget>[
                      SettingsRow(
                        title: 'API 协议',
                        trailing: ShadBadge.secondary(
                          child: Text('Responses API'),
                        ),
                      ),
                    ],
                  ),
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
                            _field(
                              'supportedEfforts',
                              '已支持的推理强度',
                              hint: '多个值用逗号分隔。',
                            ),
                            _field('reasoningEffort', '推理强度'),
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
                            _field('maxOutputTokens', '最大输出 token'),
                            _field('requestTimeoutSeconds', '请求超时（秒）'),
                          ],
                        ),
                      ),
                    ],
                  ),
                  if (_busy) const AgentLoadingPlaceholder(lines: 1),
                  if (_error case final message?)
                    AgentStatusBanner(
                      message: message,
                      tone: KbStatusTone.danger,
                      margin: const EdgeInsets.only(top: 10),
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
