import 'dart:async';

// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../app/responsive_layout.dart';
import '../../data/account_preferences.dart';
import '../../data/api_client.dart';
import '../../platform/android_updater_bridge.dart';
import '../../ui/core/ui_core.dart';
import '../agent/agent_settings.dart';
import '../agent/capture_grant_settings.dart';
import 'data_settings.dart';
import 'devices_settings_section.dart';
import 'general_settings_section.dart';
import 'settings_navigation.dart';
import 'settings_ui_helpers.dart';
import 'shortcuts_settings.dart';
import 'tool_service_settings.dart';
import 'trash_settings.dart';

export 'settings_navigation.dart' show SettingsCategory;

class SettingsScreen extends StatefulWidget {
  const SettingsScreen({
    super.key,
    required this.api,
    this.accountPreferences,
    this.initialCategory = SettingsCategory.general,
    this.initialAgentTab,
    this.conversationId,
    this.onClose,
    this.onOpenAgent,
    this.onImported,
    this.onTrashRestored,
    this.androidUpdaterBridge,
    this.androidUpdateVersion,
  });

  final ApiClient api;
  final SettingsCategory initialCategory;
  final AgentSettingsTab? initialAgentTab;
  final String? conversationId;
  final VoidCallback? onClose;
  final VoidCallback? onOpenAgent;
  final VoidCallback? onImported;
  final ValueChanged<bool>? onTrashRestored;
  final AccountPreferences? accountPreferences;
  final AndroidUpdaterBridge? androidUpdaterBridge;
  final String? androidUpdateVersion;

  @override
  State<SettingsScreen> createState() => SettingsScreenState();
}

class SettingsScreenState extends State<SettingsScreen> {
  static const double _narrowBreakpoint = 840;
  static const double _navWidth = 190;
  static const double _contentMaxWidth = 660;

  late SettingsCategory _category = widget.initialCategory;
  late final _visited = {_category};
  final _filter = TextEditingController();
  late final ShadSelectController<SettingsCategory> _categorySelectController =
      ShadSelectController<SettingsCategory>(initialValue: {_category});

  final _tools = GlobalKey();
  final _mcp = GlobalKey();
  final _capture = GlobalKey();
  final _androidUpdate = GlobalKey();
  // Keeps visited settings tabs mounted across narrow/wide breakpoint resizes.
  final _panelsKey = GlobalKey();
  late final _preferences =
      widget.accountPreferences ?? AccountPreferences(widget.api);

  @override
  void initState() {
    super.initState();
    _loadCategory(_category);
    if (widget.androidUpdateVersion != null) _revealAndroidUpdate();
  }

  @override
  void dispose() {
    _filter.dispose();
    _categorySelectController.dispose();
    if (widget.accountPreferences == null) _preferences.dispose();
    super.dispose();
  }

  @override
  void didUpdateWidget(SettingsScreen oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.initialCategory != widget.initialCategory) {
      showCategory(widget.initialCategory);
    }
    if (widget.androidUpdateVersion != null &&
        oldWidget.androidUpdateVersion != widget.androidUpdateVersion) {
      showCategory(SettingsCategory.general);
      _revealAndroidUpdate();
    }
  }

  void _revealAndroidUpdate() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted || _category != SettingsCategory.general) return;
      if (_androidUpdate.currentContext case final context?) {
        unawaited(
          Scrollable.ensureVisible(
            context,
            duration: const Duration(milliseconds: 180),
          ),
        );
      }
    });
  }

  void showCategory(SettingsCategory next) {
    if (next == _category) return;
    setState(() => _category = next);
    _categorySelectController.value = {next};
    if (_visited.add(next)) _loadCategory(next);
  }

  void _loadCategory(SettingsCategory category) {
    if (category == SettingsCategory.general) _preferences.load(refresh: true);
  }

  void _reveal(GlobalKey key) {
    if (key.currentContext case final panel?) {
      Scrollable.ensureVisible(
        panel,
        duration: KbMotion.expandOf(context),
        curve: KbMotion.curve,
      );
    }
  }

  List<Widget> _connectionSettings() => <Widget>[
    const SettingsSectionHeader(
      title: '连接与授权',
      description: '管理工具服务、MCP 连接和会话的收集权限。',
    ),
    Padding(
      padding: const EdgeInsets.only(bottom: 14),
      child: Wrap(
        spacing: 8,
        runSpacing: 8,
        children: <Widget>[
          for (final (label, icon, target) in <(String, IconData, GlobalKey)>[
            ('工具服务', LucideIcons.wrench, _tools),
            ('MCP 服务', LucideIcons.plug, _mcp),
            ('收集授权', LucideIcons.inbox, _capture),
          ])
            ShadButton.outline(
              size: ShadButtonSize.sm,
              onPressed: () => _reveal(target),
              leading: Icon(icon, size: 13),
              child: Text(label),
            ),
        ],
      ),
    ),
    ToolServiceSettings(key: _tools, api: widget.api),
    const SizedBox(height: 16),
    AgentSettings(
      key: _mcp,
      api: widget.api,
      inline: true,
      tabs: const [AgentSettingsTab.connections],
    ),
    const SizedBox(height: 16),
    CaptureGrantSettings(
      key: _capture,
      api: widget.api,
      initialConversationId: widget.conversationId,
      onOpenAgent: widget.onOpenAgent,
    ),
  ];

  List<Widget> _contents(SettingsCategory category) => switch (category) {
    SettingsCategory.general => <Widget>[
      GeneralSettingsSection(
        preferences: _preferences,
        androidUpdateKey: _androidUpdate,
        androidUpdaterBridge: widget.androidUpdaterBridge,
        androidUpdateVersion: widget.androidUpdateVersion,
      ),
    ],
    SettingsCategory.agent => <Widget>[
      const SettingsSectionHeader(
        title: 'Agent',
        description: '管理长期记忆、技能、默认审批策略与执行限制。',
      ),
      AgentSettings(
        api: widget.api,
        conversationId: widget.conversationId,
        inline: true,
        initialTab: widget.initialAgentTab,
        onOpenModels: () => showCategory(SettingsCategory.models),
        tabs: const [
          AgentSettingsTab.skills,
          AgentSettingsTab.approval,
          AgentSettingsTab.memory,
          AgentSettingsTab.budget,
        ],
      ),
    ],
    SettingsCategory.models => <Widget>[
      const SettingsSectionHeader(
        title: '模型服务',
        description: '默认模型只影响新会话。已有会话保留自己的选择。',
      ),
      AgentSettings(
        api: widget.api,
        inline: true,
        tabs: const [AgentSettingsTab.models],
      ),
    ],
    SettingsCategory.data => <Widget>[
      DataSettings(api: widget.api, onImported: widget.onImported),
    ],
    SettingsCategory.connections => _connectionSettings(),
    SettingsCategory.devices => <Widget>[
      DevicesSettingsSection(api: widget.api),
    ],
    SettingsCategory.trash => <Widget>[
      TrashSettings(api: widget.api, onRestored: widget.onTrashRestored),
    ],
    SettingsCategory.shortcuts => const <Widget>[ShortcutsSettings()],
  };

  Widget _panels(BuildContext context) {
    final compact = isCompactViewport(context);
    return KbAnimatedIndexedStack(
      index: _category.index,
      children: <Widget>[
        for (final entry in SettingsCategory.values)
          if (_visited.contains(entry))
            ExcludeFocus(
              excluding: _category != entry,
              child: SingleChildScrollView(
                key: PageStorageKey(entry),
                padding: EdgeInsets.fromLTRB(
                  compact ? 16 : 36,
                  compact ? 12 : 16,
                  compact ? 16 : 36,
                  compact ? 108 : 28,
                ),
                child: Center(
                  child: ConstrainedBox(
                    constraints: const BoxConstraints(
                      maxWidth: _contentMaxWidth,
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: _contents(entry),
                    ),
                  ),
                ),
              ),
            )
          else
            const SizedBox.shrink(),
      ],
    );
  }

  @override
  Widget build(BuildContext context) {
    return ensureKbShadTheme(
      context,
      child: ColoredBox(
        color: Colors.transparent,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            SettingsHeader(onClose: widget.onClose),
            Expanded(
              child: LayoutBuilder(
                builder: (context, constraints) {
                  final panels = Expanded(
                    child: KeyedSubtree(
                      key: _panelsKey,
                      child: _panels(context),
                    ),
                  );
                  if (constraints.maxWidth <= _narrowBreakpoint) {
                    return Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: <Widget>[
                        SettingsNarrowCategoryPicker(
                          selectedCategory: _category,
                          controller: _categorySelectController,
                          onSelected: showCategory,
                        ),
                        panels,
                      ],
                    );
                  }
                  return Row(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: <Widget>[
                      SettingsLeftNavigation(
                        width: _navWidth,
                        selectedCategory: _category,
                        filterController: _filter,
                        onSelectCategory: showCategory,
                        onFilterChanged: () => setState(() {}),
                        onClearFilter: () => setState(_filter.clear),
                      ),
                      panels,
                    ],
                  );
                },
              ),
            ),
          ],
        ),
      ),
    );
  }
}
