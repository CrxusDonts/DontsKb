// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';
import 'agent_mcp_connection_form.dart';
import 'agent_protocol.dart';
import 'agent_settings_section.dart';
import 'agent_ui_kit.dart';

class AgentConnectionSettings extends AgentSettingsSection {
  AgentConnectionSettings(super.api);

  var _connections = <Map<String, dynamic>>[];
  var _grants = <String, List<Map<String, dynamic>>>{};

  @override
  Future<void> read() async {
    final connections = agentList(await api.get(agentMcpConnectionsPath));
    final grants = await Future.wait(
      connections.map((row) async {
        final id = row['id'] as String;
        return MapEntry(
          id,
          agentList(await api.get('${agentMcpConnectionPath(id)}/grants')),
        );
      }),
    );
    if (!active) return;
    _connections = connections;
    _grants = Map.fromEntries(grants);
  }

  Future<void> _open(
    BuildContext context, {
    Map<String, dynamic>? existing,
  }) async {
    await showAgentMcpConnectionForm(context, api, existing: existing);
    await load();
  }

  Future<void> _revoke(BuildContext context, String title, String path) async {
    final confirmed = await showKbDialog<bool>(
      context: context,
      builder: (dialog) => ensureKbShadTheme(
        dialog,
        child: AlertDialog(
          title: Text(title),
          content: const Text('撤销后，Agent 无法继续使用这项权限。'),
          actions: [
            ShadButton.ghost(
              onPressed: () => Navigator.pop(dialog, false),
              child: const Text('取消'),
            ),
            ShadButton.destructive(
              onPressed: () => Navigator.pop(dialog, true),
              child: const Text('撤销'),
            ),
          ],
        ),
      ),
    );
    if (confirmed == true && active) await action(() => api.delete(path));
  }

  @override
  List<Widget> content(BuildContext context, AgentSettingsLayout layout) => [
    agentSettingsHeading(
      context,
      layout,
      '服务连接',
      '在对话中批准具体业务范围，在这里管理连接和已授权资源。',
      actions: [
        ShadButton.outline(
          size: ShadButtonSize.sm,
          onPressed: loading ? null : load,
          child: const Text('重新读取连接'),
        ),
        const SizedBox(width: 8),
        ShadButton(
          size: ShadButtonSize.sm,
          onPressed: loading ? null : () => _open(context),
          child: const Text('添加连接'),
        ),
      ],
    ),
    if (_connections.isEmpty && !loading)
      const KbEmptyState(icon: LucideIcons.plug, title: '暂无连接'),
    for (final connection in _connections) _connection(context, connection),
  ];

  Widget _connection(BuildContext context, Map<String, dynamic> row) {
    final id = row['id'] as String;
    final connectionPath = agentMcpConnectionPath(id);
    final revoked = row['revokedAt'] != null;
    final ready = agentMcpConnectionReady(row);
    final profile = row['profile'] as String;
    final scoped = (_grants[id] ?? []).where(
      (grant) => grant['revokedAt'] == null,
    );
    final kb = context.kb;
    return SettingsGroup(
      children: [
        SettingsRow(
          leading: Icon(
            LucideIcons.plug,
            size: 16,
            color: revoked
                ? kb.fgFaint
                : ready
                ? kb.success
                : kb.amber,
          ),
          title:
              '${row['name']} · ${revoked
                  ? '已撤销'
                  : ready
                  ? '已连接'
                  : '待连接'}',
          description: '${row['endpoint'] ?? agentMcpServiceLabel(profile)}',
          trailing: revoked
              ? null
              : Wrap(
                  spacing: 4,
                  children: [
                    ShadButton.ghost(
                      size: ShadButtonSize.sm,
                      onPressed: loading
                          ? null
                          : ready
                          ? () =>
                                action(() => api.post('$connectionPath/probe'))
                          : () => _open(context, existing: row),
                      child: Text(ready ? '重新检测' : '继续连接'),
                    ),
                    ShadButton.ghost(
                      size: ShadButtonSize.sm,
                      onPressed: loading
                          ? null
                          : () => _revoke(context, '撤销连接？', connectionPath),
                      child: const Text('撤销连接'),
                    ),
                  ],
                ),
        ),
        for (final grant in scoped)
          SettingsRow(
            title: grant['resource'] == 'connection'
                ? '整个连接'
                : '${grant['resource']}',
            trailing: ShadButton.ghost(
              size: ShadButtonSize.sm,
              onPressed: loading
                  ? null
                  : () => _revoke(
                      context,
                      '撤销访问权限？',
                      '/api/v1/agent/connection-grants/${Uri.encodeComponent(grant['id'] as String)}',
                    ),
              child: const Text('撤销授权'),
            ),
          ),
      ],
    );
  }
}
