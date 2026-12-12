// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../ui/core/ui_core.dart';
import 'workspace_shell.dart';

class DocumentSearchHeaderBar extends StatelessWidget {
  const DocumentSearchHeaderBar({
    super.key,
    required this.compact,
    required this.dense,
    required this.loading,
    required this.scope,
    required this.filtersSelected,
    required this.controller,
    required this.focusNode,
    required this.onKeyEvent,
    required this.onSubmitted,
    required this.onScopeChanged,
    required this.onToggleFilters,
    required this.onClose,
  });

  final bool compact;
  final bool dense;
  final bool loading;
  final String scope;
  final bool filtersSelected;
  final TextEditingController controller;
  final FocusNode focusNode;
  final FocusOnKeyEventCallback onKeyEvent;
  final ValueChanged<String> onSubmitted;
  final ValueChanged<String> onScopeChanged;
  final VoidCallback onToggleFilters;
  final VoidCallback onClose;

  Widget _scopeSegmented() {
    return KbSegmentedControl<String>(
      value: scope,
      compact: true,
      options: const [
        KbSegmentedOption(
          key: ValueKey('search-scope-all'),
          value: 'all',
          label: '全部',
        ),
        KbSegmentedOption(
          key: ValueKey('search-scope-documents'),
          value: 'documents',
          label: '页面',
        ),
        KbSegmentedOption(
          key: ValueKey('search-scope-captures'),
          value: 'captures',
          label: '收集',
        ),
      ],
      onChanged: onScopeChanged,
    );
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final inputField = Expanded(
      child: Focus(
        onKeyEvent: onKeyEvent,
        child: TextField(
          key: const ValueKey('command-palette-input'),
          autofocus: true,
          focusNode: focusNode,
          textInputAction: TextInputAction.search,
          // An empty or still-loading search has no destination to focus.
          onEditingComplete: () {},
          controller: controller,
          maxLength: 200,
          cursorColor: kb.amber,
          style: kb.uiTextStyle(fontSize: 15, height: 1.4, color: kb.ink),
          decoration: InputDecoration(
            isDense: true,
            filled: false,
            border: InputBorder.none,
            enabledBorder: InputBorder.none,
            focusedBorder: InputBorder.none,
            contentPadding: const EdgeInsets.symmetric(vertical: 4),
            hintText: '搜索或执行命令',
            hintStyle: kb.uiTextStyle(fontSize: 15, color: kb.ink3),
            counterText: '',
          ),
          onSubmitted: onSubmitted,
        ),
      ),
    );
    final filterButton = WorkspaceIconButton(
      key: const ValueKey('command-palette-filter-button'),
      tooltip: '筛选',
      icon: LucideIcons.slidersHorizontal,
      selected: filtersSelected,
      size: 30,
      iconSize: 14,
      onPressed: onToggleFilters,
    );
    final searchPill = Container(
      height: 42,
      padding: const EdgeInsets.symmetric(horizontal: 14),
      decoration: BoxDecoration(
        color: kb.well,
        borderRadius: kb.borderRadiusFull,
      ),
      child: Row(
        children: <Widget>[
          loading
              ? KbSpinner(color: kb.ink2, label: '正在搜索')
              : Icon(LucideIcons.search, size: 16, color: kb.ink2),
          const SizedBox(width: 10),
          inputField,
          ValueListenableBuilder<TextEditingValue>(
            valueListenable: controller,
            builder: (context, value, _) {
              if (value.text.isEmpty ||
                  (value.isComposingRangeValid &&
                      !value.composing.isCollapsed)) {
                return const SizedBox.shrink();
              }
              return WorkspaceIconButton(
                tooltip: '清空搜索词',
                icon: LucideIcons.circleX,
                size: 30,
                iconSize: 16,
                onPressed: () {
                  controller.clear();
                  focusNode.requestFocus();
                },
              );
            },
          ),
        ],
      ),
    );

    final stacked =
        compact && !(dense && MediaQuery.sizeOf(context).width >= 560);
    return Container(
      padding: EdgeInsets.fromLTRB(
        compact ? 14 : 16,
        dense ? 5 : 14,
        compact ? 12 : 14,
        dense ? 5 : 12,
      ),
      decoration: BoxDecoration(
        border: Border(bottom: BorderSide(color: kb.hairline, width: 0.5)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          Row(
            children: <Widget>[
              Expanded(child: searchPill),
              if (!stacked) ...[const SizedBox(width: 10), _scopeSegmented()],
              const SizedBox(width: 6),
              filterButton,
              if (compact) ...[
                const SizedBox(width: 2),
                WorkspaceIconButton(
                  tooltip: '关闭',
                  icon: LucideIcons.x,
                  size: 30,
                  iconSize: 15,
                  onPressed: onClose,
                ),
              ],
            ],
          ),
          if (stacked) ...[SizedBox(height: dense ? 4 : 10), _scopeSegmented()],
        ],
      ),
    );
  }
}

class DocumentSearchFilterBar extends StatelessWidget {
  const DocumentSearchFilterBar({
    super.key,
    required this.compact,
    required this.dense,
    required this.scope,
    required this.tag,
    required this.tags,
    required this.rootDocumentId,
    required this.rootTitles,
    required this.updatedWithinDays,
    required this.filterOptionsUnavailable,
    required this.onTagChanged,
    required this.onRootDocumentChanged,
    required this.onUpdatedWithinDaysChanged,
    required this.onRetryLoadFilterOptions,
  });

  final bool compact;
  final bool dense;
  final String scope;
  final String tag;
  final List<String> tags;
  final String rootDocumentId;
  final Map<String, String> rootTitles;
  final int updatedWithinDays;
  final bool filterOptionsUnavailable;
  final ValueChanged<String> onTagChanged;
  final ValueChanged<String> onRootDocumentChanged;
  final ValueChanged<int> onUpdatedWithinDaysChanged;
  final VoidCallback onRetryLoadFilterOptions;

  Widget _filterDropdown<T>({
    required T value,
    required IconData icon,
    required List<KbSelectOption<T>> options,
    required ValueChanged<T?> onChanged,
  }) {
    return KbSelect<T>(
      value: value,
      leadingIcon: icon,
      variant: KbSelectVariant.well,
      options: options,
      onChanged: onChanged,
    );
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final tagDropdown = _filterDropdown<String>(
      value: tag,
      icon: LucideIcons.tag,
      options: <KbSelectOption<String>>[
        const KbSelectOption<String>(value: '', label: '全部标签'),
        for (final name in tags)
          KbSelectOption<String>(value: name, label: name),
      ],
      onChanged: (value) => onTagChanged(value ?? ''),
    );
    final rootDropdown = _filterDropdown<String>(
      value: rootDocumentId,
      icon: LucideIcons.folder,
      options: <KbSelectOption<String>>[
        const KbSelectOption<String>(value: '', label: '全部位置'),
        for (final entry in rootTitles.entries)
          KbSelectOption<String>(value: entry.key, label: entry.value),
      ],
      onChanged: (value) => onRootDocumentChanged(value ?? ''),
    );
    final dateDropdown = _filterDropdown<int>(
      value: updatedWithinDays,
      icon: LucideIcons.calendar,
      options: const <KbSelectOption<int>>[
        KbSelectOption<int>(value: 0, label: '任意时间'),
        KbSelectOption<int>(value: 7, label: '最近 7 天'),
        KbSelectOption<int>(value: 30, label: '最近 30 天'),
      ],
      onChanged: (value) => onUpdatedWithinDaysChanged(value ?? 0),
    );

    return Container(
      padding: EdgeInsets.symmetric(
        horizontal: compact ? 14 : 16,
        vertical: dense ? 4 : 10,
      ),
      decoration: BoxDecoration(
        border: Border(bottom: BorderSide(color: kb.hairline, width: 0.5)),
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          if (compact)
            SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: Row(
                children: <Widget>[
                  if (scope != 'captures') ...<Widget>[
                    SizedBox(width: 130, child: tagDropdown),
                    const SizedBox(width: 8),
                    SizedBox(width: 130, child: rootDropdown),
                    const SizedBox(width: 8),
                  ],
                  SizedBox(width: 130, child: dateDropdown),
                ],
              ),
            )
          else
            Row(
              children: <Widget>[
                if (scope != 'captures') ...<Widget>[
                  Expanded(child: tagDropdown),
                  const SizedBox(width: 8),
                  Expanded(child: rootDropdown),
                  const SizedBox(width: 8),
                ],
                Expanded(child: dateDropdown),
              ],
            ),
          if (scope != 'captures' && filterOptionsUnavailable)
            Padding(
              padding: const EdgeInsets.only(top: 6),
              child: Align(
                alignment: Alignment.centerLeft,
                child: ShadButton.ghost(
                  size: ShadButtonSize.sm,
                  onPressed: onRetryLoadFilterOptions,
                  child: const Text('重试加载标签与位置'),
                ),
              ),
            ),
        ],
      ),
    );
  }
}

class DocumentSearchKeyboardFooter extends StatelessWidget {
  const DocumentSearchKeyboardFooter({super.key});

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Container(
      height: 36,
      padding: const EdgeInsets.symmetric(horizontal: 16),
      decoration: BoxDecoration(
        color: kb.well.withValues(alpha: 0.45),
        border: Border(top: BorderSide(color: kb.hairline, width: 0.5)),
      ),
      child: Row(
        children: <Widget>[
          const KbKbd.combo(['↑', '↓'], fontSize: 10),
          const SizedBox(width: 6),
          Text('选择', style: kb.uiTextStyle(fontSize: 11.5, color: kb.ink2)),
          const SizedBox(width: 14),
          const KbKbd('↵', fontSize: 10),
          const SizedBox(width: 6),
          Text('打开', style: kb.uiTextStyle(fontSize: 11.5, color: kb.ink2)),
          const Spacer(),
          const KbKbd('Esc', fontSize: 10),
          const SizedBox(width: 6),
          Text('关闭', style: kb.uiTextStyle(fontSize: 11.5, color: kb.ink2)),
        ],
      ),
    );
  }
}
