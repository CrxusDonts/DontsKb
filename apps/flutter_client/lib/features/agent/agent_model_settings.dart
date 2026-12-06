// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';

import 'package:uuid/uuid.dart';

import '../../data/api_client.dart';
import 'agent_model_editor.dart';
import 'agent_model_embedding_section.dart';
import 'agent_model_profiles.dart';
import 'agent_model_provider_editor.dart';
import 'agent_protocol.dart';
import 'agent_ui_kit.dart';
import 'agent_settings_section.dart';

class AgentModelSettings extends AgentSettingsSection {
  AgentModelSettings(super.api);

  final _uuid = const Uuid();
  AgentModelCatalog? _modelCatalog;
  ({String method, String path, Map<String, Object?> body})? _modelPending;
  String? _activeEmbeddingProviderId;
  int _embeddingReloadVersion = 0;

  @override
  Future<void> read() async {
    final catalog = await readAgentModelCatalog(api);
    if (active) {
      _modelCatalog = catalog;
      _embeddingReloadVersion++;
    }
  }

  void _handleEmbeddingProviderChanged(String? providerId) {
    if (!active || _activeEmbeddingProviderId == providerId) return;
    update(() => _activeEmbeddingProviderId = providerId);
  }

  @override
  List<Widget> content(BuildContext context, AgentSettingsLayout layout) {
    final catalog = _modelCatalog;
    final profiles = catalog?.items ?? const [];
    final defaultProfile = profiles
        .where((profile) => profile['id'] == catalog?.defaultProfileId)
        .firstOrNull;
    final locked = loading || _modelPending != null;

    return <Widget>[
      agentSettingsHeading(
        context,
        layout,
        '模型服务',
        '默认模型只影响新会话。已有会话保留自己的选择。',
        actions: <Widget>[
          ShadButton(
            size: ShadButtonSize.sm,
            onPressed: locked ? null : () => _editProvider(context, null),
            leading: const Icon(LucideIcons.plus, size: 14),
            child: const Text('添加服务商'),
          ),
        ],
      ),
      if (_modelPending != null)
        KbBanner(
          message: '模型操作尚未确认，重试会沿用原操作。',
          tone: KbStatusTone.warning,
          margin: const EdgeInsets.only(bottom: 12),
          trailing: ShadButton.outline(
            size: ShadButtonSize.sm,
            onPressed: loading ? null : _sendModelMutation,
            child: const Text('重试原操作'),
          ),
          rounded: true,
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
        ),
      if (catalog != null) ...<Widget>[
        SettingsGroup(
          title: '默认模型',
          children: <Widget>[
            SettingsRow(
              leading: Icon(LucideIcons.cpu, size: 16, color: context.kb.amber),
              title: defaultProfile == null
                  ? '尚未指定默认模型'
                  : '${defaultProfile['name']}',
              description: defaultProfile == null
                  ? '对话模型 · 请在服务商下选择一个已启用的模型。'
                  : '对话模型 · ${defaultProfile['modelName']}',
            ),
            AgentModelEmbeddingSection(
              api: api,
              providers: <Map<String, dynamic>>[
                for (final provider in catalog.providers)
                  if (provider['archived'] != true) provider,
              ],
              embedInGroup: true,
              reloadVersion: _embeddingReloadVersion,
              onActiveProviderChanged: _handleEmbeddingProviderChanged,
            ),
          ],
        ),
        if (catalog.providers.isEmpty)
          const SettingsGroup(
            children: [
              SettingsRow(title: '暂无服务商', description: '添加服务商后即可配置模型。'),
            ],
          ),
        for (final provider in catalog.providers)
          _providerGroup(context, catalog, provider, locked),
      ],
    ];
  }

  Widget _providerGroup(
    BuildContext context,
    AgentModelCatalog catalog,
    Map<String, dynamic> provider,
    bool locked,
  ) {
    final models = catalog.items.where(
      (p) => p['providerId'] == provider['id'],
    );
    final name = provider['name'] as String;
    final usedByEmbedding =
        _activeEmbeddingProviderId != null &&
        _activeEmbeddingProviderId == provider['id'];
    return SettingsGroup(
      children: [
        SettingsRow(
          title: name,
          description: [
            provider['apiStyle'] == 'gemini'
                ? 'Google Gemini'
                : 'OpenAI Responses',
            provider['baseUrl'],
            if (provider['useProxy'] == true) '通过代理',
          ].join(' · '),
          trailing: Wrap(
            spacing: 4,
            runSpacing: 4,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              if (usedByEmbedding)
                const KbStatusPill(
                  key: ValueKey('agent-provider-embedding-in-use'),
                  label: '向量检索使用中',
                  tone: KbStatusTone.primary,
                ),
              ShadButton.outline(
                size: ShadButtonSize.sm,
                onPressed: locked
                    ? null
                    : () => _editModel(context, provider, null),
                child: const Text('添加模型'),
              ),
              IconButton(
                tooltip: '编辑服务商 $name',
                icon: const Icon(LucideIcons.pencil, size: 15),
                onPressed: locked
                    ? null
                    : () => _editProvider(context, provider),
              ),
              if (models.isEmpty && !usedByEmbedding)
                IconButton(
                  tooltip: '归档服务商 $name',
                  icon: const Icon(LucideIcons.archive, size: 15),
                  onPressed: locked
                      ? null
                      : () async {
                          final confirmed = await showKbDialog<bool>(
                            context: context,
                            builder: (ctx) => AlertDialog(
                              title: Text('归档服务商「$name」？'),
                              actions: [
                                ShadButton.ghost(
                                  onPressed: () => Navigator.pop(ctx, false),
                                  child: const Text('取消'),
                                ),
                                ShadButton(
                                  onPressed: () => Navigator.pop(ctx, true),
                                  child: const Text('归档'),
                                ),
                              ],
                            ),
                          );
                          if (confirmed == true && active) {
                            await _startModelMutation(
                              'POST',
                              '${agentModelProviderPath(provider['id'] as String)}/archive',
                              {
                                'baseRevision': provider['revision'],
                                'catalogRevision': catalog.revision,
                              },
                            );
                          }
                        },
                ),
            ],
          ),
        ),
        for (final model in models)
          _modelRow(context, catalog, provider, model, locked),
      ],
    );
  }

  Widget _modelRow(
    BuildContext context,
    AgentModelCatalog catalog,
    Map<String, dynamic> provider,
    Map<String, dynamic> profile,
    bool locked,
  ) {
    final kb = context.kb;
    final id = profile['id'] as String;
    final enabled = profile['enabled'] == true;
    final isDefault = id == catalog.defaultProfileId;
    final name = profile['name'] as String;
    final options = agentMap(profile['options']);
    final effort = options['reasoningEffort'];
    final contextWindow = options['contextWindowTokens'];
    final subtitle = <String>[
      '${profile['modelName']}',
      enabled ? '已启用' : '已暂停',
      if (isDefault) '默认',
      if (profile['supportsVision'] == true) '支持图片',
      if (profile['reasoningSummary'] == true) '推理摘要',
      if (effort is String && effort.isNotEmpty) '推理 $effort',
      if (contextWindow is int)
        '上下文 ${kbFormatContextWindowTokens(contextWindow)}',
    ].join(' · ');

    return SettingsRow(
      title: name,
      description: subtitle,
      onTap: locked ? null : () => _editModel(context, provider, profile),
      trailing: Wrap(
        spacing: 4,
        crossAxisAlignment: WrapCrossAlignment.center,
        children: <Widget>[
          if (isDefault) const ShadBadge(child: Text('默认')),
          ShadButton.ghost(
            size: ShadButtonSize.sm,
            onPressed: locked
                ? null
                : () => _startModelMutation('PUT', agentModelProfilePath(id), {
                    ...agentModelProfileBody(profile),
                    'enabled': !enabled,
                  }),
            child: Text(enabled ? '暂停新任务' : '恢复新任务'),
          ),
          if (enabled && !isDefault)
            ShadButton.outline(
              size: ShadButtonSize.sm,
              onPressed: locked
                  ? null
                  : () => _startModelMutation(
                      'PUT',
                      '$agentModelProfilesPath/default',
                      {
                        'catalogRevision': catalog.revision,
                        'selection': catalog.selection(profile),
                      },
                    ),
              child: const Text('设为默认'),
            ),
          IconButton(
            tooltip: '编辑 $name',
            onPressed: locked
                ? null
                : () => _editModel(context, provider, profile),
            icon: Icon(LucideIcons.pencil, size: 15, color: kb.fgMuted),
          ),
          IconButton(
            tooltip: '归档 $name',
            onPressed: locked
                ? null
                : () => _archiveModel(context, catalog, profile),
            icon: Icon(LucideIcons.archive, size: 15, color: kb.fgMuted),
          ),
        ],
      ),
    );
  }

  Future<void> _startModelMutation(
    String method,
    String path,
    Map<String, Object?> body,
  ) async {
    if (loading || _modelPending != null) return;
    _modelPending = (
      method: method,
      path: path,
      body: {'operationId': _uuid.v4(), ...body},
    );
    await _sendModelMutation();
  }

  Future<void> _sendModelMutation() async {
    final mutation = _modelPending;
    if (!active || loading || mutation == null) return;
    update(() {
      loading = true;
      error = null;
    });
    try {
      if (mutation.method == 'POST') {
        await api.post(mutation.path, data: mutation.body);
      } else {
        await api.put(mutation.path, data: mutation.body);
      }
      if (!active) return;
      _modelPending = null;
      await load();
    } on ApiException catch (failure) {
      if (!active) return;
      if (agentModelMutationRejected(failure)) _modelPending = null;
      update(() {
        loading = false;
        error = _modelPending != null
            ? '操作尚未确认，请重试原操作。'
            : failure.code == 'revision_conflict'
            ? '模型目录已变化，请重新读取后再操作。'
            : '操作未保存，请检查模型状态。';
      });
    } on Exception {
      if (active) {
        update(() {
          loading = false;
          error = '操作尚未确认，请重试原操作。';
        });
      }
    }
  }

  Future<void> _archiveModel(
    BuildContext context,
    AgentModelCatalog catalog,
    Map<String, dynamic> profile,
  ) async {
    final id = profile['id'] as String;
    final isDefault = id == catalog.defaultProfileId;
    final choices = catalog.items
        .where(
          (item) =>
              item['id'] != id &&
              item['enabled'] == true &&
              item['archived'] != true,
        )
        .toList();
    Map<String, dynamic>? replacement;
    final confirmed = await showKbDialog<bool>(
      context: context,
      builder: (context) => ensureKbShadTheme(
        context,
        child: StatefulBuilder(
          builder: (context, change) => AlertDialog(
            title: Text('归档「${profile['name']}」？'),
            content: SizedBox(
              width: 410,
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: <Widget>[
                  const Text('历史任务会保留原模型配置。'),
                  if (isDefault && choices.isEmpty) ...<Widget>[
                    const SizedBox(height: 8),
                    const Text('请先添加可用模型，再归档默认模型。'),
                  ],
                  if (isDefault && choices.isNotEmpty) ...<Widget>[
                    const SizedBox(height: 12),
                    KbSelect<String>(
                      key: const ValueKey('agent-model-archive-replacement'),
                      label: '选择替代默认模型',
                      placeholder: '请选择替代模型',
                      value: replacement?['id'] as String?,
                      options: <KbSelectOption<String>>[
                        for (final item in choices)
                          KbSelectOption<String>(
                            value: item['id'] as String,
                            label: '${item['name']}',
                          ),
                      ],
                      onChanged: (value) => change(() {
                        replacement = choices
                            .where((item) => item['id'] == value)
                            .firstOrNull;
                      }),
                    ),
                  ],
                ],
              ),
            ),
            actions: <Widget>[
              ShadButton.ghost(
                size: ShadButtonSize.sm,
                onPressed: () => Navigator.pop(context, false),
                child: const Text('取消'),
              ),
              ShadButton(
                size: ShadButtonSize.sm,
                onPressed: isDefault && replacement == null
                    ? null
                    : () => Navigator.pop(context, true),
                child: const Text('确认归档'),
              ),
            ],
          ),
        ),
      ),
    );
    if (!active || confirmed != true) return;
    final selected = replacement;
    await _startModelMutation('POST', '${agentModelProfilePath(id)}/archive', {
      'baseRevision': profile['revision'],
      'catalogRevision': catalog.revision,
      'replacement': selected == null ? null : catalog.selection(selected),
    });
  }

  Future<void> _editProvider(
    BuildContext context,
    Map<String, dynamic>? provider,
  ) async {
    await showKbDialog<bool>(
      context: context,
      barrierDismissible: false,
      builder: (_) => AgentModelProviderEditor(api: api, provider: provider),
    );
    if (active) await load();
  }

  Future<void> _editModel(
    BuildContext context,
    Map<String, dynamic> provider,
    Map<String, dynamic>? profile,
  ) async {
    await showKbDialog<bool>(
      context: context,
      barrierDismissible: false,
      builder: (_) =>
          AgentModelEditor(api: api, provider: provider, profile: profile),
    );
    if (active) await load();
  }
}
