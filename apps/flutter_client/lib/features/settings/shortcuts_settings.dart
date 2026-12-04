// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';
import 'settings_ui_helpers.dart';

Future<void> showKeyboardShortcuts(BuildContext context) {
  final kb = context.kb;
  return showDialog<void>(
    context: context,
    barrierColor: kb.scrim,
    builder: (dialogContext) => ensureKbShadTheme(
      dialogContext,
      child: ShadDialog(
        constraints: const BoxConstraints(maxWidth: 540, maxHeight: 620),
        title: const Text('快捷键'),
        description: const Text('快捷键按所在页面或编辑器生效。'),
        actions: <Widget>[
          ShadButton.outline(
            size: ShadButtonSize.sm,
            onPressed: () => Navigator.pop(dialogContext),
            child: const Text('关闭'),
          ),
        ],
        child: Padding(
          padding: const EdgeInsets.only(top: 8),
          child: ConstrainedBox(
            constraints: BoxConstraints(
              maxHeight: (MediaQuery.sizeOf(dialogContext).height * 0.72).clamp(
                240.0,
                420.0,
              ),
            ),
            child: const SingleChildScrollView(
              child: ShortcutsSettings(showHeader: false),
            ),
          ),
        ),
      ),
    ),
  );
}

class ShortcutsSettings extends StatelessWidget {
  const ShortcutsSettings({super.key, this.showHeader = true});

  final bool showHeader;

  static const _groups = <String, List<(List<List<String>>, String)>>{
    '写作': <(List<List<String>>, String)>[
      (
        <List<String>>[
          <String>['⌘', 'S'],
        ],
        '保存当前文章',
      ),
      (
        <List<String>>[
          <String>['⌘', 'F'],
        ],
        '查找与替换',
      ),
      (
        <List<String>>[
          <String>['⌘', '⇧', 'F'],
        ],
        '切换专注模式',
      ),
      (
        <List<String>>[
          <String>['⌘', '⇧', '↑'],
          <String>['↓'],
        ],
        '向上或向下移动选中块',
      ),
      (
        <List<String>>[
          <String>['⇧', '↑'],
          <String>['↓'],
        ],
        '扩展块选区',
      ),
      (
        <List<String>>[
          <String>['Tab'],
          <String>['⇧', 'Tab'],
        ],
        '增加或减少块缩进',
      ),
      (
        <List<String>>[
          <String>['⌘', 'A'],
        ],
        '逐级全选正文',
      ),
    ],
    '导航与收集': <(List<List<String>>, String)>[
      (
        <List<String>>[
          <String>['⌘', 'K'],
        ],
        '搜索或执行命令',
      ),
      (
        <List<String>>[
          <String>['⌘', '\\'],
        ],
        '切换侧栏',
      ),
      (
        <List<String>>[
          <String>['⌘', '⌥', 'N'],
        ],
        '新建页面',
      ),
      (
        <List<String>>[
          <String>['⌘', '/'],
        ],
        '查看键盘快捷键',
      ),
      (
        <List<String>>[
          <String>['N'],
        ],
        '在收集箱聚焦快速收集',
      ),
      (
        <List<String>>[
          <String>['Enter'],
        ],
        '提交快速收集',
      ),
      (
        <List<String>>[
          <String>['⇧', 'Enter'],
        ],
        '快速收集中换行',
      ),
      (
        <List<String>>[
          <String>['K'],
          <String>['J'],
          <String>['←'],
          <String>['→'],
        ],
        '查看上一张或下一张收集卡片',
      ),
      (
        <List<String>>[
          <String>['Esc'],
        ],
        '关闭收集详情',
      ),
      (
        <List<String>>[
          <String>['⌘', 'J'],
        ],
        '切换收集卡片的 Agent 侧栏',
      ),
    ],
    '页面树': <(List<List<String>>, String)>[
      (
        <List<String>>[
          <String>['↑'],
          <String>['↓'],
        ],
        '选择上一页或下一页',
      ),
      (
        <List<String>>[
          <String>['←'],
          <String>['→'],
        ],
        '折叠、展开或选择父子页面',
      ),
      (
        <List<String>>[
          <String>['Home'],
          <String>['End'],
        ],
        '选择第一项或最后一项',
      ),
      (
        <List<String>>[
          <String>['Enter'],
        ],
        '打开当前页面',
      ),
      (
        <List<String>>[
          <String>['⇧', 'F10'],
        ],
        '打开页面操作',
      ),
      (
        <List<String>>[
          <String>['Space'],
          <String>['↑↓'],
        ],
        '开始移动并选择位置',
      ),
      (
        <List<String>>[
          <String>['Space'],
          <String>['Esc'],
        ],
        '确认或取消移动',
      ),
    ],
  };

  Widget _buildShortcutCaps(BuildContext context, List<List<String>> combos) {
    final kb = context.kb;
    return Wrap(
      spacing: 4,
      runSpacing: 4,
      crossAxisAlignment: WrapCrossAlignment.center,
      children: <Widget>[
        for (var i = 0; i < combos.length; i++) ...<Widget>[
          if (i > 0)
            Text('/', style: kb.uiTextStyle(fontSize: 11, color: kb.fgFaint)),
          KbKbd.combo(combos[i]),
        ],
      ],
    );
  }

  @override
  Widget build(BuildContext context) {
    return ensureKbShadTheme(
      context,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          if (showHeader)
            const SettingsSectionHeader(
              title: '快捷键',
              description: '快捷键按所在页面或编辑器生效。',
            ),
          for (final group in _groups.entries)
            SettingsGroup(
              title: group.key,
              children: <Widget>[
                for (final entry in group.value)
                  SettingsRow(
                    title: entry.$2,
                    trailing: _buildShortcutCaps(context, entry.$1),
                  ),
              ],
            ),
        ],
      ),
    );
  }
}
