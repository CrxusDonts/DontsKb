import 'package:flutter/foundation.dart' show listEquals;
// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../data/api_client.dart';
import '../../ui/core/ui_core.dart';
import 'agent_effort_options.dart';
import 'agent_model_editor_draft.dart';
import 'agent_model_effort_section.dart';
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

class _AgentModelEditorState extends State<AgentModelEditor> {
  final _fields = {
    for (final field in [
      'name',
      'modelName',
      'maxOutputTokens',
      'contextWindowTokens',
      'requestTimeoutSeconds',
    ])
      field: TextEditingController(),
  };
  late Map<String, dynamic>? _profile = widget.profile;
  late Map<String, Object?> _initial;
  List<String> _initialCustomEfforts = const <String>[];
  List<String> _customEfforts = const <String>[];
  String? _initialDefaultEffort;
  String? _defaultEffort;
  Map<String, Object?>? _pending;
  String? _error;
  bool _busy = false, _conflict = false, _closing = false;
  bool _enabled = true, _summary = false;
  AgentModelVisionOption _vision = AgentModelVisionOption.unknown;

  bool get _locked => _busy || _pending != null || _conflict;
  String get _apiStyle =>
      '${widget.provider['apiStyle'] ?? ''}'.trim().toLowerCase();
  bool get _isGemini => _apiStyle == 'gemini';

  List<String> get _allowedEfforts =>
      allowedAgentEfforts(_apiStyle, _text('modelName'));

  AgentGeminiThinkingMode get _geminiMode =>
      agentGeminiThinkingMode(_text('modelName'));

  bool get _geminiExplicitlyUnsupported =>
      _isGemini &&
      _text('modelName').isNotEmpty &&
      _geminiMode == AgentGeminiThinkingMode.unsupported;

  bool get _thinkingSupported =>
      _apiStyle == 'responses' ||
      (_isGemini && _geminiMode != AgentGeminiThinkingMode.unsupported);

  AgentResolvedEfforts get _autoPreview => resolveAgentModelEfforts(
    apiStyle: _apiStyle,
    modelName: _text('modelName'),
  );

  List<String> get _sanitizedCustomEfforts {
    final allowed = _allowedEfforts;
    if (allowed.isEmpty || _customEfforts.isEmpty) return const <String>[];
    return canonicalizeAgentEfforts(_customEfforts.where(allowed.contains));
  }

  AgentResolvedEfforts get _resolvedEfforts => resolveAgentModelEfforts(
    apiStyle: _apiStyle,
    modelName: _text('modelName'),
    configuredSupportedEfforts: _sanitizedCustomEfforts,
  );

  @override
  void initState() {
    super.initState();
    _populate();
    _fields['modelName']!.addListener(_onModelNameChanged);
  }

  void _onModelNameChanged() {
    if (!mounted) return;
    setState(() {
      _reconcileDefaultEffort();
      _error = null;
    });
  }

  void _populate() {
    final defaultSummary = _profile == null && _isGemini;
    _initial = {
      ...agentModelProfileBody(_profile),
      if (_profile == null) 'reasoningSummary': defaultSummary,
    };
    for (final entry in _fields.entries) {
      final value = _initial[entry.key];
      entry.value.text = value?.toString() ?? '';
    }
    _initialCustomEfforts = canonicalizeAgentEfforts(
      _initial['supportedEfforts'] as List?,
    );
    _customEfforts = List<String>.of(_initialCustomEfforts);
    _initialDefaultEffort = normalizeAgentEffort(
      _initial['reasoningEffort'] as String?,
    );
    _defaultEffort = _initialDefaultEffort;
    _enabled = _initial['enabled'] == true;
    _summary = _initial['reasoningSummary'] == true;
    _vision = AgentModelVisionOption.values.singleWhere(
      (vision) => vision.value == _initial['supportsVision'],
    );
  }

  void _reconcileDefaultEffort() {
    if (_defaultEffort == null) return;
    final effective = _thinkingSupported
        ? _resolvedEfforts.efforts
        : const <String>[];
    if (!effective.contains(_defaultEffort)) {
      _defaultEffort = null;
    }
  }

  @override
  void dispose() {
    _fields['modelName']?.removeListener(_onModelNameChanged);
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
      !listEquals(_customEfforts, _initialCustomEfforts) ||
      _defaultEffort != _initialDefaultEffort ||
      _fields.entries.any((entry) {
        final value = _initial[entry.key];
        return entry.value.text != (value?.toString() ?? '');
      });

  Future<void> _close() async {
    if (_busy || _closing) return;
    if (_dirty || _pending != null) {
      _closing = true;
      final confirmed = await showKbDialog<bool>(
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

  void _applyPreset(AgentEffortPreset preset) {
    if (_locked || !_thinkingSupported) return;
    setState(() {
      _customEfforts = preset.isAuto
          ? const <String>[]
          : canonicalizeAgentEfforts(preset.efforts);
      _reconcileDefaultEffort();
      _error = null;
    });
  }

  void _toggleEffort(String effort) {
    if (_locked || !_thinkingSupported) return;
    final allowed = _allowedEfforts;
    if (!allowed.contains(effort)) return;
    setState(() {
      final base = _sanitizedCustomEfforts.isNotEmpty
          ? Set<String>.of(_sanitizedCustomEfforts)
          : Set<String>.of(_autoPreview.efforts.where(allowed.contains));
      if (!base.remove(effort)) {
        base.add(effort);
      }
      _customEfforts = canonicalizeAgentEfforts(base);
      _reconcileDefaultEffort();
      _error = null;
    });
  }

  Map<String, Object?>? _draft() {
    final result = buildAgentModelProfileDraft(
      name: _text('name'),
      modelName: _text('modelName'),
      outputText: _text('maxOutputTokens'),
      contextWindowText: _text('contextWindowTokens'),
      timeoutText: _text('requestTimeoutSeconds'),
      isGemini: _isGemini,
      thinkingSupported: _thinkingSupported,
      sanitizedCustomEfforts: _sanitizedCustomEfforts,
      effectiveEfforts: _resolvedEfforts.efforts,
      defaultEffort: _defaultEffort,
      summary: _summary,
      enabled: _enabled,
      vision: _vision,
      baseRevision: _initial['baseRevision'],
      providerId: widget.provider['id'],
    );
    if (result.error case final problem?) {
      setState(() => _error = problem);
      return null;
    }
    return result.body;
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
    final showReasoningControls =
        _apiStyle == 'responses' || _apiStyle == 'gemini';
    final thinkingSupported = _thinkingSupported;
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
                                if (showReasoningControls)
                                  SettingsRow(
                                    title: '显示推理摘要',
                                    description: _geminiExplicitlyUnsupported
                                        ? '当前模型不支持思考强度配置'
                                        : null,
                                    trailing: ShadSwitch(
                                      key: const ValueKey(
                                        'agent-model-reasoning-summary-switch',
                                      ),
                                      value: thinkingSupported && _summary,
                                      enabled: !_locked && thinkingSupported,
                                      onChanged: (value) =>
                                          setState(() => _summary = value),
                                    ),
                                  ),
                              ],
                            ),
                            if (showReasoningControls)
                              AgentModelThinkingConfigSection(
                                isGemini: _isGemini,
                                geminiExplicitlyUnsupported:
                                    _geminiExplicitlyUnsupported,
                                modelName: _text('modelName'),
                                allowedEfforts: _allowedEfforts,
                                autoPreview: _autoPreview,
                                sanitizedCustomEfforts: _sanitizedCustomEfforts,
                                resolvedEfforts: _resolvedEfforts,
                                thinkingSupported: thinkingSupported,
                                defaultEffort: _defaultEffort,
                                locked: _locked,
                                onApplyPreset: _applyPreset,
                                onToggleEffort: _toggleEffort,
                                onDefaultEffortChanged: (next) {
                                  setState(() {
                                    _defaultEffort = next;
                                    _error = null;
                                  });
                                },
                              ),
                            const SizedBox(height: 10),
                            KbSelect<AgentModelVisionOption>(
                              key: ValueKey(_initial['baseRevision']),
                              label: '图片输入能力',
                              value: _vision,
                              enabled: !_locked,
                              options: <KbSelectOption<AgentModelVisionOption>>[
                                for (final option
                                    in AgentModelVisionOption.values)
                                  KbSelectOption<AgentModelVisionOption>(
                                    value: option,
                                    label: option.label,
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
                            const SizedBox(height: 6),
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
