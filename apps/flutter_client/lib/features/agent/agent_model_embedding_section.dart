// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';
import 'package:uuid/uuid.dart';

import '../../data/api_client.dart';
import '../../ui/core/ui_core.dart';
import '../settings/settings_ui_helpers.dart';
import 'agent_embedding_api.dart';
import 'agent_model_profiles.dart';
import 'agent_ui_kit.dart';

/// Semantic retrieval embedding model configuration inside Model Settings.
///
/// Reuses existing non-archived model providers without duplicating API Key,
/// Base URL, or outbound proxy fields.
class AgentModelEmbeddingSection extends StatefulWidget {
  const AgentModelEmbeddingSection({
    super.key,
    required this.api,
    required this.providers,
    this.embedInGroup = false,
    this.reloadVersion = 0,
    this.onActiveProviderChanged,
  });

  final ApiClient api;
  final List<Map<String, dynamic>> providers;
  final bool embedInGroup;
  final int reloadVersion;
  final ValueChanged<String?>? onActiveProviderChanged;

  @override
  State<AgentModelEmbeddingSection> createState() =>
      _AgentModelEmbeddingSectionState();
}

class _AgentModelEmbeddingSectionState
    extends State<AgentModelEmbeddingSection> {
  final _uuid = const Uuid();
  final _modelController = TextEditingController();
  final _dimensionsController = TextEditingController();

  AgentEmbeddingSettingsView? _settings;
  AgentEmbeddingSettingsMutation? _pendingMutation;
  AgentEmbeddingTestResponse? _testResult;

  bool _loading = true, _loadFailed = false, _saving = false, _testing = false;
  bool _conflict = false, _savedNotice = false, _enabled = false;
  String? _selectedProviderId, _error, _reportedActiveProviderId;

  List<Map<String, dynamic>> get _activeProviders => [
    for (final provider in widget.providers)
      if (provider['archived'] != true &&
          kbNonEmptyString(provider['id']) != null)
        provider,
  ];

  Map<String, dynamic>? get _selectedProvider => _selectedProviderId == null
      ? null
      : _activeProviders
            .where((p) => p['id'] == _selectedProviderId)
            .firstOrNull;

  String? get _selectedApiStyle =>
      kbNonEmptyString(_selectedProvider?['apiStyle']) ??
      _settings?.providerApiStyle;

  bool get _busy => _loading || _saving || _testing;
  bool get _locked => _busy || _conflict || _pendingMutation != null;

  bool get _dirty {
    final view = _settings;
    if (view == null) return false;
    return _enabled != view.enabled ||
        _selectedProviderId != view.providerId ||
        kbNonEmptyString(_modelController.text) != view.modelName ||
        kbNonEmptyString(_dimensionsController.text) !=
            view.dimensions?.toString();
  }

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void didUpdateWidget(covariant AgentModelEmbeddingSection oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.api != widget.api) {
      _pendingMutation = null;
      _conflict = false;
      _load();
    } else if (oldWidget.reloadVersion != widget.reloadVersion &&
        !_busy &&
        !_dirty &&
        !_conflict &&
        _pendingMutation == null) {
      _load();
    }
  }

  @override
  void dispose() {
    _modelController.dispose();
    _dimensionsController.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    if (!mounted) return;
    setState(() {
      _loading = true;
      _loadFailed = false;
      _error = null;
      _conflict = false;
    });
    try {
      final view = await widget.api.getEmbeddingSettings();
      if (!mounted) return;
      setState(() {
        _settings = view;
        _loadFailed = false;
        _applyView(view);
      });
      _notifyActiveProvider(view.activeProviderId);
    } on Exception {
      if (!mounted) return;
      setState(() {
        _loadFailed = _settings == null;
        if (_settings != null) _error = '未能刷新语义检索配置，请稍后重试。';
      });
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  void _applyView(AgentEmbeddingSettingsView view) {
    _enabled = view.enabled;
    final id = view.providerId;
    _selectedProviderId =
        id != null && _activeProviders.any((p) => p['id'] == id) ? id : null;
    _modelController.text = view.modelName ?? '';
    _dimensionsController.text = view.dimensions?.toString() ?? '';
    _conflict = false;
    _pendingMutation = null;
    _error = null;
  }

  void _notifyActiveProvider(String? nextProviderId) {
    if (_reportedActiveProviderId == nextProviderId) return;
    _reportedActiveProviderId = nextProviderId;
    widget.onActiveProviderChanged?.call(nextProviderId);
  }

  void _clearFeedback() {
    _pendingMutation = null;
    _testResult = null;
    _savedNotice = false;
    _error = null;
  }

  void _toggleEnabled(bool value) {
    if (_locked) return;
    setState(() {
      _enabled = value;
      if (value && _selectedProviderId == null && _activeProviders.isNotEmpty) {
        _selectedProviderId = _activeProviders.first['id'] as String?;
      }
      _clearFeedback();
    });
  }

  Future<void> _runTest() async {
    if (_busy || _conflict) return;
    final provider = _selectedProvider;
    final dims = parseAgentEmbeddingDimensions(_dimensionsController.text);
    final problem = provider == null
        ? '请先选择一个可用的模型服务商。'
        : validateAgentEmbeddingModelName(
                _modelController.text,
                required: true,
              ) ??
              dims.error;
    if (problem != null) {
      return setState(() {
        _error = problem;
        _testResult = null;
      });
    }
    setState(() {
      _testing = true;
      _error = null;
      _testResult = null;
      _savedNotice = false;
    });
    try {
      final res = await widget.api.testEmbeddingSettings(
        AgentEmbeddingTestRequest(
          providerId: provider!['id'] as String,
          modelName: _modelController.text.trim(),
          dimensions: dims.value,
        ),
      );
      if (mounted) setState(() => _testResult = res);
    } on ApiException catch (e) {
      if (mounted) {
        setState(
          () => _error = e.message.isNotEmpty ? e.message : '连接测试请求失败，请检查配置。',
        );
      }
    } on Exception {
      if (mounted) setState(() => _error = '连接测试请求失败，请检查网络后重试。');
    } finally {
      if (mounted) setState(() => _testing = false);
    }
  }

  AgentEmbeddingSettingsMutation? _buildMutation() {
    final provider = _selectedProvider;
    final dims = parseAgentEmbeddingDimensions(_dimensionsController.text);
    final problem = (_enabled && provider == null)
        ? '启用语义检索前请选择一个可用的模型服务商。'
        : validateAgentEmbeddingModelName(
                _modelController.text,
                required: _enabled,
              ) ??
              dims.error;
    if (problem != null) {
      setState(() => _error = problem);
      return null;
    }
    return AgentEmbeddingSettingsMutation(
      operationId: _uuid.v4(),
      baseRevision: _settings?.revision ?? 1,
      enabled: _enabled,
      providerId: provider?['id'] as String?,
      modelName: kbNonEmptyString(_modelController.text),
      dimensions: dims.value,
    );
  }

  Future<void> _save() async {
    if (_busy || _conflict) return;
    final mutation = _pendingMutation ?? _buildMutation();
    if (mutation == null) return;
    setState(() {
      _saving = true;
      _error = null;
      _savedNotice = false;
      _pendingMutation = mutation;
    });
    try {
      final updated = await widget.api.updateEmbeddingSettings(mutation);
      if (!mounted) return;
      setState(() {
        _settings = updated;
        _applyView(updated);
        _savedNotice = true;
      });
      _notifyActiveProvider(updated.activeProviderId);
    } on ApiException catch (e) {
      if (!mounted) return;
      final isConflict =
          e.code != 'operation_conflict' &&
          (e.code == 'revision_conflict' || e.statusCode == 409);
      setState(() {
        if (isConflict) {
          _pendingMutation = null;
          _conflict = true;
          _error = null;
        } else if (agentModelMutationRejected(e)) {
          _pendingMutation = null;
          _error = e.message.isNotEmpty ? e.message : '语义检索配置未保存，请检查输入。';
        } else {
          _error = '保存尚未确认，重试会沿用原操作。';
        }
      });
    } on Exception {
      if (mounted) setState(() => _error = '保存尚未确认，重试会沿用原操作。');
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  String _rowDescription() => _settings != null
      ? agentEmbeddingSummary(_settings!, includeProgress: false)
      : _loading
      ? '正在读取语义检索配置…'
      : _loadFailed
      ? '未能读取语义检索配置，请点击重试。'
      : '复用下方服务商为长期记忆与历史任务提供语义检索，未启用时自动回退关键词检索。';

  Widget _banner(
    String message,
    KbStatusTone tone, {
    Key? key,
    EdgeInsetsGeometry margin = const EdgeInsets.only(top: 10),
    Widget? trailing,
    VoidCallback? onDismiss,
  }) => KbBanner(
    key: key,
    message: message,
    tone: tone,
    rounded: true,
    margin: margin,
    padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
    trailing: trailing,
    onDismiss: onDismiss,
  );

  Widget _buildModelAndDimensionsFields() {
    Widget field(
      Key key,
      String label,
      TextEditingController controller,
      String placeholder, {
      String? helper,
      int? maxLength,
      TextInputType? keyboardType,
    }) => Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      mainAxisSize: MainAxisSize.min,
      children: [
        SettingsFieldLabel(label, helper: helper),
        ShadInput(
          key: key,
          controller: controller,
          enabled: !_locked,
          autocorrect: false,
          enableSuggestions: false,
          maxLength: maxLength,
          keyboardType: keyboardType,
          placeholder: Text(placeholder),
          onChanged: (_) => setState(_clearFeedback),
        ),
      ],
    );
    final model = field(
      const ValueKey('agent-embedding-model-input'),
      '向量模型名称',
      _modelController,
      agentEmbeddingModelHint(_selectedApiStyle),
      maxLength: agentEmbeddingMaxModelLength,
    );
    final dims = field(
      const ValueKey('agent-embedding-dimensions-input'),
      '输出维度（可选）',
      _dimensionsController,
      '默认维度',
      helper: '64–4000，留空默认',
      keyboardType: TextInputType.number,
    );
    return LayoutBuilder(
      builder: (_, c) => c.hasBoundedWidth && c.maxWidth < 460
          ? Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              mainAxisSize: MainAxisSize.min,
              children: [model, const SizedBox(height: 10), dims],
            )
          : Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Expanded(flex: 3, child: model),
                const SizedBox(width: 10),
                Expanded(flex: 2, child: dims),
              ],
            ),
    );
  }

  List<Widget> _buildStatusBanners(AgentEmbeddingIndexStatus status) => [
    if (status.state == 'provider_unavailable')
      _banner(
        '原绑定服务商已归档或不可用，当前已自动回退关键词检索，请重新选择服务商或关闭语义检索。',
        KbStatusTone.warning,
      ),
    if (status.state == 'error' && status.lastErrorCode != null)
      _banner(
        '后台向量化受阻：${agentEmbeddingErrorMessage(status.lastErrorCode)}',
        KbStatusTone.danger,
      ),
    if (_testResult case final result?)
      _banner(
        result.ok
            ? '连接成功 · ${result.dimensions ?? '-'} 维 · ${result.latencyMs}ms'
            : agentEmbeddingErrorMessage(result.errorCode),
        result.ok ? KbStatusTone.success : KbStatusTone.danger,
        key: const ValueKey('agent-embedding-test-banner'),
      ),
    if (_conflict)
      _banner(
        '语义检索配置已在其他窗口更新，当前输入已保留。',
        KbStatusTone.warning,
        key: const ValueKey('agent-embedding-conflict-banner'),
        trailing: ShadButton.outline(
          size: ShadButtonSize.sm,
          onPressed: _busy ? null : _load,
          child: const Text('重新加载'),
        ),
      ),
    if (_error case final message?)
      _banner(
        message,
        _pendingMutation != null ? KbStatusTone.warning : KbStatusTone.danger,
        key: const ValueKey('agent-embedding-error-banner'),
        trailing: _pendingMutation != null
            ? ShadButton.outline(
                size: ShadButtonSize.sm,
                onPressed: _busy ? null : _save,
                child: const Text('重试原保存'),
              )
            : null,
      ),
    if (_savedNotice)
      _banner(
        '语义检索配置已保存。',
        KbStatusTone.success,
        key: const ValueKey('agent-embedding-saved-banner'),
        onDismiss: () => setState(() => _savedNotice = false),
      ),
  ];

  Widget _buildExpandedBody(BuildContext context) {
    final kb = context.kb;
    final view = _settings;
    final activeProviders = _activeProviders;
    final status = view?.status ?? AgentEmbeddingIndexStatus.disabled;
    final canTest =
        !_busy &&
        !_conflict &&
        _selectedProvider != null &&
        _modelController.text.trim().isNotEmpty;

    if (_loading && view == null) {
      return const AgentLoadingPlaceholder(lines: 2);
    }
    if (_loadFailed && view == null) {
      return Align(
        alignment: Alignment.centerLeft,
        child: ShadButton.outline(
          size: ShadButtonSize.sm,
          onPressed: _load,
          leading: const Icon(LucideIcons.refreshCw, size: 13),
          child: const Text('重试读取'),
        ),
      );
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      mainAxisSize: MainAxisSize.min,
      children: [
        if (activeProviders.isEmpty)
          _banner(
            '尚无可用模型服务商。请先在下方添加服务商，向量模型将直接复用其端点与加密密钥。',
            KbStatusTone.neutral,
            margin: const EdgeInsets.only(bottom: 10),
          )
        else ...[
          KbSelect<String>(
            key: const ValueKey('agent-embedding-provider-select'),
            label: '模型服务商',
            placeholder: '请选择已有服务商',
            value: _selectedProviderId,
            enabled: !_locked,
            options: [
              for (final p in activeProviders)
                KbSelectOption<String>(
                  value: p['id'] as String,
                  label:
                      '${p['name']} · '
                      '${agentEmbeddingProviderStyleLabel(p['apiStyle'] as String?)}',
                ),
            ],
            onChanged: _locked
                ? null
                : (v) => setState(() {
                    _selectedProviderId = v;
                    _clearFeedback();
                  }),
          ),
          const SizedBox(height: 10),
          _buildModelAndDimensionsFields(),
        ],
        const SizedBox(height: 10),
        Row(
          children: [
            Icon(LucideIcons.database, size: 13, color: kb.fgFaint),
            const SizedBox(width: 6),
            Expanded(
              child: Text(
                [
                  status.progressLabel,
                  if (status.activeDimensions != null)
                    '${status.activeDimensions} 维',
                ].join(' · '),
                key: const ValueKey('agent-embedding-progress-text'),
                style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted),
              ),
            ),
          ],
        ),
        ..._buildStatusBanners(status),
        const SizedBox(height: 12),
        Wrap(
          spacing: 8,
          runSpacing: 8,
          alignment: WrapAlignment.end,
          children: [
            ShadButton.outline(
              key: const ValueKey('agent-embedding-test-button'),
              size: ShadButtonSize.sm,
              onPressed: canTest ? _runTest : null,
              child: KbBusyLabel(
                busy: _testing,
                label: '测试连接',
                busyLabel: '测试中',
              ),
            ),
            ShadButton(
              key: const ValueKey('agent-embedding-save-button'),
              size: ShadButtonSize.sm,
              onPressed:
                  !_busy &&
                      !_conflict &&
                      (activeProviders.isNotEmpty || !_enabled)
                  ? _save
                  : null,
              child: KbBusyLabel(
                busy: _saving,
                label: _pendingMutation == null ? '保存' : '重试原保存',
                busyLabel: '保存中',
              ),
            ),
          ],
        ),
      ],
    );
  }

  @override
  Widget build(BuildContext context) =>
      ensureKbShadTheme(context, child: Builder(builder: _buildThemed));

  Widget _buildThemed(BuildContext context) {
    final kb = context.kb;
    final status = _settings?.status ?? AgentEmbeddingIndexStatus.disabled;
    final row = SettingsRow(
      leading: Icon(
        LucideIcons.sparkles,
        size: 16,
        color: _enabled ? kb.amber : kb.fgMuted,
      ),
      title: '向量模型（语义检索）',
      description: _rowDescription(),
      trailing: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (_settings != null) ...[
            KbStatusPill(
              key: const ValueKey('agent-embedding-state-badge'),
              label: agentEmbeddingStateLabel(status.state),
              tone: agentEmbeddingStateTone(status.state),
              breathing: status.state == 'indexing',
            ),
            const SizedBox(width: 10),
          ],
          ShadSwitch(
            key: const ValueKey('agent-embedding-enabled-switch'),
            value: _enabled,
            enabled:
                !_locked &&
                _settings != null &&
                (_enabled || _activeProviders.isNotEmpty),
            onChanged: _toggleEnabled,
          ),
        ],
      ),
      expandedChild: _buildExpandedBody(context),
    );
    return widget.embedInGroup
        ? row
        : SettingsGroup(title: '语义检索', children: [row]);
  }
}
