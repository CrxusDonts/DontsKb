// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';
import 'agent_policy.dart';
import 'agent_protocol.dart';
import 'agent_settings_section.dart';

class AgentBudgetSettings extends AgentSettingsSection {
  AgentBudgetSettings(super.api, String? conversationId)
    : policy = AgentPolicyController(api(), conversationId: conversationId);

  final AgentPolicyController policy;
  final _fields = <String, TextEditingController>{
    for (final key in [
      'activeMillis',
      'modelRequests',
      'toolCalls',
      'outputTokens',
    ])
      key: TextEditingController(),
  };

  @override
  Future<void> read() async {
    await policy.loadBudget();
    if (active && !policy.budgetPending) _fillBudget();
  }

  @override
  void dispose() {
    policy.dispose();
    for (final field in _fields.values) {
      field.dispose();
    }
    super.dispose();
  }

  @override
  List<Widget> content(BuildContext context, AgentSettingsLayout layout) {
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
      agentSettingsHeading(context, layout, '执行限制', '新一轮处理时生效；服务器部署上限可能限制实际值。'),
      if (settings == null)
        const KbEmptyState(icon: LucideIcons.gauge, title: '尚未读取执行限制。')
      else ...<Widget>[
        SettingsGroup(
          children: <Widget>[
            for (final entry in _fields.entries)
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
          KbBanner(
            message: policy.error!,
            tone: KbStatusTone.danger,
            margin: const EdgeInsets.only(bottom: 10),
            rounded: true,
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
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
                        await read();
                        update(() {});
                      } catch (e) {
                        update(() => error = '$e');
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
    for (final entry in _fields.entries) {
      final value = num.tryParse(entry.value.text.trim());
      if (value == null || !value.isFinite) {
        update(() => error = '请输入有效的执行限制。');
        return;
      }
      final scaled = entry.key == 'activeMillis' ? value * 60000 : value;
      if (scaled != scaled.roundToDouble()) {
        update(() => error = '执行限制必须为有效的整数值。');
        return;
      }
      values[entry.key] = scaled.toInt();
    }
    final ok = await policy.saveBudget(values);
    if (!active) return;
    update(() {
      error = null;
      if (ok) _fillBudget();
    });
  }

  void _fillBudget() {
    final requested = agentMap(policy.budget?['requested']);
    for (final entry in _fields.entries) {
      final value = requested[entry.key];
      entry.value.text = entry.key == 'activeMillis' && value is int
          ? (value % 60000 == 0 ? '${value ~/ 60000}' : '${value / 60000}')
          : '${value ?? ''}';
    }
  }
}
