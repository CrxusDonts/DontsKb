import 'dart:async';
import 'dart:io';

// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shadcn_ui/shadcn_ui.dart';
import 'package:unorm_dart/unorm_dart.dart' show nfkc;

import '../../app/responsive_layout.dart';
import '../../app/workspace_shell.dart';
import '../../data/account_preferences.dart';
import '../../data/api_client.dart';
import '../../platform/android_updater_bridge.dart';
import '../../platform/window_chrome.dart';
import '../../ui/core/ui_core.dart';
import '../agent/agent_settings.dart';
import '../agent/capture_grant_settings.dart';
import 'android_update_card.dart';
import 'data_settings.dart';
import 'settings_ui_helpers.dart';
import 'shortcuts_settings.dart';
import 'tool_service_settings.dart';
import 'trash_settings.dart';

enum SettingsCategory {
  general('通用', LucideIcons.slidersHorizontal),
  agent('Agent', LucideIcons.sparkles),
  models('模型服务', LucideIcons.cpu),
  data('数据管理', LucideIcons.hardDrive),
  connections('连接与授权', LucideIcons.cable),
  devices('设备与会话', LucideIcons.monitorSmartphone),
  trash('回收站', LucideIcons.trash2),
  shortcuts('快捷键', LucideIcons.keyboard);

  const SettingsCategory(this.label, this.icon);
  final String label;
  final IconData icon;
}

class SettingsScreen extends StatefulWidget {
  const SettingsScreen({
    super.key,
    required this.api,
    this.accountPreferences,
    this.initialCategory = SettingsCategory.general,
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

  static const _groups = <String, List<SettingsCategory>>{
    '工作区': [SettingsCategory.general, SettingsCategory.shortcuts],
    'AI 与能力': [
      SettingsCategory.agent,
      SettingsCategory.models,
      SettingsCategory.connections,
    ],
    '数据与安全': [
      SettingsCategory.data,
      SettingsCategory.devices,
      SettingsCategory.trash,
    ],
  };

  static const _keywords = <SettingsCategory, String>{
    SettingsCategory.general: '外观偏好 自动保存 其他设备 恢复 主题 浅色 暗色 跟随系统 正文字体 文章字体 无衬线 衬线 正文宽度 文章宽度 标准 宽 阅读 排版 更新 版本 apk',
    SettingsCategory.agent: '长期记忆 记忆 技能 skill github 执行限制 轮数 审批 bypass 免审批',
    SettingsCategory.models:
        'model 模型 服务商 responses api key base url 默认模型 推理 视觉 服务端加密保存',
    SettingsCategory.connections:
        'agent 服务连接 写入收集箱 授权 tavily 搜索 e2b 沙箱 出站代理 proxy worker mcp 收集授权',
    SettingsCategory.data: '导入 导出 markdown html zip 备份 迁移 附件',
    SettingsCategory.devices: '设备 会话 cli 浏览器扩展 browser extension token 撤销',
    SettingsCategory.trash: '回收站 删除 恢复 永久清理 卡片',
    SettingsCategory.shortcuts: '快捷键 键盘 keymap ⌘ mod 查找 缩进',
  };

  static final _searchText = {
    for (final category in SettingsCategory.values)
      category: nfkc('${category.label} ${_keywords[category]!}').toLowerCase(),
  };

  final _tools = GlobalKey();
  final _mcp = GlobalKey();
  final _capture = GlobalKey();
  final _androidUpdate = GlobalKey();
  // Keeps visited settings tabs mounted across narrow/wide breakpoint resizes.
  final _panelsKey = GlobalKey();
  late final _preferences =
      widget.accountPreferences ?? AccountPreferences(widget.api);
  List<Map<String, dynamic>> devices = [];
  int page = 1, total = 0;
  int _requestedDevicesPage = 1;
  bool loadingDevices = false;
  bool changingDevices = false;
  String? deviceError;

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
    if (category == SettingsCategory.devices) _loadDevices();
  }

  Future<void> _loadDevices([int? targetPage]) async {
    if (loadingDevices) return;
    final requestedPage = targetPage ?? _requestedDevicesPage;
    setState(() {
      loadingDevices = true;
      deviceError = null;
      _requestedDevicesPage = requestedPage;
    });
    try {
      final raw = await widget.api.get(
        '/api/v1/auth/devices',
        query: {'page': requestedPage, 'pageSize': 20},
      );
      final data = Map<String, dynamic>.from(raw as Map);
      final items = (data['items'] as List)
          .map((row) => Map<String, dynamic>.from(row as Map))
          .toList();
      if (!mounted) return;
      setState(() {
        devices = items;
        page = requestedPage;
        total = data['total'] as int;
      });
    } catch (failure) {
      if (mounted) setState(() => deviceError = '加载设备失败。请重试。');
    } finally {
      if (mounted) setState(() => loadingDevices = false);
    }
  }

  Future<void> revoke(Map device) async {
    final accepted = await showKbDialog<bool>(
      context: context,
      builder: (dialogContext) => ensureKbShadTheme(
        dialogContext,
        child: ShadDialog.alert(
          title: const Text('撤销设备授权？'),
          description: Text('撤销后，${device['clientName']} 需要重新登录。'),
          actions: <Widget>[
            ShadButton.outline(
              size: ShadButtonSize.sm,
              onPressed: () => Navigator.pop(dialogContext, false),
              child: const Text('取消'),
            ),
            ShadButton.destructive(
              size: ShadButtonSize.sm,
              onPressed: () => Navigator.pop(dialogContext, true),
              child: const Text('撤销授权'),
            ),
          ],
        ),
      ),
    );
    if (accepted != true || !mounted || changingDevices || loadingDevices) {
      return;
    }
    setState(() {
      changingDevices = true;
      deviceError = null;
    });
    try {
      await widget.api.post(
        '/api/v1/auth/devices/${Uri.encodeComponent(device['id'] as String)}/revoke',
      );
      if (mounted) await _loadDevices();
    } catch (e) {
      if (mounted) setState(() => deviceError = '撤销失败。请重新读取设备后重试。');
    } finally {
      if (mounted) setState(() => changingDevices = false);
    }
  }

  Widget _preferenceRow({
    required String label,
    required String description,
    required String field,
    required Map<String, String> choices,
    required Map<String, dynamic> preferences,
  }) => SettingsRow(
    title: label,
    description: description,
    trailing: KbSegmentedControl<String>(
      value: preferences[field] as String,
      fontSize: 12.5,
      itemPadding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4.5),
      options: [
        for (final entry in choices.entries)
          KbSegmentedOption(value: entry.key, label: entry.value),
      ],
      onChanged: (value) => _preferences.update(field, value),
    ),
  );

  List<Widget> _generalSettings() => <Widget>[
    const SettingsSectionHeader(
      title: '通用',
      description: '外观偏好会自动保存，并在其他设备上恢复。',
    ),
    ListenableBuilder(
      listenable: _preferences,
      builder: (context, _) {
        final kb = context.kb;
        final preferences = _preferences.values;
        final (statusLabel, statusTone) = switch (_preferences.status) {
          AccountPreferencesStatus.reading => (
            '正在读取账号偏好…',
            KbStatusTone.neutral,
          ),
          AccountPreferencesStatus.saving => ('保存中…', KbStatusTone.primary),
          AccountPreferencesStatus.saved => ('已保存', KbStatusTone.success),
          AccountPreferencesStatus.failed => (
            _preferences.hasPendingEdits ? '保存失败' : '读取失败',
            KbStatusTone.danger,
          ),
        };
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            if (preferences == null &&
                _preferences.status == AccountPreferencesStatus.reading)
              const KbSkeleton(
                enabled: true,
                child: SettingsGroup(
                  title: '外观与阅读',
                  children: <Widget>[
                    SettingsRow(
                      title: '外观',
                      description: '切换浅色、深色或跟随系统',
                      trailing: SizedBox(width: 148, height: 28),
                    ),
                    SettingsRow(
                      title: '文章字体',
                      description: '正文阅读与编辑默认字体',
                      trailing: SizedBox(width: 112, height: 28),
                    ),
                    SettingsRow(
                      title: '文章宽度',
                      description: '文档阅读区行宽',
                      trailing: SizedBox(width: 96, height: 28),
                    ),
                  ],
                ),
              )
            else if (preferences != null)
              SettingsGroup(
                title: '外观与阅读',
                children: <Widget>[
                  SettingsRow(
                    title: '外观',
                    description: '纯净浅色、黑曜深色或跟随系统',
                    expandedChild: _ThemeThumbnailPicker(
                      value: preferences['theme'] as String,
                      onChanged: (value) => _preferences.update('theme', value),
                    ),
                  ),
                  SettingsRow(
                    title: '文章字体',
                    description: '控制正文编辑与阅读的字体风格',
                    trailing: KbSegmentedControl<String>(
                      value: preferences['documentFont'] as String,
                      fontSize: 12.5,
                      itemPadding: const EdgeInsets.symmetric(
                        horizontal: 10,
                        vertical: 4.5,
                      ),
                      options: const [
                        KbSegmentedOption(value: 'sans', label: '无衬线'),
                        KbSegmentedOption(value: 'serif', label: '衬线'),
                      ],
                      onChanged: (value) =>
                          _preferences.update('documentFont', value),
                    ),
                    expandedChild: _ReadingFontSpecimen(
                      serif: preferences['documentFont'] == 'serif',
                    ),
                  ),
                  _preferenceRow(
                    label: '文章宽度',
                    description: '标准 680px 行宽或更宽的编辑区域',
                    field: 'documentWidth',
                    choices: const <String, String>{
                      'standard': '标准',
                      'wide': '宽',
                    },
                    preferences: preferences,
                  ),
                ],
              ),
            if (_preferences.status == AccountPreferencesStatus.saving ||
                _preferences.status == AccountPreferencesStatus.failed ||
                _preferences.error != null)
              Semantics(
                liveRegion: true,
                child: Padding(
                  padding: const EdgeInsets.only(top: 2),
                  child: Wrap(
                    spacing: 8,
                    runSpacing: 6,
                    crossAxisAlignment: WrapCrossAlignment.center,
                    children: <Widget>[
                      if (_preferences.status ==
                          AccountPreferencesStatus.saving)
                        KbLoadingStatus(
                          statusLabel,
                          style: kb.uiTextStyle(
                            fontSize: 12,
                            color: kb.fgMuted,
                          ),
                        )
                      else
                        KbStatusPill(
                          label: statusLabel,
                          tone: statusTone,
                          showDot: false,
                        ),
                      if (_preferences.error case final message?) ...<Widget>[
                        Text(
                          message,
                          style: kb.uiTextStyle(fontSize: 12, color: kb.danger),
                        ),
                        ShadButton.outline(
                          size: ShadButtonSize.sm,
                          onPressed: _preferences.retry,
                          child: const Text('重试'),
                        ),
                      ],
                    ],
                  ),
                ),
              )
            else
              Semantics(
                liveRegion: true,
                label: '账号偏好已保存',
                child: const SizedBox.shrink(),
              ),
            if (Platform.isAndroid ||
                widget.androidUpdaterBridge != null) ...<Widget>[
              const SizedBox(height: 16),
              KeyedSubtree(
                key: _androidUpdate,
                child: AndroidUpdateCard(
                  key: ValueKey(widget.androidUpdateVersion),
                  bridge: widget.androidUpdaterBridge,
                ),
              ),
            ] else if (Platform.isMacOS) ...<Widget>[
              const SizedBox(height: 16),
              SettingsGroup(
                title: '应用更新',
                children: <Widget>[
                  SettingsRow(
                    title: 'macOS 更新',
                    description: '正式版会自动检查更新，发现新版本后由你确认安装。',
                    trailing: ShadButton.outline(
                      size: ShadButtonSize.sm,
                      onPressed: () =>
                          const MethodChannel('dontskb/lifecycle')
                              .invokeMethod<void>('checkForUpdates'),
                      child: const Text('检查更新'),
                    ),
                  ),
                ],
              ),
            ],
          ],
        );
      },
    ),
  ];

  String _formatDeviceMeta(Map<String, dynamic> item) {
    final created = formatChineseDateTime(item['createdAt']);
    final expires = formatChineseDateTime(item['expiresAt']);
    final revoked = formatChineseDateTime(item['revokedAt']);
    final parts = <String>[
      if (created.isNotEmpty) '创建 $created',
      if (expires.isNotEmpty) '到期 $expires',
      if (revoked.isNotEmpty) '已撤销 $revoked',
    ];
    return parts.join(' · ');
  }

  List<Widget> _deviceSettings() {
    final kb = context.kb;
    return <Widget>[
      const SettingsSectionHeader(
        title: '设备与会话',
        description: '查看并管理当前账号的桌面客户端、CLI 与浏览器扩展会话。',
      ),
      if (deviceError case final message?)
        SettingsNoticeBanner(
          message: message,
          tone: KbStatusTone.danger,
          action: ShadButton.outline(
            size: ShadButtonSize.sm,
            onPressed: () => _loadDevices(_requestedDevicesPage),
            child: const Text('重试'),
          ),
        ),
      if (loadingDevices && devices.isEmpty)
        KbSkeleton(
          enabled: true,
          child: SettingsGroup(
            title: '已授权设备',
            children: <Widget>[
              for (var i = 0; i < 3; i++)
                const SettingsRow(
                  title: 'DontsKb macOS 客户端',
                  description: '创建 2026年11月24日 09:00 · 到期 2026年12月24日 09:00',
                  trailing: SizedBox(width: 54, height: 26),
                ),
            ],
          ),
        )
      else if (devices.isEmpty && deviceError == null)
        Padding(
          padding: const EdgeInsets.only(bottom: 14),
          child: KbGlassPanel(
            radius: kb.radiusPanel,
            enableBlur: false,
            child: const KbEmptyState(
              icon: LucideIcons.monitorSmartphone,
              title: '暂无设备',
              description: '当前账号下没有已记录的设备会话。',
            ),
          ),
        )
      else if (devices.isNotEmpty)
        SettingsGroup(
          title: '已授权设备',
          children: <Widget>[
            for (final item in devices)
              SettingsRow(
                leading: Icon(
                  LucideIcons.laptop,
                  size: 16,
                  color: item['revokedAt'] != null ? kb.fgFaint : kb.fgMuted,
                ),
                title: '${item['clientName']}',
                description: _formatDeviceMeta(item),
                trailing: item['revokedAt'] != null
                    ? const KbStatusPill(
                        label: '已撤销',
                        tone: KbStatusTone.neutral,
                      )
                    : ShadButton.outline(
                        size: ShadButtonSize.sm,
                        enabled: !changingDevices && !loadingDevices,
                        foregroundColor: kb.danger,
                        hoverForegroundColor: kb.danger,
                        onPressed: changingDevices || loadingDevices
                            ? null
                            : () => revoke(item),
                        child: const Text('撤销'),
                      ),
              ),
          ],
        ),
      Row(
        children: <Widget>[
          if (loadingDevices)
            KbLoadingStatus(
              '正在加载第 $_requestedDevicesPage 页设备…',
              style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted),
            )
          else
            Text(
              '第 $page 页 · 共 $total 台',
              style: kb
                  .uiTextStyle(fontSize: 12, color: kb.fgMuted)
                  .copyWith(fontFeatures: const [FontFeature.tabularFigures()]),
            ),
          const Spacer(),
          ShadButton.outline(
            size: ShadButtonSize.sm,
            enabled: page > 1 && !loadingDevices,
            onPressed: page > 1 && !loadingDevices
                ? () => _loadDevices(page - 1)
                : null,
            child: const Text('上一页'),
          ),
          const SizedBox(width: 8),
          ShadButton.outline(
            size: ShadButtonSize.sm,
            enabled: page * 20 < total && !loadingDevices,
            onPressed: page * 20 < total && !loadingDevices
                ? () => _loadDevices(page + 1)
                : null,
            child: const Text('下一页'),
          ),
        ],
      ),
    ];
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
    SettingsCategory.general => _generalSettings(),
    SettingsCategory.agent => <Widget>[
      const SettingsSectionHeader(
        title: 'Agent',
        description: '管理长期记忆、技能、默认审批策略与执行限制。',
      ),
      AgentSettings(
        api: widget.api,
        conversationId: widget.conversationId,
        inline: true,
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
    SettingsCategory.devices => _deviceSettings(),
    SettingsCategory.trash => <Widget>[
      TrashSettings(api: widget.api, onRestored: widget.onTrashRestored),
    ],
    SettingsCategory.shortcuts => const <Widget>[ShortcutsSettings()],
  };

  List<SettingsCategory> _matchingCategories(String query) {
    final words = query.split(RegExp(r'\s+'));
    return SettingsCategory.values.where((category) {
      return words.every(_searchText[category]!.contains);
    }).toList();
  }

  Widget _categoryItem(SettingsCategory entry) => _SettingsNavItem(
    key: ValueKey('settings-nav-${entry.name}'),
    icon: entry.icon,
    label: entry.label,
    selected: entry == _category,
    onTap: () => showCategory(entry),
  );

  List<Widget> _navigationItems(BuildContext context) {
    final kb = context.kb;
    final query = nfkc(_filter.text).trim().toLowerCase();
    if (query.isEmpty) {
      return <Widget>[
        for (final group in _groups.entries) ...<Widget>[
          Padding(
            padding: const EdgeInsets.fromLTRB(10, 12, 8, 4),
            child: Text(
              group.key,
              style: kb.uiTextStyle(
                fontSize: 11,
                fontWeight: FontWeight.w600,
                color: kb.fgFaint,
              ),
            ),
          ),
          ...group.value.map(_categoryItem),
        ],
      ];
    }
    final matches = _matchingCategories(query);
    if (matches.isNotEmpty) return matches.map(_categoryItem).toList();
    return <Widget>[
      Padding(
        padding: const EdgeInsets.fromLTRB(8, 16, 8, 8),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: <Widget>[
            Text(
              '未找到匹配的设置分类',
              style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted),
            ),
            const SizedBox(height: 8),
            ShadButton.outline(
              size: ShadButtonSize.sm,
              onPressed: () => setState(_filter.clear),
              child: const Text('显示全部分类'),
            ),
          ],
        ),
      ),
    ];
  }

  Widget _buildHeader(BuildContext context) {
    final kb = context.kb;
    final compact = isCompactViewport(context);
    final sidebarCollapsed = WorkspaceSidebarChromeScope.isCollapsedOf(context);
    return WindowDragArea(
      child: Container(
        height: compact ? 58 : kMacTitlebarHeight,
        padding: EdgeInsets.fromLTRB(
          compact || sidebarCollapsed ? 16 : 24,
          0,
          compact ? 16 : 20,
          0,
        ),
        child: Row(
          children: <Widget>[
            const WorkspaceMobileDrawerButton(),
            if (sidebarCollapsed) ...<Widget>[
              const MacTrafficLightSpacer(),
              const SizedBox(width: 40),
            ],
            Text(
              '设置',
              style: kb.uiTextStyle(
                fontSize: compact ? 34 : 18,
                fontWeight: FontWeight.w700,
                letterSpacing: compact ? -0.7 : -0.25,
                height: 1.05,
                color: kb.fg,
              ),
            ),
            const Spacer(),
            if (widget.onClose case final close?)
              Tooltip(
                message: '返回工作区',
                child: ShadButton.outline(
                  size: ShadButtonSize.sm,
                  onPressed: close,
                  leading: Icon(
                    LucideIcons.arrowLeft,
                    size: 13,
                    color: kb.fgMuted,
                  ),
                  child: const Text('返回'),
                ),
              ),
          ],
        ),
      ),
    );
  }

  Widget _buildNarrowPicker(BuildContext context) {
    final kb = context.kb;
    final hideShortcuts = isCompactViewport(context) || Platform.isAndroid;
    final visibleCategories = <SettingsCategory>[
      for (final entry in SettingsCategory.values)
        if (!hideShortcuts ||
            entry != SettingsCategory.shortcuts ||
            _category == SettingsCategory.shortcuts)
          entry,
    ];
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 4, 16, 8),
      child: ShadSelect<SettingsCategory>(
        key: const ValueKey('settings-category-select'),
        controller: _categorySelectController,
        initialValue: _category,
        minWidth: double.infinity,
        onChanged: (value) {
          if (value != null) showCategory(value);
        },
        selectedOptionBuilder: (context, value) => Row(
          mainAxisSize: MainAxisSize.min,
          children: <Widget>[
            Icon(value.icon, size: 15, color: kb.amber),
            const SizedBox(width: 8),
            Text(
              value.label,
              style: kb.uiTextStyle(
                fontSize: 13,
                fontWeight: FontWeight.w500,
                color: kb.fg,
              ),
            ),
          ],
        ),
        options: <Widget>[
          for (final entry in visibleCategories)
            ShadOption<SettingsCategory>(
              value: entry,
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: <Widget>[
                  Icon(entry.icon, size: 14, color: kb.fgMuted),
                  const SizedBox(width: 8),
                  Text(entry.label),
                ],
              ),
            ),
        ],
      ),
    );
  }

  Widget _buildLeftNav(BuildContext context) {
    final kb = context.kb;
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 4, 0, 16),
      child: SizedBox(
        width: _navWidth,
        child: KbGlassPanel(
          radius: kb.radiusPanel,
          child: ListView(
            padding: const EdgeInsets.fromLTRB(10, 12, 10, 14),
            children: <Widget>[
              Focus(
                onKeyEvent: (_, event) {
                  final composing = _filter.value.composing;
                  if (composing.isValid &&
                      !composing.isCollapsed &&
                      (event.logicalKey == LogicalKeyboardKey.escape ||
                          event.logicalKey == LogicalKeyboardKey.enter ||
                          event.logicalKey == LogicalKeyboardKey.numpadEnter)) {
                    return KeyEventResult.handled;
                  }
                  return KeyEventResult.ignored;
                },
                child: ShadInput(
                  key: const ValueKey('settings-filter-input'),
                  controller: _filter,
                  onChanged: (_) => setState(() {}),
                  autocorrect: false,
                  placeholder: const Text('筛选设置'),
                  padding: const EdgeInsets.symmetric(
                    horizontal: 8,
                    vertical: 6,
                  ),
                  leading: Icon(
                    LucideIcons.search,
                    size: 14,
                    color: kb.fgFaint,
                  ),
                  trailing: _filter.text.isEmpty
                      ? null
                      : Tooltip(
                          message: '清空设置筛选',
                          child: ShadButton.ghost(
                            height: 22,
                            width: 22,
                            padding: EdgeInsets.zero,
                            onPressed: () => setState(_filter.clear),
                            child: Icon(
                              LucideIcons.x,
                              size: 13,
                              color: kb.fgMuted,
                            ),
                          ),
                        ),
                ),
              ),
              const SizedBox(height: 6),
              ..._navigationItems(context),
            ],
          ),
        ),
      ),
    );
  }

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
            _buildHeader(context),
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
                      children: <Widget>[_buildNarrowPicker(context), panels],
                    );
                  }
                  return Row(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: <Widget>[_buildLeftNav(context), panels],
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

class _SettingsNavItem extends StatefulWidget {
  const _SettingsNavItem({
    super.key,
    required this.icon,
    required this.label,
    required this.selected,
    required this.onTap,
  });

  final IconData icon;
  final String label;
  final bool selected;
  final VoidCallback onTap;

  @override
  State<_SettingsNavItem> createState() => _SettingsNavItemState();
}

class _SettingsNavItemState extends State<_SettingsNavItem> {
  bool _hovered = false;
  bool _pressed = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final reduced = KbMotion.isReduced(context);
    final bg = widget.selected
        ? kb.well
        : _hovered || _pressed
        ? kb.hover
        : Colors.transparent;
    final fg = widget.selected ? kb.fg : kb.fgMuted;
    final iconColor = widget.selected ? kb.amber : kb.fgMuted;

    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 1.5),
      child: Semantics(
        selected: widget.selected,
        button: true,
        child: MouseRegion(
          cursor: SystemMouseCursors.click,
          onEnter: (_) => setState(() => _hovered = true),
          onExit: (_) => setState(() {
            _hovered = false;
            _pressed = false;
          }),
          child: GestureDetector(
            behavior: HitTestBehavior.opaque,
            onTapDown: (_) => setState(() => _pressed = true),
            onTapUp: (_) => setState(() => _pressed = false),
            onTapCancel: () => setState(() => _pressed = false),
            onTap: widget.onTap,
            child: AnimatedScale(
              scale: _pressed && !reduced ? 0.985 : 1.0,
              duration: KbMotion.pressOf(context),
              curve: KbMotion.curve,
              child: AnimatedContainer(
                duration: KbMotion.overlayOf(context),
                curve: KbMotion.curve,
                padding: const EdgeInsets.symmetric(
                  horizontal: 12,
                  vertical: 7.5,
                ),
                decoration: BoxDecoration(
                  color: bg,
                  borderRadius: kb.borderRadiusFull,
                ),
                child: Row(
                  children: <Widget>[
                    TweenAnimationBuilder<Color?>(
                      tween: ColorTween(end: iconColor),
                      duration: KbMotion.overlayOf(context),
                      curve: KbMotion.curve,
                      builder: (context, color, _) => Icon(
                        widget.icon,
                        size: 15,
                        color: color ?? iconColor,
                      ),
                    ),
                    const SizedBox(width: 9),
                    Expanded(
                      child: TweenAnimationBuilder<Color?>(
                        tween: ColorTween(end: fg),
                        duration: KbMotion.overlayOf(context),
                        curve: KbMotion.curve,
                        builder: (context, color, _) => Text(
                          widget.label,
                          overflow: TextOverflow.ellipsis,
                          style: kb.uiTextStyle(
                            fontSize: 13,
                            fontWeight: widget.selected
                                ? FontWeight.w600
                                : FontWeight.w400,
                            height: 1.25,
                            color: color ?? fg,
                          ),
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _ThemeThumbnailPicker extends StatelessWidget {
  const _ThemeThumbnailPicker({required this.value, required this.onChanged});

  final String value;
  final ValueChanged<String> onChanged;

  @override
  Widget build(BuildContext context) {
    return Row(
      children: <Widget>[
        for (final (id, label) in const [
          ('system', '跟随系统'),
          ('light', '浅色'),
          ('dark', '深色'),
        ]) ...<Widget>[
          if (id != 'system') const SizedBox(width: 10),
          Expanded(
            child: _ThemeThumbnailCard(
              mode: id,
              label: label,
              selected: value == id,
              onTap: () => onChanged(id),
            ),
          ),
        ],
      ],
    );
  }
}

class _ThemeThumbnailCard extends StatefulWidget {
  const _ThemeThumbnailCard({
    required this.mode,
    required this.label,
    required this.selected,
    required this.onTap,
  });

  final String mode;
  final String label;
  final bool selected;
  final VoidCallback onTap;

  @override
  State<_ThemeThumbnailCard> createState() => _ThemeThumbnailCardState();
}

class _ThemeThumbnailCardState extends State<_ThemeThumbnailCard> {
  bool _hovered = false;

  Widget _miniScene(KbTokens palette) {
    return Container(
      decoration: BoxDecoration(
        gradient: LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: <Color>[
            palette.mist,
            palette.canvas,
            palette.glow.withValues(alpha: 0.45),
          ],
        ),
      ),
      padding: const EdgeInsets.all(3),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          Row(
            children: <Widget>[
              Container(
                width: 12,
                height: 2.5,
                decoration: BoxDecoration(
                  color: palette.ink.withValues(alpha: 0.25),
                  borderRadius: BorderRadius.circular(999),
                ),
              ),
              const Spacer(),
              Container(
                width: 7,
                height: 2.5,
                decoration: BoxDecoration(
                  color: palette.glow,
                  borderRadius: BorderRadius.circular(999),
                ),
              ),
            ],
          ),
          const SizedBox(height: 2),
          Expanded(
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 2),
              decoration: BoxDecoration(
                color: palette.readingSurfaceSolid,
                borderRadius: BorderRadius.circular(4),
                border: Border.all(color: palette.rimFlat, width: 0.5),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisAlignment: MainAxisAlignment.center,
                children: <Widget>[
                  Container(
                    width: 22,
                    height: 2.5,
                    decoration: BoxDecoration(
                      color: palette.ink.withValues(alpha: 0.65),
                      borderRadius: BorderRadius.circular(999),
                    ),
                  ),
                  const SizedBox(height: 2),
                  Container(
                    width: 32,
                    height: 2,
                    decoration: BoxDecoration(
                      color: palette.ink3.withValues(alpha: 0.5),
                      borderRadius: BorderRadius.circular(999),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final preview = switch (widget.mode) {
      'light' => _miniScene(KbTokens.light),
      'dark' => _miniScene(KbTokens.dark),
      _ => Row(
        children: <Widget>[
          Expanded(child: _miniScene(KbTokens.light)),
          Expanded(child: _miniScene(KbTokens.dark)),
        ],
      ),
    };

    return Semantics(
      button: true,
      selected: widget.selected,
      child: MouseRegion(
        cursor: SystemMouseCursors.click,
        onEnter: (_) => setState(() => _hovered = true),
        onExit: (_) => setState(() => _hovered = false),
        child: GestureDetector(
          behavior: HitTestBehavior.opaque,
          onTap: widget.onTap,
          child: AnimatedContainer(
            duration: KbMotion.fastOf(context),
            curve: KbMotion.curve,
            padding: const EdgeInsets.all(4),
            decoration: BoxDecoration(
              color: widget.selected
                  ? kb.well
                  : _hovered
                  ? kb.hover
                  : Colors.transparent,
              borderRadius: kb.borderRadiusRibbon,
              border: Border.all(
                color: widget.selected ? kb.amber : kb.hairline,
                width: widget.selected ? 1.5 : 0.5,
              ),
            ),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: <Widget>[
                ClipRRect(
                  borderRadius: BorderRadius.circular(5),
                  child: SizedBox(height: 30, child: preview),
                ),
                const SizedBox(height: 3),
                Text(
                  widget.label,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: kb.uiTextStyle(
                    fontSize: 11.5,
                    fontWeight: widget.selected
                        ? FontWeight.w600
                        : FontWeight.w500,
                    color: widget.selected ? kb.fg : kb.fgMuted,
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

class _ReadingFontSpecimen extends StatelessWidget {
  const _ReadingFontSpecimen({required this.serif});

  final bool serif;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final style = serif
        ? kb.serifTextStyle(fontSize: 12.5, height: 1.45, color: kb.fg)
        : kb.uiTextStyle(fontSize: 12.5, height: 1.45, color: kb.fg);
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
      decoration: BoxDecoration(
        color: kb.well.withValues(alpha: 0.45),
        borderRadius: kb.borderRadiusRibbon,
        border: Border.all(color: kb.hairline, width: 0.5),
      ),
      child: Text(
        '长文阅读示例：字距与行高保持呼吸感，专注记录当下思考。',
        maxLines: 1,
        overflow: TextOverflow.ellipsis,
        style: style,
      ),
    );
  }
}
