import 'dart:async';
import 'dart:convert';

// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';
import 'package:uuid/uuid.dart';

import '../../data/api_client.dart';
import '../../ui/core/ui_core.dart';
import 'agent_model_editor.dart';
import 'agent_model_profiles.dart';
import 'agent_model_provider_editor.dart';
import 'agent_policy.dart';
import 'agent_protocol.dart';
import 'agent_skill_document.dart';
import 'agent_skill_editor.dart';
import 'agent_skill_import.dart';
import 'agent_ui_kit.dart';
import 'capture_grant_settings.dart';

const _memoryPath = '/api/v1/agent/memories';
const _memorySettingsPath = '/api/v1/agent/memory-settings';

typedef _MemoryWrite = ({
  String method,
  String path,
  Map<String, dynamic> body,
});

enum AgentSettingsTab {
  skills('技能'),
  models('模型'),
  memory('记忆'),
  connections('连接'),
  budget('执行限制'),
  capture('收集授权');

  const AgentSettingsTab(this.label);
  final String label;
}

class AgentSettings extends StatefulWidget {
  const AgentSettings({
    super.key,
    required this.api,
    this.conversationId,
    this.inline = false,
    this.tabs = AgentSettingsTab.values,
  });

  final ApiClient api;
  final String? conversationId;
  final bool inline;
  final List<AgentSettingsTab> tabs;

  @override
  State<AgentSettings> createState() => _AgentSettingsState();
}

class _AgentSettingsState extends State<AgentSettings> {
  final _uuid = const Uuid();
  final _pending = <String, Map<String, dynamic>>{};
  final _fingerprints = <String, String>{};
  late final AgentPolicyController policy;
  final budgetFields = <String, TextEditingController>{
    for (final key in [
      'activeMillis',
      'modelRequests',
      'toolCalls',
      'outputTokens',
    ])
      key: TextEditingController(),
  };
  late AgentSettingsTab tab = widget.tabs.first;
  bool loading = false;
  String? error;
  List<Map<String, dynamic>> skills = [], memories = [], connections = [];
  Map<String, dynamic> memorySettings = {};
  final _memoryDraft = TextEditingController();
  Map<String, dynamic>? _editingMemory;
  _MemoryWrite? _memoryPending;
  bool _memoryReady = false, _memoryEditing = false, _memoryConflict = false;
  String? _memoryError;
  AgentModelCatalog? _modelCatalog;
  ({String method, String path, Map<String, Object?> body})? _modelPending;
  var _connectionGrants = <String, List<Map<String, dynamic>>>{};
  Timer? _grantExpiry;

  @override
  void initState() {
    super.initState();
    policy = AgentPolicyController(
      widget.api,
      conversationId: widget.conversationId,
    );
    _load();
  }

  @override
  void dispose() {
    _grantExpiry?.cancel();
    _memoryDraft.dispose();
    policy.dispose();
    for (final field in budgetFields.values) {
      field.dispose();
    }
    super.dispose();
  }

  void _fillBudget() {
    final requested = agentMap(policy.budget?['requested']);
    for (final entry in budgetFields.entries) {
      final value = requested[entry.key];
      entry.value.text = entry.key == 'activeMillis' && value is int
          ? (value % 60000 == 0 ? '${value ~/ 60000}' : '${value / 60000}')
          : '${value ?? ''}';
    }
  }

  Future<void> _load() async {
    setState(() {
      loading = true;
      error = null;
    });
    try {
      if (tab == AgentSettingsTab.skills) {
        skills = agentList(await widget.api.get(agentSkillsPath));
      }
      if (tab == AgentSettingsTab.models) {
        _modelCatalog = await readAgentModelCatalog(widget.api);
      }
      if (tab == AgentSettingsTab.memory) await _loadMemories();
      if (tab == AgentSettingsTab.budget) {
        await policy.loadBudget();
        if (!mounted) return;
        if (!policy.budgetPending) _fillBudget();
      }
      if (tab == AgentSettingsTab.connections) await _loadConnections();
    } catch (e) {
      error = '$e';
    } finally {
      if (mounted) setState(() => loading = false);
    }
  }

  Future<bool> _action(Future<Object?> Function() action) async {
    if (!mounted || loading) return false;
    setState(() {
      loading = true;
      error = null;
    });
    try {
      await action();
      await _load();
      return true;
    } catch (e) {
      if (mounted) {
        setState(() {
          error = '$e';
          loading = false;
        });
      }
      return false;
    }
  }

  Map<String, dynamic> _body(String key, Map<String, dynamic> body) =>
      _pending.putIfAbsent(key, () => {'operationId': _uuid.v4(), ...body});

  Future<bool> _mutation(
    String key,
    Future<Object?> Function(Map<String, dynamic>) send,
    Map<String, dynamic> body,
  ) async {
    final fingerprint = jsonEncode(body);
    if (_fingerprints.containsKey(key) && _fingerprints[key] != fingerprint) {
      setState(() => error = '上次操作结果未知，请以原内容重试或重新读取后核实。');
      return false;
    }
    _fingerprints[key] = fingerprint;
    final stored = _body(key, body);
    final ok = await _action(() => send(stored));
    if (ok) _clearMutation(key);
    return ok;
  }

  void _clearMutation(String key) {
    _pending.remove(key);
    _fingerprints.remove(key);
  }

  void _select(AgentSettingsTab next) {
    if (loading || next == tab) return;
    setState(() => tab = next);
    _load();
  }

  List<Widget> _content() => <Widget>[
    if (error case final message?)
      AgentStatusBanner(
        message: message,
        tone: KbStatusTone.danger,
        margin: const EdgeInsets.only(bottom: 12),
        action: ShadButton.ghost(
          size: ShadButtonSize.sm,
          onPressed: loading ? null : _load,
          child: const Text('重试'),
        ),
      ),
    if (loading) const AgentLoadingPlaceholder(lines: 2),
    ...switch (tab) {
      AgentSettingsTab.skills => _skills(),
      AgentSettingsTab.models => _models(),
      AgentSettingsTab.memory => _memories(),
      AgentSettingsTab.connections => _connections(),
      AgentSettingsTab.budget => _budget(),
      AgentSettingsTab.capture => <Widget>[
        CaptureGrantSettings(
          api: widget.api,
          initialConversationId: widget.conversationId,
          chooseConversation: false,
        ),
      ],
    },
  ];

  @override
  Widget build(BuildContext context) {
    return ensureAgentShadTheme(context, child: Builder(builder: _buildBody));
  }

  Widget _buildBody(BuildContext context) {
    final kb = context.kb;
    if (widget.inline) {
      return Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          if (widget.tabs.length > 1) ...<Widget>[
            Align(
              alignment: Alignment.centerLeft,
              child: ShadTabs<AgentSettingsTab>(
                value: tab,
                onChanged: (next) {
                  if (!loading) _select(next);
                },
                tabBarAlignment: Alignment.centerLeft,
                scrollable: true,
                tabs: <ShadTab<AgentSettingsTab>>[
                  for (final entry in widget.tabs)
                    ShadTab<AgentSettingsTab>(
                      value: entry,
                      enabled: !loading,
                      child: Text(entry.label),
                    ),
                ],
              ),
            ),
            const SizedBox(height: 14),
          ],
          ..._content(),
        ],
      );
    }

    final viewport = MediaQuery.sizeOf(context);
    return Dialog(
      clipBehavior: Clip.antiAlias,
      child: SizedBox(
        width: (viewport.width - 48).clamp(360.0, 840.0),
        height: (viewport.height * 0.86).clamp(380.0, 660.0),
        child: ColoredBox(
          color: kb.paper,
          child: Column(
            children: <Widget>[
              Container(
                height: 46,
                color: kb.surface,
                padding: const EdgeInsets.fromLTRB(16, 0, 8, 0),
                child: Row(
                  children: <Widget>[
                    Icon(
                      LucideIcons.slidersHorizontal,
                      size: 16,
                      color: kb.primary,
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        'Agent 设置',
                        style: kb.uiTextStyle(
                          fontSize: 14,
                          fontWeight: FontWeight.w600,
                          color: kb.fg,
                        ),
                      ),
                    ),
                    IconButton(
                      tooltip: '关闭',
                      onPressed: () => Navigator.pop(context),
                      icon: Icon(LucideIcons.x, size: 16, color: kb.fgMuted),
                    ),
                  ],
                ),
              ),
              Divider(height: 1, color: kb.line),
              Expanded(
                child: Row(
                  children: <Widget>[
                    Container(
                      width: 172,
                      color: kb.sidebar,
                      child: ListView(
                        padding: const EdgeInsets.all(8),
                        children: <Widget>[
                          for (final entry in widget.tabs)
                            _navItem(kb, entry, selected: tab == entry),
                        ],
                      ),
                    ),
                    VerticalDivider(width: 1, color: kb.line),
                    Expanded(
                      child: ListView(
                        padding: const EdgeInsets.all(22),
                        children: _content(),
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _navItem(
    KbTokens kb,
    AgentSettingsTab entry, {
    required bool selected,
  }) {
    final icon = switch (entry) {
      AgentSettingsTab.skills => LucideIcons.sparkles,
      AgentSettingsTab.models => LucideIcons.cpu,
      AgentSettingsTab.memory => LucideIcons.brain,
      AgentSettingsTab.connections => LucideIcons.plug,
      AgentSettingsTab.budget => LucideIcons.gauge,
      AgentSettingsTab.capture => LucideIcons.inbox,
    };
    return Padding(
      padding: const EdgeInsets.only(bottom: 2),
      child: Material(
        color: selected ? kb.surface : Colors.transparent,
        borderRadius: kb.borderRadiusCard,
        child: InkWell(
          borderRadius: kb.borderRadiusCard,
          onTap: loading ? null : () => _select(entry),
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
            decoration: selected
                ? BoxDecoration(
                    borderRadius: kb.borderRadiusCard,
                    border: Border.all(color: kb.line),
                    boxShadow: kb.shadowCard,
                  )
                : null,
            child: Row(
              children: <Widget>[
                Icon(icon, size: 14, color: selected ? kb.primary : kb.fgMuted),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    entry.label,
                    style: kb.uiTextStyle(
                      fontSize: 13,
                      fontWeight: selected ? FontWeight.w600 : FontWeight.w400,
                      color: selected ? kb.fg : kb.fgMuted,
                    ),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  List<Widget> _skills() {
    final builtin = skills.where((skill) => skill['builtin'] == true).toList();
    final personal = skills.where((skill) => skill['builtin'] != true).toList();
    return <Widget>[
      _heading(
        '技能',
        '编写或导入 SKILL.md。启用后，Agent 可按需使用，也可在发送消息时指定。',
        actions: <Widget>[
          ShadButton.outline(
            size: ShadButtonSize.sm,
            onPressed: loading ? null : _importSkill,
            leading: const Icon(LucideIcons.upload, size: 14),
            child: const Text('导入技能'),
          ),
          const SizedBox(width: 8),
          ShadButton(
            size: ShadButtonSize.sm,
            onPressed: loading ? null : () => _editSkill(null),
            leading: const Icon(LucideIcons.plus, size: 14),
            child: const Text('新建技能'),
          ),
        ],
      ),
      if (builtin.isNotEmpty)
        SettingsGroup(
          title: '内置技能',
          children: <Widget>[for (final skill in builtin) _skillRow(skill)],
        ),
      SettingsGroup(
        title: '我的技能',
        children: <Widget>[
          if (personal.isEmpty && !loading)
            const SettingsRow(title: '暂无自定义技能', description: '点击右上角新建或导入技能。'),
          for (final skill in personal) _skillRow(skill),
        ],
      ),
    ];
  }

  Widget _skillRow(Map<String, dynamic> skill) {
    final kb = context.kb;
    final id = skill['id'] as String;
    final builtin = skill['builtin'] == true;
    final source = switch (skill['sourceKind']) {
      'builtin' => null,
      'manual' => '手动创建',
      'upload_md' => 'SKILL.md',
      'upload_zip' => 'ZIP 包',
      'url' => '链接导入',
      _ => null,
    };
    final fileCount = skill['fileCount'];
    final sourceSummary = <String>[
      ?source,
      if (fileCount is int && fileCount > 0) '$fileCount 个附带文件',
    ].join(' · ');
    final descriptionText = '${skill['description'] ?? ''}'.trim();

    return SettingsRow(
      leading: Icon(
        LucideIcons.sparkles,
        size: 16,
        color: skill['enabled'] == true ? kb.primary : kb.fgFaint,
      ),
      title: '${skill['name']}',
      description: descriptionText.isEmpty ? null : descriptionText,
      descriptionMaxLines: 2,
      onTap: loading ? null : () => _editSkill(skill),
      trailing: Row(
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          if (builtin)
            const Padding(
              padding: EdgeInsets.only(right: 8),
              child: ShadBadge.secondary(child: Text('内置')),
            )
          else if (sourceSummary.isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(right: 8),
              child: Container(
                padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
                decoration: BoxDecoration(
                  color: kb.subtle,
                  borderRadius: kb.borderRadiusMenuItem,
                  border: Border.all(color: kb.line),
                ),
                child: Text(
                  sourceSummary,
                  style: kb.uiTextStyle(fontSize: 11, color: kb.fgMuted),
                ),
              ),
            ),
          if (!builtin)
            IconButton(
              tooltip: '删除 ${skill['name']}',
              onPressed: loading ? null : () => _deleteSkill(skill),
              icon: Icon(LucideIcons.trash2, size: 15, color: kb.fgMuted),
            ),
          ShadSwitch(
            key: ValueKey('agent-skill-switch-$id'),
            value: skill['enabled'] == true,
            enabled: !loading,
            onChanged: (value) => _action(
              () => widget.api.patch(
                '${agentSkillPath(id)}/enabled',
                data: {'enabled': value},
              ),
            ),
          ),
        ],
      ),
    );
  }

  List<Widget> _models() {
    final catalog = _modelCatalog;
    final profiles = catalog?.items ?? const [];
    final defaultProfile = profiles
        .where((profile) => profile['id'] == catalog?.defaultProfileId)
        .firstOrNull;
    final locked = loading || _modelPending != null;

    return <Widget>[
      _heading(
        '模型服务',
        '默认模型只影响新会话。已有会话保留自己的选择。',
        actions: <Widget>[
          ShadButton(
            size: ShadButtonSize.sm,
            onPressed: locked ? null : () => _editProvider(null),
            leading: const Icon(LucideIcons.plus, size: 14),
            child: const Text('添加服务商'),
          ),
        ],
      ),
      if (_modelPending != null)
        AgentStatusBanner(
          message: '模型操作尚未确认，重试会沿用原操作。',
          tone: KbStatusTone.warning,
          margin: const EdgeInsets.only(bottom: 12),
          action: ShadButton.outline(
            size: ShadButtonSize.sm,
            onPressed: loading ? null : _sendModelMutation,
            child: const Text('重试原操作'),
          ),
        ),
      if (catalog != null) ...<Widget>[
        SettingsGroup(
          title: '默认模型',
          children: <Widget>[
            SettingsRow(
              leading: Icon(
                LucideIcons.cpu,
                size: 16,
                color: context.kb.primary,
              ),
              title: defaultProfile == null
                  ? '尚未指定默认模型'
                  : '${defaultProfile['name']}',
              description: defaultProfile == null
                  ? '请在服务商下选择一个已启用的模型。'
                  : '${defaultProfile['modelName']}',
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
          _providerGroup(catalog, provider, locked),
      ],
    ];
  }

  Widget _providerGroup(
    AgentModelCatalog catalog,
    Map<String, dynamic> provider,
    bool locked,
  ) {
    final models = catalog.items.where(
      (p) => p['providerId'] == provider['id'],
    );
    final name = provider['name'] as String;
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
            children: [
              ShadButton.outline(
                size: ShadButtonSize.sm,
                onPressed: locked ? null : () => _editModel(provider, null),
                child: const Text('添加模型'),
              ),
              IconButton(
                tooltip: '编辑服务商 $name',
                icon: const Icon(LucideIcons.pencil, size: 15),
                onPressed: locked ? null : () => _editProvider(provider),
              ),
              if (models.isEmpty)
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
                          if (confirmed == true && mounted) {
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
        for (final model in models) _modelRow(catalog, provider, model, locked),
      ],
    );
  }

  Widget _modelRow(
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
    final effort = agentMap(profile['options'])['reasoningEffort'];
    final subtitle = <String>[
      '${profile['modelName']}',
      enabled ? '已启用' : '已暂停',
      if (isDefault) '默认',
      if (profile['supportsVision'] == true) '支持图片',
      if (profile['reasoningSummary'] == true) '推理摘要',
      if (effort is String && effort.isNotEmpty) '推理 $effort',
    ].join(' · ');

    return SettingsRow(
      title: name,
      description: subtitle,
      onTap: locked ? null : () => _editModel(provider, profile),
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
            onPressed: locked ? null : () => _editModel(provider, profile),
            icon: Icon(LucideIcons.pencil, size: 15, color: kb.fgMuted),
          ),
          IconButton(
            tooltip: '归档 $name',
            onPressed: locked ? null : () => _archiveModel(catalog, profile),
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
    if (!mounted || loading || mutation == null) return;
    setState(() {
      loading = true;
      error = null;
    });
    try {
      if (mutation.method == 'POST') {
        await widget.api.post(mutation.path, data: mutation.body);
      } else {
        await widget.api.put(mutation.path, data: mutation.body);
      }
      if (!mounted) return;
      _modelPending = null;
      await _load();
    } on ApiException catch (failure) {
      if (!mounted) return;
      if (agentModelMutationRejected(failure)) _modelPending = null;
      setState(() {
        loading = false;
        error = _modelPending != null
            ? '操作尚未确认，请重试原操作。'
            : failure.code == 'revision_conflict'
            ? '模型目录已变化，请重新读取后再操作。'
            : '操作未保存，请检查模型状态。';
      });
    } on Exception {
      if (mounted) {
        setState(() {
          loading = false;
          error = '操作尚未确认，请重试原操作。';
        });
      }
    }
  }

  Future<void> _archiveModel(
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
      builder: (context) => ensureAgentShadTheme(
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
                    DropdownButtonFormField<String>(
                      decoration: const InputDecoration(labelText: '选择替代默认模型'),
                      items: <DropdownMenuItem<String>>[
                        for (final item in choices)
                          DropdownMenuItem<String>(
                            value: item['id'] as String,
                            child: Text('${item['name']}'),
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
    if (!mounted || confirmed != true) return;
    final selected = replacement;
    await _startModelMutation('POST', '${agentModelProfilePath(id)}/archive', {
      'baseRevision': profile['revision'],
      'catalogRevision': catalog.revision,
      'replacement': selected == null ? null : catalog.selection(selected),
    });
  }

  bool get _canChangeMemory =>
      _memoryReady && !loading && _memoryPending == null && !_memoryConflict;

  List<Widget> _memories() {
    final kb = context.kb;
    final editingId = _editingMemory?['id'];
    final missing =
        editingId != null && !memories.any((row) => row['id'] == editingId);
    final canToggle = _canChangeMemory && !_memoryEditing;

    return <Widget>[
      _heading(
        '长期记忆',
        '让 Agent 在之后的对话中参考你的偏好。关闭后已保存的记忆仍会保留。',
        actions: <Widget>[
          if (!_memoryEditing)
            ShadButton.outline(
              size: ShadButtonSize.sm,
              onPressed: _canChangeMemory ? () => _editMemory(null) : null,
              leading: const Icon(LucideIcons.plus, size: 14),
              child: const Text('添加记忆'),
            ),
        ],
      ),
      if (memorySettings['revision'] is int)
        SettingsGroup(
          children: <Widget>[
            SettingsRow(
              title: '启用长期记忆',
              description: '允许 Agent 跨对话记住你的写作习惯与偏好。',
              trailing: Row(
                mainAxisSize: MainAxisSize.min,
                children: <Widget>[
                  if (memories.isNotEmpty)
                    PopupMenuButton<String>(
                      tooltip: '更多记忆操作',
                      enabled: canToggle,
                      color: kb.surface,
                      icon: Icon(
                        LucideIcons.ellipsis,
                        size: 16,
                        color: kb.fgMuted,
                      ),
                      onSelected: (_) => _clearMemories(),
                      itemBuilder: (_) => const <PopupMenuEntry<String>>[
                        PopupMenuItem<String>(
                          value: 'clear',
                          child: Text('清空全部'),
                        ),
                      ],
                    ),
                  ShadSwitch(
                    key: const ValueKey('agent-memory-enabled-switch'),
                    value: memorySettings['enabled'] == true,
                    enabled: canToggle,
                    onChanged: (value) =>
                        _writeMemory('PUT', _memorySettingsPath, {
                          'baseRevision': memorySettings['revision'],
                          'enabled': value,
                        }),
                  ),
                ],
              ),
            ),
          ],
        ),
      if (_memoryError case final message?)
        AgentStatusBanner(
          message: message,
          tone: KbStatusTone.danger,
          margin: const EdgeInsets.only(bottom: 12),
          action: _memoryPending != null
              ? ShadButton.outline(
                  size: ShadButtonSize.sm,
                  onPressed: loading
                      ? null
                      : () => _performMemoryWrite(_memoryPending!),
                  child: const Text('按原操作核实重试'),
                )
              : (!_memoryReady || _memoryConflict)
              ? ShadButton.outline(
                  size: ShadButtonSize.sm,
                  onPressed: loading ? null : _load,
                  child: Text(_memoryConflict ? '载入最新内容' : '重试'),
                )
              : null,
        ),
      if (_memoryEditing && (editingId == null || missing))
        SettingsGroup(
          title: '编辑记忆',
          children: <Widget>[
            Padding(
              padding: const EdgeInsets.all(14),
              child: _memoryEditor(missing: missing),
            ),
          ],
        ),
      if (_memoryReady && memories.isEmpty)
        const KbEmptyState(
          icon: LucideIcons.brain,
          title: '还没有记忆',
          description: '点击上方“添加记忆”记录常用写作要求。',
        )
      else if (memories.isNotEmpty)
        SettingsGroup(
          title: '已保存记忆',
          children: <Widget>[
            for (final memory in memories)
              SettingsRow(
                title: '${memory['content']}',
                onTap: canToggle ? () => _editMemory(memory) : null,
                trailing: IconButton(
                  tooltip: '撤销记忆',
                  onPressed: canToggle ? () => _revokeMemory(memory) : null,
                  icon: Icon(LucideIcons.trash2, size: 15, color: kb.fgMuted),
                ),
                expandedChild: _memoryEditing && memory['id'] == editingId
                    ? _memoryEditor()
                    : null,
              ),
          ],
        ),
    ];
  }

  Widget _memoryEditor({bool missing = false}) {
    final kb = context.kb;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      mainAxisSize: MainAxisSize.min,
      children: <Widget>[
        TextField(
          controller: _memoryDraft,
          autofocus: true,
          enabled: !loading && _memoryPending == null,
          minLines: 2,
          maxLines: 5,
          maxLength: 1024,
          decoration: InputDecoration(
            labelText: _editingMemory == null ? '新增记忆' : '纠正内容',
            helperText: '请勿保存密码或密钥等敏感信息。',
          ),
          onChanged: (_) => setState(() {
            if (_canChangeMemory) _memoryError = null;
          }),
        ),
        if (missing)
          Padding(
            padding: const EdgeInsets.only(top: 6),
            child: Text(
              '这条记忆已被撤销。你仍可复制当前输入。',
              style: kb.uiTextStyle(fontSize: 12, color: kb.warning),
            ),
          ),
        const SizedBox(height: 10),
        Wrap(
          spacing: 8,
          children: <Widget>[
            ShadButton(
              size: ShadButtonSize.sm,
              onPressed:
                  _canChangeMemory &&
                      !missing &&
                      _memoryDraft.text.trim().isNotEmpty
                  ? _saveMemory
                  : null,
              child: const Text('确认保存记忆'),
            ),
            ShadButton.ghost(
              size: ShadButtonSize.sm,
              onPressed: loading || _memoryPending != null
                  ? null
                  : () => setState(_closeMemoryEditor),
              child: const Text('取消'),
            ),
          ],
        ),
      ],
    );
  }

  static String _connectionPath(String id) =>
      '/api/v1/agent/connections/${Uri.encodeComponent(id)}';

  static String _toolGrantKey(String id, String tool) =>
      jsonEncode(['connection-grant', id, tool]);

  Future<void> _loadConnections() async {
    final rows = agentList(await widget.api.get('/api/v1/agent/connections'));
    final grants = await Future.wait(
      rows.map((row) async {
        final id = row['id'] as String;
        final values = agentList(
          await widget.api.get('${_connectionPath(id)}/grants'),
        );
        return MapEntry(id, values);
      }),
    );
    if (!mounted) return;
    connections = rows;
    _connectionGrants = Map.fromEntries(grants);
    for (final entry in grants) {
      for (final grant in entry.value) {
        final tool = grant['toolName'];
        if (tool is! String || grant['currentDevice'] != true) continue;
        final key = _toolGrantKey(entry.key, tool);
        if (_pending[key]?['operationId'] == grant['id']) _clearMutation(key);
      }
    }
    _scheduleGrantExpiry();
  }

  DateTime? _activeExpiry(Map<String, dynamic> grant, DateTime now) {
    final raw = grant['expiresAt'];
    if (grant['revokedAt'] != null || raw is! String) return null;
    final expires = DateTime.tryParse(raw);
    return expires != null && expires.isAfter(now) ? expires : null;
  }

  void _scheduleGrantExpiry() {
    _grantExpiry?.cancel();
    final now = DateTime.now();
    DateTime? next;
    for (final grants in _connectionGrants.values) {
      for (final grant in grants) {
        final expires = _activeExpiry(grant, now);
        if (expires != null && (next == null || expires.isBefore(next))) {
          next = expires;
        }
      }
    }
    if (next == null) return;
    _grantExpiry = Timer(next.difference(now), () {
      if (!mounted) return;
      setState(() {});
      _scheduleGrantExpiry();
    });
  }

  Future<bool> _grantTool(String id, String tool) {
    final key = _toolGrantKey(id, tool);
    return _mutation(key, (body) async {
      try {
        return await widget.api.put(
          '${_connectionPath(id)}/grants',
          data: body,
        );
      } on ApiException catch (failure) {
        if (failure.code != 'invalid_response' &&
            const {400, 404, 409, 413}.contains(failure.statusCode)) {
          _clearMutation(key);
        }
        rethrow;
      }
    }, {'tool': tool, 'seconds': 3600});
  }

  Future<bool> _revokeToolGrant(Object? id) => _action(
    () => widget.api.delete(
      '/api/v1/agent/connection-grants/${Uri.encodeComponent(id as String)}',
    ),
  );

  List<Widget> _connections() {
    final now = DateTime.now();
    return <Widget>[
      _heading(
        '服务连接',
        '先检测工具目录，再逐项授权。授权绑定当前设备一小时，仅用于授权后受理的任务。',
        actions: <Widget>[
          ShadButton.outline(
            size: ShadButtonSize.sm,
            onPressed: loading ? null : _load,
            child: const Text('重新读取连接'),
          ),
          const SizedBox(width: 8),
          ShadButton(
            size: ShadButtonSize.sm,
            onPressed: loading ? null : _createConnection,
            leading: const Icon(LucideIcons.plus, size: 14),
            child: const Text('添加连接'),
          ),
        ],
      ),
      if (connections.isEmpty && !loading)
        const KbEmptyState(icon: LucideIcons.plug, title: '暂无连接'),
      for (final connection in connections) _connection(connection, now),
    ];
  }

  Widget _connection(Map<String, dynamic> connection, DateTime now) {
    final kb = context.kb;
    final id = connection['id'] as String;
    final revoked = connection['revokedAt'] != null;
    final grants = _connectionGrants[id] ?? const [];
    final active = <Object?, Object?>{
      for (final grant in grants.reversed)
        if (grant['currentDevice'] == true && _activeExpiry(grant, now) != null)
          grant['toolName']: grant['id'],
    };
    final status = revoked
        ? '连接已撤销'
        : connection['errorCode'] != null
        ? '连接不可用'
        : connection['testedAt'] != null
        ? '目录已探测'
        : '尚未探测';
    final statusTone = revoked
        ? KbStatusTone.neutral
        : connection['errorCode'] != null
        ? KbStatusTone.danger
        : connection['testedAt'] != null
        ? KbStatusTone.success
        : KbStatusTone.warning;

    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: Material(
        color: kb.surface,
        borderRadius: kb.borderRadiusGroup,
        clipBehavior: Clip.antiAlias,
        child: DecoratedBox(
          decoration: BoxDecoration(
            borderRadius: kb.borderRadiusGroup,
            border: Border.all(color: kb.line),
          ),
          child: ExpansionTile(
            key: PageStorageKey(('mcp-connection', id)),
            title: Row(
              children: <Widget>[
                Expanded(
                  child: Text(
                    '${connection['name']}',
                    style: kb.uiTextStyle(
                      fontSize: 13.5,
                      fontWeight: FontWeight.w600,
                      color: kb.fg,
                    ),
                  ),
                ),
                KbStatusPill(label: status, tone: statusTone),
              ],
            ),
            subtitle: Text(
              '${connection['endpoint']}',
              style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted),
            ),
            children: <Widget>[
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 0, 16, 12),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: <Widget>[
                    Text(
                      connection['credentialConfigured'] == true
                          ? '凭据已加密配置'
                          : '无凭据',
                      style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      '写工具授权只允许提出申请。正式写入仍须逐次确认。',
                      style: kb.uiTextStyle(fontSize: 12, color: kb.fgFaint),
                    ),
                    const SizedBox(height: 6),
                    for (final tool in agentList(connection['tools']))
                      _connectionTool(id, tool, active[tool['name']], revoked),
                    for (final grant in grants) _grantRow(grant, now),
                    const SizedBox(height: 8),
                    OverflowBar(
                      spacing: 8,
                      children: <Widget>[
                        ShadButton.outline(
                          size: ShadButtonSize.sm,
                          onPressed: loading || revoked
                              ? null
                              : () => _action(
                                  () => widget.api.post(
                                    '${_connectionPath(id)}/probe',
                                  ),
                                ),
                          child: const Text('测试连接'),
                        ),
                        ShadButton.ghost(
                          size: ShadButtonSize.sm,
                          onPressed: loading || revoked
                              ? null
                              : () => _revokeConnection(connection),
                          child: Text(
                            '撤销连接',
                            style: kb.uiTextStyle(
                              fontSize: 12.5,
                              color: kb.danger,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _connectionTool(
    String id,
    Map<String, dynamic> tool,
    Object? active,
    bool revoked,
  ) {
    const labels = {
      'read': '只读查询',
      'low': '低风险写入',
      'content': '正式内容修改',
      'high': '高风险动作',
      'denied': '未被服务端允许',
    };
    final name = tool['name'] as String;
    final risk = tool['risk'];
    final read = risk == 'read';
    final allowed =
        read || agentMap(tool['inputSchema'])['x-dontskb-action'] == true;
    final description = allowed
        ? '${read ? '授权此设备查询' : '允许此设备提出操作申请'} · ${tool['description']}'
        : '当前不可启用此写入或未分类工具。\n${tool['description']}';
    return CheckboxListTile(
      contentPadding: EdgeInsets.zero,
      dense: true,
      controlAffinity: ListTileControlAffinity.leading,
      title: Text('$name · ${labels[risk] ?? '风险未提供'}'),
      subtitle: Text(description),
      value: active != null && !revoked,
      onChanged: loading || revoked || !allowed
          ? null
          : (checked) => checked == true
                ? _grantTool(id, name)
                : _revokeToolGrant(active),
    );
  }

  Widget _grantRow(Map<String, dynamic> grant, DateTime now) {
    final kb = context.kb;
    final activeUntil = _activeExpiry(grant, now);
    final local = activeUntil?.toLocal();
    final localization = MaterialLocalizations.of(context);
    final status = grant['revokedAt'] != null
        ? '已撤销'
        : local == null
        ? '已过期'
        : '有效至 ${localization.formatShortDate(local)} ${localization.formatTimeOfDay(TimeOfDay.fromDateTime(local), alwaysUse24HourFormat: true)}';
    final device = grant['currentDevice'] == true ? '此设备' : '其他设备';
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 4),
      child: Wrap(
        spacing: 8,
        crossAxisAlignment: WrapCrossAlignment.center,
        children: <Widget>[
          Text(
            '${grant['toolName']} · $device · $status',
            style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted),
          ),
          if (activeUntil != null)
            ShadButton.ghost(
              size: ShadButtonSize.sm,
              onPressed: loading ? null : () => _revokeToolGrant(grant['id']),
              child: const Text('撤销工具授权'),
            ),
        ],
      ),
    );
  }

  List<Widget> _budget() {
    final settings = policy.budget,
        requested = agentMap(settings?['requested']),
        effective = agentMap(settings?['effective']),
        bounds = agentMap(settings?['deploymentBounds']);
    const labels = {
      'activeMillis': '最长运行时间（分钟）',
      'modelRequests': '最多模型请求',
      'toolCalls': '最多工具调用',
      'outputTokens': '最多输出 token',
    };

    return <Widget>[
      _heading('执行限制', '新一轮处理时生效；服务器部署上限可能限制实际值。'),
      if (settings == null)
        const KbEmptyState(icon: LucideIcons.gauge, title: '尚未读取执行限制。')
      else ...<Widget>[
        SettingsGroup(
          children: <Widget>[
            for (final entry in budgetFields.entries)
              SettingsRow(
                title: labels[entry.key]!,
                description:
                    '当前生效 ${entry.key == 'activeMillis' && effective[entry.key] is int ? (effective[entry.key] as int) / 60000 : effective[entry.key]} · 上限 ${entry.key == 'activeMillis' && bounds[entry.key] is int ? (bounds[entry.key] as int) / 60000 : bounds[entry.key]}',
                trailing: SizedBox(
                  width: 120,
                  child: TextField(
                    controller: entry.value,
                    readOnly: policy.busy || policy.budgetPending,
                    keyboardType: const TextInputType.numberWithOptions(
                      decimal: true,
                    ),
                    decoration: const InputDecoration(isDense: true),
                  ),
                ),
              ),
          ],
        ),
        if (policy.error != null)
          AgentStatusBanner(
            message: policy.error!,
            tone: KbStatusTone.danger,
            margin: const EdgeInsets.only(bottom: 10),
          ),
        Wrap(
          spacing: 8,
          children: <Widget>[
            ShadButton(
              size: ShadButtonSize.sm,
              onPressed: policy.busy ? null : _saveBudget,
              child: Text(policy.budgetPending ? '重试原保存' : '保存限制'),
            ),
            ShadButton.outline(
              size: ShadButtonSize.sm,
              onPressed: policy.busy
                  ? null
                  : () async {
                      try {
                        await policy.loadBudget();
                        if (!policy.budgetPending) _fillBudget();
                        if (mounted) setState(() {});
                      } catch (e) {
                        if (mounted) setState(() => error = '$e');
                      }
                    },
              child: const Text('重新读取'),
            ),
          ],
        ),
      ],
      if (requested.isEmpty && settings != null)
        const Padding(
          padding: EdgeInsets.only(top: 8),
          child: Text('设置数据不完整。'),
        ),
    ];
  }

  Future<void> _saveBudget() async {
    final values = <String, dynamic>{};
    for (final entry in budgetFields.entries) {
      final value = num.tryParse(entry.value.text.trim());
      if (value == null || !value.isFinite) {
        setState(() => error = '请输入有效的执行限制。');
        return;
      }
      final scaled = entry.key == 'activeMillis' ? value * 60000 : value;
      if (scaled != scaled.roundToDouble()) {
        setState(() => error = '执行限制必须为有效的整数值。');
        return;
      }
      values[entry.key] = scaled.toInt();
    }
    final ok = await policy.saveBudget(values);
    if (!mounted) return;
    setState(() {
      error = null;
      if (ok) _fillBudget();
    });
  }

  Widget _heading(
    String title,
    String description, {
    List<Widget> actions = const <Widget>[],
  }) {
    final kb = context.kb;
    if (widget.inline && widget.tabs.length == 1) {
      if (actions.isEmpty) return const SizedBox.shrink();
      return Padding(
        padding: const EdgeInsets.only(bottom: 12),
        child: Row(mainAxisAlignment: MainAxisAlignment.end, children: actions),
      );
    }
    if (widget.inline && widget.tabs.length > 1) {
      return Padding(
        padding: const EdgeInsets.only(bottom: 12),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.center,
          children: <Widget>[
            Expanded(
              child: Text(
                description,
                style: kb.uiTextStyle(
                  fontSize: 12.5,
                  height: 1.45,
                  color: kb.fgMuted,
                ),
              ),
            ),
            if (actions.isNotEmpty) ...<Widget>[
              const SizedBox(width: 12),
              ...actions,
            ],
          ],
        ),
      );
    }
    return Padding(
      padding: const EdgeInsets.only(bottom: 14),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Row(
            children: <Widget>[
              Expanded(
                child: Text(
                  title,
                  style: kb.uiTextStyle(
                    fontSize: 17,
                    fontWeight: FontWeight.w600,
                    color: kb.fg,
                  ),
                ),
              ),
              ...actions,
            ],
          ),
          const SizedBox(height: 4),
          Text(
            description,
            style: kb.uiTextStyle(
              fontSize: 12.5,
              height: 1.5,
              color: kb.fgMuted,
            ),
          ),
        ],
      ),
    );
  }

  Future<void> _editSkill(Map<String, dynamic>? skill) async {
    final saved = await showKbDialog<bool>(
      context: context,
      barrierDismissible: false,
      builder: (_) => AgentSkillEditor(api: widget.api, skill: skill),
    );
    if (saved == true && mounted) await _load();
  }

  Future<void> _deleteSkill(Map<String, dynamic> skill) async {
    final confirmed = await showKbDialog<bool>(
      context: context,
      builder: (context) => ensureAgentShadTheme(
        context,
        child: AlertDialog(
          title: const Text('删除技能？'),
          content: Text('删除「${skill['name']}」及其附带文件。'),
          actions: <Widget>[
            ShadButton.ghost(
              size: ShadButtonSize.sm,
              onPressed: () => Navigator.pop(context, false),
              child: const Text('取消'),
            ),
            ShadButton.destructive(
              size: ShadButtonSize.sm,
              onPressed: () => Navigator.pop(context, true),
              child: const Text('删除技能'),
            ),
          ],
        ),
      ),
    );
    if (confirmed == true && mounted) {
      await _action(
        () => widget.api.delete(agentSkillPath(skill['id'] as String)),
      );
    }
  }

  Future<void> _importSkill() async {
    await showKbDialog<void>(
      context: context,
      barrierDismissible: false,
      builder: (_) => AgentSkillImport(api: widget.api),
    );
    if (mounted) await _load();
  }

  Future<List<String>?> _textDialog(
    String title,
    List<String> labels, {
    List<String>? initial,
    Set<int> secret = const {},
    Set<int> requiredFields = const {},
  }) async {
    final controllers = List.generate(
      labels.length,
      (i) => TextEditingController(text: initial != null ? initial[i] : ''),
    );
    String? validationError;
    final result = await showKbDialog<List<String>>(
      context: context,
      builder: (ctx) => ensureAgentShadTheme(
        ctx,
        child: StatefulBuilder(
          builder: (ctx, setDialogState) => AlertDialog(
            title: Text(title),
            content: SizedBox(
              width: (MediaQuery.sizeOf(ctx).width - 48).clamp(300.0, 480.0),
              child: SingleChildScrollView(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: <Widget>[
                    for (var i = 0; i < labels.length; i++)
                      Padding(
                        padding: const EdgeInsets.only(bottom: 12),
                        child: TextField(
                          controller: controllers[i],
                          obscureText: secret.contains(i),
                          onChanged: (_) {
                            if (validationError != null) {
                              setDialogState(() => validationError = null);
                            }
                          },
                          decoration: InputDecoration(labelText: labels[i]),
                        ),
                      ),
                    if (validationError != null)
                      Text(
                        validationError!,
                        style: ctx.kb.uiTextStyle(
                          fontSize: 12.5,
                          color: ctx.kb.danger,
                        ),
                      ),
                  ],
                ),
              ),
            ),
            actions: <Widget>[
              ShadButton.ghost(
                size: ShadButtonSize.sm,
                onPressed: () => Navigator.pop(ctx),
                child: const Text('取消'),
              ),
              ShadButton(
                size: ShadButtonSize.sm,
                onPressed: () {
                  for (final index in requiredFields) {
                    if (index >= 0 &&
                        index < controllers.length &&
                        controllers[index].text.trim().isEmpty) {
                      setDialogState(
                        () => validationError = '请填写${labels[index]}',
                      );
                      return;
                    }
                  }
                  Navigator.pop(ctx, controllers.map((c) => c.text).toList());
                },
                child: const Text('保存'),
              ),
            ],
          ),
        ),
      ),
    );
    for (final c in controllers) {
      c.dispose();
    }
    return result;
  }

  Future<void> _editProvider(Map<String, dynamic>? provider) async {
    await showKbDialog<bool>(
      context: context,
      barrierDismissible: false,
      builder: (_) =>
          AgentModelProviderEditor(api: widget.api, provider: provider),
    );
    if (mounted) await _load();
  }

  Future<void> _editModel(
    Map<String, dynamic> provider,
    Map<String, dynamic>? profile,
  ) async {
    await showKbDialog<bool>(
      context: context,
      barrierDismissible: false,
      builder: (_) => AgentModelEditor(
        api: widget.api,
        provider: provider,
        profile: profile,
      ),
    );
    if (mounted) await _load();
  }

  Future<void> _createConnection() async {
    try {
      final raw = await widget.api.get('/api/v1/agent/connection-profiles');
      final profiles = raw is List
          ? raw.whereType<String>().toList()
          : <String>[];
      if (!mounted) return;
      final profile = await showKbDialog<String>(
        context: context,
        builder: (ctx) => ensureAgentShadTheme(
          ctx,
          child: AlertDialog(
            title: const Text('选择连接类型'),
            content: SizedBox(
              width: (MediaQuery.sizeOf(ctx).width - 48).clamp(280.0, 380.0),
              child: profiles.isEmpty
                  ? Text(
                      '没有可用的连接类型',
                      style: ctx.kb.uiTextStyle(
                        fontSize: 13,
                        color: ctx.kb.fgMuted,
                      ),
                    )
                  : Column(
                      mainAxisSize: MainAxisSize.min,
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: <Widget>[
                        for (final p in profiles)
                          Padding(
                            padding: const EdgeInsets.only(bottom: 6),
                            child: ShadButton.outline(
                              size: ShadButtonSize.sm,
                              onPressed: () => Navigator.pop(ctx, p),
                              child: Text(p),
                            ),
                          ),
                      ],
                    ),
            ),
            actions: <Widget>[
              ShadButton.ghost(
                size: ShadButtonSize.sm,
                onPressed: () => Navigator.pop(ctx),
                child: const Text('取消'),
              ),
            ],
          ),
        ),
      );
      if (profile == null || !mounted) return;
      final values = await _textDialog(
        '添加连接',
        ['名称', '凭据（可选）'],
        secret: {1},
        requiredFields: {0},
      );
      if (values == null || values[0].trim().isEmpty) return;
      await _mutation(
        'connection-new',
        (body) => widget.api.post('/api/v1/agent/connections', data: body),
        {
          'name': values[0].trim(),
          'profile': profile,
          if (values[1].isNotEmpty) 'credential': values[1],
        },
      );
    } catch (e) {
      if (mounted) setState(() => error = '$e');
    }
  }

  Future<void> _revokeConnection(Map<String, dynamic> c) async {
    final yes = await showKbDialog<bool>(
      context: context,
      builder: (ctx) => ensureAgentShadTheme(
        ctx,
        child: AlertDialog(
          title: const Text('撤销连接？'),
          content: Text('${c['name']}'),
          actions: <Widget>[
            ShadButton.ghost(
              size: ShadButtonSize.sm,
              onPressed: () => Navigator.pop(ctx, false),
              child: const Text('取消'),
            ),
            ShadButton.destructive(
              size: ShadButtonSize.sm,
              onPressed: () => Navigator.pop(ctx, true),
              child: const Text('撤销'),
            ),
          ],
        ),
      ),
    );
    if (yes == true) {
      await _action(
        () => widget.api.delete(_connectionPath(c['id'] as String)),
      );
    }
  }

  Future<void> _loadMemories({bool afterWrite = false}) async {
    try {
      final values = await Future.wait([
        widget.api.get(_memoryPath),
        widget.api.get(_memorySettingsPath),
      ]);
      if (!mounted) return;
      memories = agentList(values[0]);
      memorySettings = agentMap(values[1]);
      _memoryReady = true;
      _memoryConflict = false;
      _memoryError = _memoryPending == null ? null : '操作结果尚未确认。';
      for (final memory in memories) {
        if (memory['id'] == _editingMemory?['id']) {
          _editingMemory = memory;
          break;
        }
      }
    } catch (_) {
      if (!mounted) return;
      _memoryReady = false;
      _memoryError = afterWrite ? '操作已完成，列表未能更新。' : '个人记忆尚未读取，请重试。';
    }
  }

  void _editMemory(Map<String, dynamic>? memory) {
    setState(() {
      _memoryEditing = true;
      _editingMemory = memory;
      _memoryDraft.text = memory?['content'] as String? ?? '';
      _memoryError = null;
    });
  }

  void _closeMemoryEditor() {
    _memoryEditing = false;
    _editingMemory = null;
    _memoryDraft.clear();
  }

  void _saveMemory() {
    final memory = _editingMemory;
    final content = _memoryDraft.text.trim();
    if (content.runes.length > 1024) {
      setState(() => _memoryError = '记忆内容最多 1024 个字符。');
      return;
    }
    _writeMemory(
      memory == null ? 'POST' : 'PATCH',
      memory == null ? _memoryPath : '$_memoryPath/${memory['id']}',
      {
        'baseRevision': memory?['revision'] ?? 0,
        'content': content,
        if (memory == null) 'sourceConversationId': ?widget.conversationId,
      },
    );
  }

  Future<void> _writeMemory(
    String method,
    String path,
    Map<String, dynamic> body,
  ) async {
    if (!_canChangeMemory) return;
    await _performMemoryWrite((
      method: method,
      path: path,
      body: {'operationId': _uuid.v4(), ...body},
    ));
  }

  Future<void> _performMemoryWrite(_MemoryWrite intent) async {
    if (loading) return;
    setState(() {
      _memoryPending = intent;
      _memoryError = null;
      loading = true;
    });
    try {
      final (method: method, path: path, body: body) = intent;
      await switch (method) {
        'POST' => widget.api.post(path, data: body),
        'PATCH' => widget.api.patch(path, data: body),
        'PUT' => widget.api.put(path, data: body),
        'DELETE' => widget.api.delete(path, data: body),
        _ => throw StateError('Unsupported memory operation'),
      };
      if (!mounted) return;
      _memoryPending = null;
      _closeMemoryEditor();
      await _loadMemories(afterWrite: true);
    } catch (e) {
      if (!mounted) return;
      if (e is ApiException &&
          e.code != 'invalid_response' &&
          const [400, 404, 409, 413].contains(e.statusCode)) {
        _memoryPending = null;
        _memoryConflict = e.statusCode == 409;
        _memoryError = _memoryConflict ? '记忆已变化，已保留当前输入。' : e.message;
      } else {
        _memoryError = '操作结果尚未确认。';
      }
    } finally {
      if (mounted) setState(() => loading = false);
    }
  }

  Future<void> _clearMemories() async {
    final confirmed = await _confirmMemoryRemoval(
      title: '清空全部 ${memories.length} 条记忆？',
      description: '之后的对话将不再使用这些记忆，历史回答保留。',
      action: '确认清空全部记忆',
    );
    if (confirmed && mounted) await _writeMemory('DELETE', _memoryPath, {});
  }

  Future<void> _revokeMemory(Map<String, dynamic> memory) async {
    final confirmed = await _confirmMemoryRemoval(
      title: '撤销这条记忆？',
      description: '${memory['content']}\n\n之后的对话将不再使用这条记忆，历史回答保留。',
      action: '确认撤销记忆',
    );
    if (confirmed && mounted) {
      await _writeMemory('DELETE', '$_memoryPath/${memory['id']}', {
        'baseRevision': memory['revision'],
      });
    }
  }

  Future<bool> _confirmMemoryRemoval({
    required String title,
    required String description,
    required String action,
  }) async =>
      await showKbDialog<bool>(
        context: context,
        builder: (context) => ensureAgentShadTheme(
          context,
          child: AlertDialog(
            title: Text(title),
            content: Text(description),
            scrollable: true,
            actions: <Widget>[
              ShadButton.ghost(
                size: ShadButtonSize.sm,
                onPressed: () => Navigator.pop(context, false),
                child: const Text('取消'),
              ),
              ShadButton.destructive(
                size: ShadButtonSize.sm,
                onPressed: () => Navigator.pop(context, true),
                child: Text(action),
              ),
            ],
          ),
        ),
      ) ==
      true;
}
