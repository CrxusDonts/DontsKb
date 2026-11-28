// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';
import 'agent_protocol.dart';
import 'agent_skill_document.dart';
import 'agent_skill_editor.dart';
import 'agent_skill_import.dart';
import 'agent_ui_kit.dart';
import 'agent_settings_section.dart';

class AgentSkillSettings extends AgentSettingsSection {
  AgentSkillSettings(super.api);

  List<Map<String, dynamic>> _skills = [];

  @override
  Future<void> read() async {
    final skills = agentList(await api.get(agentSkillsPath));
    if (active) _skills = skills;
  }

  @override
  List<Widget> content(BuildContext context, AgentSettingsLayout layout) {
    final builtin = _skills.where((skill) => skill['builtin'] == true).toList();
    final personal = _skills
        .where((skill) => skill['builtin'] != true)
        .toList();
    return <Widget>[
      agentSettingsHeading(
        context,
        layout,
        '技能',
        '编写或导入 SKILL.md。启用后，Agent 可按需使用，也可在发送消息时指定。',
        actions: <Widget>[
          ShadButton.outline(
            size: ShadButtonSize.sm,
            onPressed: loading ? null : () => _importSkill(context),
            leading: const Icon(LucideIcons.upload, size: 14),
            child: const Text('导入技能'),
          ),
          const SizedBox(width: 8),
          ShadButton(
            size: ShadButtonSize.sm,
            onPressed: loading ? null : () => _editSkill(context, null),
            leading: const Icon(LucideIcons.plus, size: 14),
            child: const Text('新建技能'),
          ),
        ],
      ),
      if (builtin.isNotEmpty)
        SettingsGroup(
          title: '内置技能',
          children: <Widget>[
            for (final skill in builtin) _skillRow(context, skill),
          ],
        ),
      SettingsGroup(
        title: '我的技能',
        children: <Widget>[
          if (personal.isEmpty && !loading)
            const SettingsRow(title: '暂无自定义技能', description: '点击右上角新建或导入技能。'),
          for (final skill in personal) _skillRow(context, skill),
        ],
      ),
    ];
  }

  Widget _skillRow(BuildContext context, Map<String, dynamic> skill) {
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
      onTap: loading ? null : () => _editSkill(context, skill),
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
              onPressed: loading ? null : () => _deleteSkill(context, skill),
              icon: Icon(LucideIcons.trash2, size: 15, color: kb.fgMuted),
            ),
          ShadSwitch(
            key: ValueKey('agent-skill-switch-$id'),
            value: skill['enabled'] == true,
            enabled: !loading,
            onChanged: (value) => action(
              () => api.patch(
                '${agentSkillPath(id)}/enabled',
                data: {'enabled': value},
              ),
            ),
          ),
        ],
      ),
    );
  }

  Future<void> _editSkill(
    BuildContext context,
    Map<String, dynamic>? skill,
  ) async {
    final saved = await showKbDialog<bool>(
      context: context,
      barrierDismissible: false,
      builder: (_) => AgentSkillEditor(api: api, skill: skill),
    );
    if (saved == true && active) await load();
  }

  Future<void> _deleteSkill(
    BuildContext context,
    Map<String, dynamic> skill,
  ) async {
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
    if (confirmed == true && active) {
      await action(() => api.delete(agentSkillPath(skill['id'] as String)));
    }
  }

  Future<void> _importSkill(BuildContext context) async {
    await showKbDialog<void>(
      context: context,
      barrierDismissible: false,
      builder: (_) => AgentSkillImport(api: api),
    );
    if (active) await load();
  }
}
