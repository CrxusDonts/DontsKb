// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shadcn_ui/shadcn_ui.dart';
import 'package:unorm_dart/unorm_dart.dart' show nfkc;

import '../../app/responsive_layout.dart';
import '../../app/workspace_shell.dart';
import '../../platform/window_chrome.dart';
import '../../ui/core/ui_core.dart';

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

const Map<String, List<SettingsCategory>> settingsCategoryGroups =
    <String, List<SettingsCategory>>{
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

const Map<SettingsCategory, String> _categoryKeywords =
    <SettingsCategory, String>{
      SettingsCategory.general: '外观偏好 自动保存 其他设备 恢复 主题 浅色 暗色 跟随系统 正文字体 文章字体 无衬线 衬线 正文宽度 文章宽度 标准 宽 阅读 排版 更新 版本 apk',
      SettingsCategory.agent:
          '长期记忆 记忆 语义检索 向量 技能 skill github 执行限制 轮数 审批 bypass 免审批',
      SettingsCategory.models: 'model 模型 服务商 responses api key base url 默认模型 向量 语义检索 embedding 推理 视觉 服务端加密保存',
      SettingsCategory.connections:
          'agent 服务连接 写入收集箱 授权 tavily 搜索 e2b 沙箱 出站代理 proxy worker mcp 收集授权',
      SettingsCategory.data: '导入 导出 markdown html zip 备份 迁移 附件',
      SettingsCategory.devices: '设备 会话 cli 浏览器扩展 browser extension token 撤销',
      SettingsCategory.trash: '回收站 删除 恢复 永久清理 卡片',
      SettingsCategory.shortcuts: '快捷键 键盘 keymap ⌘ mod 查找 缩进',
    };

final Map<SettingsCategory, String> _categorySearchText = {
  for (final category in SettingsCategory.values)
    category: nfkc('${category.label} ${_categoryKeywords[category]!}')
        .toLowerCase(),
};

List<SettingsCategory> matchingSettingsCategories(String query) {
  final words = query.split(RegExp(r'\s+'));
  return SettingsCategory.values.where((category) {
    return words.every(_categorySearchText[category]!.contains);
  }).toList();
}

class SettingsHeader extends StatelessWidget {
  const SettingsHeader({super.key, this.onClose});

  final VoidCallback? onClose;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final singlePane = isMobileSinglePane(context);
    final mobileShell = WorkspaceMobileShellScope.maybeOf(context);
    final sidebarCollapsed = WorkspaceSidebarChromeScope.isCollapsedOf(context);

    if (singlePane) {
      final backAction = onClose ?? mobileShell?.onBackToPrimary;
      return SizedBox(
        height: kWorkspaceMobileTopBarHeight,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 12),
          child: Row(
            children: <Widget>[
              if (backAction != null) ...<Widget>[
                KbGlassCircleButton(
                  key: const ValueKey('settings-mobile-back-button'),
                  tooltip: '返回',
                  semanticLabel: '返回',
                  icon: LucideIcons.arrowLeft,
                  size: 40,
                  iconSize: 18,
                  onPressed: backAction,
                ),
                const SizedBox(width: 10),
              ],
              Expanded(
                child: Text(
                  '设置',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: kb.uiTextStyle(
                    fontSize: 17,
                    fontWeight: FontWeight.w600,
                    height: 1.2,
                    color: kb.fg,
                  ),
                ),
              ),
            ],
          ),
        ),
      );
    }

    return WindowDragArea(
      child: Container(
        height: kMacTitlebarHeight,
        padding: EdgeInsets.fromLTRB(
          sidebarCollapsed ? 16 : 24,
          0,
          20,
          0,
        ),
        child: Row(
          children: <Widget>[
            if (sidebarCollapsed) ...<Widget>[
              const MacTrafficLightSpacer(),
              const SizedBox(width: 40),
            ],
            Text(
              '设置',
              style: kb.uiTextStyle(
                fontSize: 18,
                fontWeight: FontWeight.w700,
                letterSpacing: -0.25,
                height: 1.05,
                color: kb.fg,
              ),
            ),
            const Spacer(),
            if (onClose case final close?)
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
}

class SettingsNarrowCategoryPicker extends StatelessWidget {
  const SettingsNarrowCategoryPicker({
    super.key,
    required this.selectedCategory,
    required this.controller,
    required this.onSelected,
  });

  final SettingsCategory selectedCategory;
  final ShadSelectController<SettingsCategory> controller;
  final ValueChanged<SettingsCategory> onSelected;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final hideShortcuts =
        isCompactViewport(context) || isTouchMobileDevice(context);
    final visibleCategories = <SettingsCategory>[
      for (final entry in SettingsCategory.values)
        if (!hideShortcuts ||
            entry != SettingsCategory.shortcuts ||
            selectedCategory == SettingsCategory.shortcuts)
          entry,
    ];
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 4, 16, 8),
      child: ShadSelect<SettingsCategory>(
        key: const ValueKey('settings-category-select'),
        controller: controller,
        initialValue: selectedCategory,
        minWidth: double.infinity,
        onChanged: (value) {
          if (value != null) onSelected(value);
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
}

class SettingsLeftNavigation extends StatelessWidget {
  const SettingsLeftNavigation({
    super.key,
    required this.width,
    required this.selectedCategory,
    required this.filterController,
    required this.onSelectCategory,
    required this.onFilterChanged,
    required this.onClearFilter,
  });

  final double width;
  final SettingsCategory selectedCategory;
  final TextEditingController filterController;
  final ValueChanged<SettingsCategory> onSelectCategory;
  final VoidCallback onFilterChanged;
  final VoidCallback onClearFilter;

  Widget _categoryItem(SettingsCategory entry) => _SettingsNavItem(
    key: ValueKey('settings-nav-${entry.name}'),
    icon: entry.icon,
    label: entry.label,
    selected: entry == selectedCategory,
    onTap: () => onSelectCategory(entry),
  );

  List<Widget> _navigationItems(BuildContext context) {
    final kb = context.kb;
    final query = nfkc(filterController.text).trim().toLowerCase();
    if (query.isEmpty) {
      return <Widget>[
        for (final group in settingsCategoryGroups.entries) ...<Widget>[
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
    final matches = matchingSettingsCategories(query);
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
              onPressed: onClearFilter,
              child: const Text('显示全部分类'),
            ),
          ],
        ),
      ),
    ];
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 4, 0, 16),
      child: SizedBox(
        width: width,
        child: KbGlassPanel(
          radius: kb.radiusPanel,
          child: ListView(
            padding: const EdgeInsets.fromLTRB(10, 12, 10, 14),
            children: <Widget>[
              Focus(
                onKeyEvent: (_, event) {
                  final composing = filterController.value.composing;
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
                  controller: filterController,
                  onChanged: (_) => onFilterChanged(),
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
                  trailing: filterController.text.isEmpty
                      ? null
                      : Tooltip(
                          message: '清空设置筛选',
                          child: ShadButton.ghost(
                            height: 22,
                            width: 22,
                            padding: EdgeInsets.zero,
                            onPressed: onClearFilter,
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
