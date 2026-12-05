import 'dart:math' as math;

// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../app/responsive_layout.dart';
import '../../ui/core/ui_core.dart';
import '../../data/api_client.dart';
import 'agent_approval_settings.dart';
import 'agent_budget_settings.dart';
import 'agent_connection_settings.dart';
import 'agent_memory_settings.dart';
import 'agent_model_settings.dart';
import 'agent_settings_section.dart';
import 'agent_skill_settings.dart';
import 'agent_ui_kit.dart';
import 'capture_grant_settings.dart';

enum AgentSettingsTab {
  skills('技能'),
  approval('审批模式'),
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
  late final Map<AgentSettingsTab, AgentSettingsSection> sections;
  late AgentSettingsTab tab = widget.tabs.first;
  AgentSettingsSection? get section => sections[tab];
  bool get loading => section?.loading ?? false;

  @override
  void initState() {
    super.initState();
    ApiClient api() => widget.api;
    sections = {
      AgentSettingsTab.skills: AgentSkillSettings(api),
      AgentSettingsTab.approval: AgentApprovalSettings(api),
      AgentSettingsTab.models: AgentModelSettings(api),
      AgentSettingsTab.memory: AgentMemorySettings(api),
      AgentSettingsTab.connections: AgentConnectionSettings(api),
      AgentSettingsTab.budget: AgentBudgetSettings(api, widget.conversationId),
    };
    for (final section in sections.values) {
      section.addListener(_changed);
    }
    section?.load();
  }

  void _changed() {
    if (mounted) setState(() {});
  }

  @override
  void dispose() {
    for (final section in sections.values) {
      section
        ..removeListener(_changed)
        ..dispose();
    }
    super.dispose();
  }

  void _select(AgentSettingsTab next) {
    if (loading || next == tab) return;
    setState(() => tab = next);
    section?.load();
  }

  List<Widget> _content(BuildContext context) {
    final section = this.section;
    if (section == null) {
      return [
        CaptureGrantSettings(
          api: widget.api,
          initialConversationId: widget.conversationId,
          chooseConversation: false,
        ),
      ];
    }
    final layout = !widget.inline
        ? AgentSettingsLayout.dialog
        : widget.tabs.length == 1
        ? AgentSettingsLayout.inlineSingle
        : AgentSettingsLayout.inlineTabs;
    return [
      if (section.error case final message?)
        KbBanner(
          message: message,
          tone: KbStatusTone.danger,
          margin: const EdgeInsets.only(bottom: 12),
          trailing: ShadButton.ghost(
            size: ShadButtonSize.sm,
            onPressed: loading ? null : section.load,
            child: const Text('重试'),
          ),
          rounded: true,
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
        ),
      if (loading) const AgentLoadingPlaceholder(lines: 2),
      ...section.content(context, layout),
    ];
  }

  @override
  Widget build(BuildContext context) {
    return ensureKbShadTheme(context, child: Builder(builder: _buildBody));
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
          ..._content(context),
        ],
      );
    }

    final viewport = MediaQuery.sizeOf(context);
    final compact = isCompactViewport(context);
    return Dialog(
      insetPadding: compact
          ? const EdgeInsets.all(12)
          : const EdgeInsets.symmetric(horizontal: 24, vertical: 24),
      clipBehavior: Clip.antiAlias,
      child: SizedBox(
        width: math.min(viewport.width - (compact ? 24 : 48), 840.0),
        height: math.min(viewport.height * 0.86, 660.0),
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
                child: compact
                    ? Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: <Widget>[
                          Container(
                            color: kb.sidebar,
                            padding: const EdgeInsets.symmetric(
                              horizontal: 12,
                              vertical: 8,
                            ),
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
                          Divider(height: 1, color: kb.line),
                          Expanded(
                            child: ListView(
                              padding: const EdgeInsets.all(16),
                              children: _content(context),
                            ),
                          ),
                        ],
                      )
                    : Row(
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
                              children: _content(context),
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
      AgentSettingsTab.approval => LucideIcons.shieldCheck,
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
}
