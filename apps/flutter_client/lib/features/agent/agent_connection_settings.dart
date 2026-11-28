import 'dart:async';
import 'dart:convert';

// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';

import 'package:uuid/uuid.dart';

import '../../data/api_client.dart';
import 'agent_protocol.dart';
import 'agent_ui_kit.dart';
import 'agent_settings_section.dart';

class AgentConnectionSettings extends AgentSettingsSection {
  AgentConnectionSettings(super.api);

  final _uuid = const Uuid();
  final _pending = <String, Map<String, dynamic>>{};
  final _fingerprints = <String, String>{};
  var _connections = <Map<String, dynamic>>[];
  var _connectionGrants = <String, List<Map<String, dynamic>>>{};
  Timer? _grantExpiry;

  @override
  void dispose() {
    _grantExpiry?.cancel();
    super.dispose();
  }

  static String _connectionPath(String id) =>
      '/api/v1/agent/connections/${Uri.encodeComponent(id)}';

  static String _toolGrantKey(String id, String tool) =>
      jsonEncode(['connection-grant', id, tool]);

  @override
  Future<void> read() async {
    final rows = agentList(await api.get('/api/v1/agent/connections'));
    final grants = await Future.wait(
      rows.map((row) async {
        final id = row['id'] as String;
        final values = agentList(
          await api.get('${_connectionPath(id)}/grants'),
        );
        return MapEntry(id, values);
      }),
    );
    if (!active) return;
    _connections = rows;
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
      if (!active) return;
      update(() {});
      _scheduleGrantExpiry();
    });
  }

  Future<bool> _grantTool(String id, String tool) {
    final key = _toolGrantKey(id, tool);
    return _mutation(key, (body) async {
      try {
        return await api.put('${_connectionPath(id)}/grants', data: body);
      } on ApiException catch (failure) {
        if (failure.code != 'invalid_response' &&
            const {400, 404, 409, 413}.contains(failure.statusCode)) {
          _clearMutation(key);
        }
        rethrow;
      }
    }, {'tool': tool, 'seconds': 3600});
  }

  Future<bool> _revokeToolGrant(Object? id) => action(
    () => api.delete(
      '/api/v1/agent/connection-grants/${Uri.encodeComponent(id as String)}',
    ),
  );

  @override
  List<Widget> content(BuildContext context, AgentSettingsLayout layout) {
    final now = DateTime.now();
    return <Widget>[
      agentSettingsHeading(
        context,
        layout,
        '服务连接',
        '先检测工具目录，再逐项授权。授权绑定当前设备一小时，仅用于授权后受理的任务。',
        actions: <Widget>[
          ShadButton.outline(
            size: ShadButtonSize.sm,
            onPressed: loading ? null : load,
            child: const Text('重新读取连接'),
          ),
          const SizedBox(width: 8),
          ShadButton(
            size: ShadButtonSize.sm,
            onPressed: loading ? null : () => _createConnection(context),
            leading: const Icon(LucideIcons.plus, size: 14),
            child: const Text('添加连接'),
          ),
        ],
      ),
      if (_connections.isEmpty && !loading)
        const KbEmptyState(icon: LucideIcons.plug, title: '暂无连接'),
      for (final connection in _connections)
        _connection(context, connection, now),
    ];
  }

  Widget _connection(
    BuildContext context,
    Map<String, dynamic> connection,
    DateTime now,
  ) {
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
                    for (final grant in grants) _grantRow(context, grant, now),
                    const SizedBox(height: 8),
                    OverflowBar(
                      spacing: 8,
                      children: <Widget>[
                        ShadButton.outline(
                          size: ShadButtonSize.sm,
                          onPressed: loading || revoked
                              ? null
                              : () => action(
                                  () =>
                                      api.post('${_connectionPath(id)}/probe'),
                                ),
                          child: const Text('测试连接'),
                        ),
                        ShadButton.ghost(
                          size: ShadButtonSize.sm,
                          onPressed: loading || revoked
                              ? null
                              : () => _revokeConnection(context, connection),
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

  Widget _grantRow(
    BuildContext context,
    Map<String, dynamic> grant,
    DateTime now,
  ) {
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

  Future<List<String>?> _textDialog(
    BuildContext context,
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

  Future<void> _createConnection(BuildContext context) async {
    try {
      final raw = await api.get('/api/v1/agent/connection-profiles');
      final profiles = raw is List
          ? raw.whereType<String>().toList()
          : <String>[];
      if (!active || !context.mounted) return;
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
      if (profile == null || !active || !context.mounted) return;
      final values = await _textDialog(
        context,
        '添加连接',
        ['名称', '凭据（可选）'],
        secret: {1},
        requiredFields: {0},
      );
      if (values == null || values[0].trim().isEmpty) return;
      await _mutation(
        'connection-new',
        (body) => api.post('/api/v1/agent/connections', data: body),
        {
          'name': values[0].trim(),
          'profile': profile,
          if (values[1].isNotEmpty) 'credential': values[1],
        },
      );
    } catch (e) {
      if (active) update(() => error = '$e');
    }
  }

  Future<void> _revokeConnection(
    BuildContext context,
    Map<String, dynamic> c,
  ) async {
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
      await action(() => api.delete(_connectionPath(c['id'] as String)));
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
      update(() => error = '上次操作结果未知，请以原内容重试或重新读取后核实。');
      return false;
    }
    _fingerprints[key] = fingerprint;
    final stored = _body(key, body);
    final ok = await action(() => send(stored));
    if (ok) _clearMutation(key);
    return ok;
  }

  void _clearMutation(String key) {
    _pending.remove(key);
    _fingerprints.remove(key);
  }
}
