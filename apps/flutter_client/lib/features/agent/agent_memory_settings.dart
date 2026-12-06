// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';

import 'package:uuid/uuid.dart';

import '../../data/api_client.dart';
import 'agent_embedding_api.dart';
import 'agent_protocol.dart';
import 'agent_ui_kit.dart';
import 'agent_settings_section.dart';

const _memoryPath = '/api/v1/agent/memories';
const _memorySettingsPath = '/api/v1/agent/memory-settings';
const _memoryCapacity = 500;

typedef _MemoryWrite = ({
  String method,
  String path,
  Map<String, dynamic> body,
});

class AgentMemorySettings extends AgentSettingsSection {
  AgentMemorySettings(super.api, {this.onOpenModels});

  final VoidCallback? onOpenModels;
  final _uuid = const Uuid();
  var _memories = <Map<String, dynamic>>[];
  Map<String, dynamic> _memorySettings = {};
  AgentEmbeddingSettingsView? _embeddingSettings;
  final _memoryDraft = TextEditingController();
  final _searchController = TextEditingController();
  Map<String, dynamic>? _editingMemory;
  _MemoryWrite? _memoryPending;
  bool _memoryReady = false, _memoryEditing = false, _memoryConflict = false;
  String? _memoryError;

  @override
  Future<void> read() => _loadMemories();

  @override
  void dispose() {
    _memoryDraft.dispose();
    _searchController.dispose();
    super.dispose();
  }

  bool get _canChangeMemory =>
      _memoryReady && !loading && _memoryPending == null && !_memoryConflict;

  @override
  List<Widget> content(BuildContext context, AgentSettingsLayout layout) {
    final kb = context.kb;
    final editingId = _editingMemory?['id'];
    final missing =
        editingId != null && !_memories.any((row) => row['id'] == editingId);
    final canToggle = _canChangeMemory && !_memoryEditing;
    final filtered = _filteredMemories();
    final embedding = _embeddingSettings;

    return <Widget>[
      agentSettingsHeading(
        context,
        layout,
        '长期记忆',
        'Agent 可在聊天中记住你的长期偏好，并在你询问往事时查找以前的任务。',
      ),
      if (_memorySettings['revision'] is int || embedding != null)
        SettingsGroup(
          children: <Widget>[
            if (_memorySettings['revision'] is int)
              SettingsRow(
                title: '启用长期记忆',
                description: '允许 Agent 跨对话记住你的写作习惯与偏好。',
                trailing: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: <Widget>[
                    PopupMenuButton<String>(
                      tooltip: '更多记忆操作',
                      enabled: canToggle,
                      icon: Icon(
                        LucideIcons.ellipsis,
                        size: 16,
                        color: kb.fgMuted,
                      ),
                      onSelected: (_) => _clearMemories(context),
                      itemBuilder: (menuContext) => <PopupMenuEntry<String>>[
                        kbPopupMenuItem<String>(
                          menuContext,
                          value: 'clear',
                          icon: LucideIcons.trash2,
                          label: '清空全部',
                          destructive: true,
                        ),
                      ],
                    ),
                    ShadSwitch(
                      key: const ValueKey('agent-memory-enabled-switch'),
                      value: _memorySettings['enabled'] == true,
                      enabled: canToggle,
                      onChanged: (value) =>
                          _writeMemory('PUT', _memorySettingsPath, {
                            'baseRevision': _memorySettings['revision'],
                            'enabled': value,
                          }),
                    ),
                  ],
                ),
              ),
            if (embedding != null) _embeddingStatusRow(context, embedding),
          ],
        ),
      if (_memoryError case final message?)
        KbBanner(
          message: message,
          tone: KbStatusTone.danger,
          margin: const EdgeInsets.only(bottom: 12),
          trailing: _memoryPending != null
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
                  onPressed: loading ? null : load,
                  child: Text(_memoryConflict ? '载入最新内容' : '重试'),
                )
              : null,
          rounded: true,
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
        ),
      if (_memoryEditing && missing)
        SettingsGroup(
          title: '编辑记忆',
          children: <Widget>[
            Padding(
              padding: const EdgeInsets.all(14),
              child: _memoryEditor(context, missing: missing),
            ),
          ],
        ),
      if (_memoryReady && _memories.isEmpty)
        const KbEmptyState(
          icon: LucideIcons.brain,
          title: '还没有记忆',
          description: '直接在聊天里告诉 Agent，例如“以后写周报时先列风险”。',
        )
      else if (_memories.isNotEmpty) ...<Widget>[
        _memorySearchBar(context, filtered.length),
        if (filtered.isEmpty)
          SettingsGroup(
            title: '已保存记忆',
            children: <Widget>[
              SettingsRow(
                title: '没有匹配的记忆',
                description: '换个关键词或清空搜索条件查看全部 ${_memories.length} 条记忆。',
                trailing: ShadButton.outline(
                  size: ShadButtonSize.sm,
                  onPressed: () => update(_searchController.clear),
                  child: const Text('清空搜索'),
                ),
              ),
            ],
          )
        else
          SettingsGroup(
            title: '已保存记忆',
            children: <Widget>[
              for (final memory in filtered)
                SettingsRow(
                  title: '${memory['content']}',
                  description: memory['scope'] == null
                      ? null
                      : '适用于${memory['scope']}',
                  onTap: canToggle ? () => _editMemory(memory) : null,
                  trailing: IconButton(
                    tooltip: '撤销记忆',
                    onPressed: canToggle
                        ? () => _revokeMemory(context, memory)
                        : null,
                    icon: Icon(LucideIcons.trash2, size: 15, color: kb.fgMuted),
                  ),
                  expandedChild: _memoryEditing && memory['id'] == editingId
                      ? _memoryEditor(context)
                      : null,
                ),
            ],
          ),
      ],
    ];
  }

  Widget _embeddingStatusRow(
    BuildContext context,
    AgentEmbeddingSettingsView embedding,
  ) {
    final kb = context.kb;
    final state = embedding.status.state;
    return SettingsRow(
      key: const ValueKey('agent-memory-embedding-status'),
      leading: Icon(
        LucideIcons.sparkles,
        size: 15,
        color: embedding.enabled && embedding.providerAvailable
            ? kb.amber
            : kb.fgMuted,
      ),
      title: '语义检索',
      description: agentEmbeddingSummary(embedding),
      descriptionMaxLines: 3,
      trailing: Wrap(
        spacing: 8,
        runSpacing: 6,
        crossAxisAlignment: WrapCrossAlignment.center,
        children: <Widget>[
          KbStatusPill(
            key: const ValueKey('agent-memory-embedding-badge'),
            label: agentEmbeddingStateLabel(state),
            tone: agentEmbeddingStateTone(state),
            breathing: state == 'indexing',
          ),
          if (onOpenModels != null)
            ShadButton.outline(
              key: const ValueKey('agent-memory-open-models'),
              size: ShadButtonSize.sm,
              onPressed: onOpenModels,
              trailing: const Icon(LucideIcons.arrowRight, size: 13),
              child: const Text('前往模型服务'),
            ),
        ],
      ),
    );
  }

  Widget _memorySearchBar(BuildContext context, int matchedCount) {
    final kb = context.kb;
    final hasQuery = _searchController.text.trim().isNotEmpty;
    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: Row(
        children: <Widget>[
          Expanded(
            child: ShadInput(
              key: const ValueKey('agent-memory-search-input'),
              controller: _searchController,
              autocorrect: false,
              placeholder: const Text('搜索记忆…'),
              leading: Icon(LucideIcons.search, size: 14, color: kb.fgFaint),
              trailing: hasQuery
                  ? Tooltip(
                      message: '清空搜索',
                      child: ShadButton.ghost(
                        height: 22,
                        width: 22,
                        padding: EdgeInsets.zero,
                        onPressed: () => update(_searchController.clear),
                        child: Icon(LucideIcons.x, size: 13, color: kb.fgMuted),
                      ),
                    )
                  : null,
              onChanged: (_) => update(() {}),
            ),
          ),
          const SizedBox(width: 10),
          Text(
            '$matchedCount / $_memoryCapacity 条',
            key: const ValueKey('agent-memory-count'),
            style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted),
          ),
        ],
      ),
    );
  }

  List<Map<String, dynamic>> _filteredMemories() {
    final query = _searchController.text.trim().toLowerCase();
    if (query.isEmpty) return _memories;
    final terms = query.split(RegExp(r'\s+')).where((term) => term.isNotEmpty);
    return <Map<String, dynamic>>[
      for (final memory in _memories)
        if (_matchesMemory(memory, terms)) memory,
    ];
  }

  bool _matchesMemory(Map<String, dynamic> memory, Iterable<String> terms) {
    final haystack = <Object?>[
      memory['content'],
      memory['scope'],
      memory['topic'],
      memory['status'],
    ].whereType<String>().join(' ').toLowerCase();
    return terms.every(haystack.contains);
  }

  Widget _memoryEditor(BuildContext context, {bool missing = false}) {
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
            labelText: '纠正内容',
            helperText: '请勿保存密码或密钥等敏感信息。',
            border: OutlineInputBorder(
              borderRadius: kb.borderRadiusTile,
              borderSide: BorderSide(color: kb.hairline, width: 0.5),
            ),
            enabledBorder: OutlineInputBorder(
              borderRadius: kb.borderRadiusTile,
              borderSide: BorderSide(color: kb.hairline, width: 0.5),
            ),
            focusedBorder: OutlineInputBorder(
              borderRadius: kb.borderRadiusTile,
              borderSide: BorderSide(color: kb.amber, width: 1.2),
            ),
          ),
          onChanged: (_) => update(() {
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
                  : () => update(_closeMemoryEditor),
              child: const Text('取消'),
            ),
          ],
        ),
      ],
    );
  }

  Future<AgentEmbeddingSettingsView?> _tryLoadEmbeddingSettings() async {
    try {
      return await api.getEmbeddingSettings();
    } catch (_) {
      return null;
    }
  }

  Future<void> _loadMemories({bool afterWrite = false}) async {
    final embeddingFuture = _tryLoadEmbeddingSettings();
    try {
      final values = await Future.wait([
        api.get(_memoryPath),
        api.get(_memorySettingsPath),
      ]);
      final embedding = await embeddingFuture;
      if (!active) return;
      _memories = agentList(values[0]);
      _memorySettings = agentMap(values[1]);
      _embeddingSettings = embedding;
      _memoryReady = true;
      _memoryConflict = false;
      _memoryError = _memoryPending == null ? null : '操作结果尚未确认。';
      for (final memory in _memories) {
        if (memory['id'] == _editingMemory?['id']) {
          _editingMemory = memory;
          break;
        }
      }
    } catch (_) {
      await embeddingFuture;
      if (!active) return;
      _memoryReady = false;
      _memoryError = afterWrite ? '操作已完成，列表未能更新。' : '个人记忆尚未读取，请重试。';
    }
  }

  void _editMemory(Map<String, dynamic> memory) {
    update(() {
      _memoryEditing = true;
      _editingMemory = memory;
      _memoryDraft.text = memory['content'] as String? ?? '';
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
    if (memory == null) return;
    final content = _memoryDraft.text.trim();
    if (content.runes.length > 1024) {
      update(() => _memoryError = '记忆内容最多 1024 个字符。');
      return;
    }
    _writeMemory('PATCH', '$_memoryPath/${memory['id']}', {
      'baseRevision': memory['revision'],
      'content': content,
    });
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
    update(() {
      _memoryPending = intent;
      _memoryError = null;
      loading = true;
    });
    try {
      final (method: method, path: path, body: body) = intent;
      await switch (method) {
        'PATCH' => api.patch(path, data: body),
        'PUT' => api.put(path, data: body),
        'DELETE' => api.delete(path, data: body),
        _ => throw StateError('Unsupported memory operation'),
      };
      if (!active) return;
      _memoryPending = null;
      _closeMemoryEditor();
      await _loadMemories(afterWrite: true);
    } catch (e) {
      if (!active) return;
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
      if (active) update(() => loading = false);
    }
  }

  Future<void> _clearMemories(BuildContext context) async {
    final confirmed = await _confirmMemoryRemoval(
      context,
      title: _memories.isEmpty
          ? '清除尚未生效的偏好观察？'
          : '清空全部 ${_memories.length} 条记忆？',
      description: '同时清除尚未生效的偏好观察，历史回答保留。',
      action: '确认清空全部记忆',
    );
    if (confirmed && active) await _writeMemory('DELETE', _memoryPath, {});
  }

  Future<void> _revokeMemory(
    BuildContext context,
    Map<String, dynamic> memory,
  ) async {
    final confirmed = await _confirmMemoryRemoval(
      context,
      title: '撤销这条记忆？',
      description: '${memory['content']}\n\n之后的对话将不再使用这条记忆，历史回答保留。',
      action: '确认撤销记忆',
    );
    if (confirmed && active) {
      await _writeMemory('DELETE', '$_memoryPath/${memory['id']}', {
        'baseRevision': memory['revision'],
      });
    }
  }

  Future<bool> _confirmMemoryRemoval(
    BuildContext context, {
    required String title,
    required String description,
    required String action,
  }) async =>
      await showKbDialog<bool>(
        context: context,
        builder: (context) => ensureKbShadTheme(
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
