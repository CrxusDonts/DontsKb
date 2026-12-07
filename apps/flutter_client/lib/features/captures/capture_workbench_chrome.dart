// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import 'package:dontskb_client/app/workspace_shell.dart';
import 'package:dontskb_client/platform/window_chrome.dart';
import 'package:dontskb_client/ui/core/ui_core.dart';

import 'capture_batch_bar.dart';
import 'capture_inbox_controller.dart';
import 'capture_models.dart';
import 'capture_widgets.dart';

/// Top bar for the captures inbox across mobile, wide-foldable, and desktop
/// viewports.
class CaptureTopbar extends StatelessWidget {
  const CaptureTopbar({
    super.key,
    required this.inbox,
    required this.viewportMode,
    required this.masonry,
    required this.hideSidebar,
    required this.hasSidebarHeader,
    required this.onSearchWorkspace,
    required this.onChangeLayout,
    required this.onRefresh,
    required this.onCreate,
    this.mobileTopBar,
    this.itemCount,
  });

  final CaptureInboxController inbox;
  final CaptureViewportMode viewportMode;
  final bool masonry;
  final bool hideSidebar;
  final bool hasSidebarHeader;
  final VoidCallback? onSearchWorkspace;
  final ValueChanged<bool> onChangeLayout;
  final VoidCallback onRefresh;
  final VoidCallback onCreate;
  final Widget? mobileTopBar;
  final int? itemCount;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;

    if (viewportMode.isMobileSinglePane) {
      if (mobileTopBar != null) {
        return mobileTopBar!;
      }
      return SizedBox(
        key: const ValueKey('capture-mobile-fallback-topbar'),
        height: 48,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 16),
          child: Row(
            children: [
              Text(
                '收集箱',
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: kb.uiTextStyle(
                  fontSize: 18,
                  fontWeight: FontWeight.w600,
                  letterSpacing: -0.2,
                  color: kb.ink,
                ),
              ),
              if (itemCount != null) ...[
                const SizedBox(width: 8),
                Text(
                  '$itemCount',
                  key: const ValueKey('capture-mobile-header-count'),
                  style: kb.tabularTextStyle(
                    fontSize: 13,
                    fontWeight: FontWeight.w500,
                    color: kb.ink2,
                  ),
                ),
              ],
              const Spacer(),
              if (onSearchWorkspace != null)
                KbGlassCircleButton(
                  key: const ValueKey('mobile-nav-search'),
                  icon: LucideIcons.search,
                  tooltip: '搜索',
                  size: 40,
                  iconSize: 18,
                  onPressed: onSearchWorkspace,
                ),
            ],
          ),
        ),
      );
    }

    if (viewportMode == CaptureViewportMode.foldableWide) {
      return SizedBox(
        key: const ValueKey('capture-foldable-wide-header'),
        height: 48,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(14, 0, 10, 0),
          child: Row(
            children: [
              Text(
                '收集箱',
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: kb.uiTextStyle(
                  fontSize: 17,
                  fontWeight: FontWeight.w600,
                  letterSpacing: -0.2,
                  color: kb.ink,
                ),
              ),
              if (itemCount != null) ...[
                const SizedBox(width: 7),
                Text(
                  '$itemCount',
                  key: const ValueKey('capture-mobile-header-count'),
                  style: kb.tabularTextStyle(
                    fontSize: 13,
                    fontWeight: FontWeight.w500,
                    color: kb.ink2,
                  ),
                ),
              ],
              const Spacer(),
              IconButton(
                onPressed: onRefresh,
                style: IconButton.styleFrom(
                  backgroundColor: kb.glassChrome,
                  shape: CircleBorder(
                    side: BorderSide(color: kb.rimFlat, width: 0.5),
                  ),
                  minimumSize: const Size(34, 34),
                  tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                  padding: EdgeInsets.zero,
                ),
                icon: inbox.loading && inbox.items.isNotEmpty
                    ? KbSpinner(color: kb.ink2, label: '正在读取收集卡片')
                    : Icon(LucideIcons.refreshCw, size: 15, color: kb.ink2),
                tooltip: '刷新',
                visualDensity: VisualDensity.compact,
                constraints: const BoxConstraints(minWidth: 34, minHeight: 34),
                padding: EdgeInsets.zero,
              ),
              const SizedBox(width: 6),
              KbGlassCircleButton(
                key: const ValueKey('capture-foldable-wide-create'),
                icon: LucideIcons.plus,
                tooltip: '随手记',
                size: 34,
                iconSize: 16,
                onPressed: onCreate,
              ),
            ],
          ),
        ),
      );
    }

    final view = inbox.view;
    final kind = inbox.kind;
    final viewTitle = captureViewTitle(view);
    final activeFilterLabels = [
      if (kind.isNotEmpty) captureKindLabel(kind),
      if (inbox.tagFilter.text.trim().isNotEmpty)
        '#${inbox.tagFilter.text.trim()}',
    ];

    return WindowDragArea(
      child: Container(
        height: kMacTitlebarHeight + 6,
        padding: const EdgeInsets.symmetric(horizontal: 20),
        child: LayoutBuilder(
          builder: (context, constraints) {
            final compact = constraints.maxWidth < 580;
            final reserveCollapsedExpand =
                WorkspaceSidebarChromeScope.isCollapsedOf(context) ||
                (hideSidebar && hasSidebarHeader);
            return Row(
              children: [
                if (reserveCollapsedExpand) ...[
                  const MacTrafficLightSpacer(),
                  const SizedBox(width: 44),
                ],
                Expanded(
                  child: Row(
                    children: [
                      Flexible(
                        child: Text(
                          viewTitle,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: kb.uiTextStyle(
                            fontSize: 22,
                            fontWeight: FontWeight.w700,
                            letterSpacing: -0.35,
                            color: kb.ink,
                          ),
                        ),
                      ),
                      if (activeFilterLabels.isNotEmpty && !compact) ...[
                        const SizedBox(width: 10),
                        for (final label in activeFilterLabels) ...[
                          KbStatusPill(
                            label: label,
                            tone: KbStatusTone.primary,
                          ),
                          const SizedBox(width: 6),
                        ],
                      ],
                    ],
                  ),
                ),
                if (view == 'random') ...[
                  const SizedBox(width: 8),
                  CaptureActionButton(
                    label: '换一批',
                    icon: LucideIcons.shuffle,
                    compact: true,
                    onPressed: inbox.loading
                        ? null
                        : () => inbox.applySearch(refresh: true),
                  ),
                ] else if (!compact) ...[
                  const SizedBox(width: 8),
                  CaptureActionButton(
                    label: '随便看看',
                    icon: LucideIcons.shuffle,
                    compact: true,
                    onPressed: inbox.loading
                        ? null
                        : () => inbox.setFilters(view: 'random'),
                  ),
                ],
                const SizedBox(width: 8),
                KbSegmentedControl<bool>(
                  value: masonry,
                  semanticLabel: '布局视图',
                  options: [
                    KbSegmentedOption(
                      value: true,
                      label: '瀑布流',
                      icon: compact ? null : LucideIcons.layoutGrid,
                    ),
                    KbSegmentedOption(
                      value: false,
                      label: '时间流',
                      icon: compact ? null : LucideIcons.list,
                    ),
                  ],
                  onChanged: onChangeLayout,
                ),
                const SizedBox(width: 8),
                IconButton(
                  onPressed: onRefresh,
                  style: IconButton.styleFrom(
                    backgroundColor: kb.glassChrome,
                    shape: CircleBorder(
                      side: BorderSide(color: kb.rimFlat, width: 0.5),
                    ),
                    minimumSize: const Size(32, 32),
                    tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                    padding: EdgeInsets.zero,
                  ),
                  icon: inbox.loading && inbox.items.isNotEmpty
                      ? KbSpinner(color: kb.ink2, label: '正在读取收集卡片')
                      : Icon(LucideIcons.refreshCw, size: 15, color: kb.ink2),
                  tooltip: '刷新',
                  visualDensity: VisualDensity.compact,
                  constraints: const BoxConstraints(
                    minWidth: 32,
                    minHeight: 32,
                  ),
                  padding: EdgeInsets.zero,
                ),
                const SizedBox(width: 8),
                CaptureActionButton(
                  label: '收集',
                  icon: LucideIcons.plus,
                  compact: true,
                  onPressed: onCreate,
                ),
              ],
            );
          },
        ),
      ),
    );
  }
}

/// Overlay stack layering the batch action bar, single mobile warm-glow FAB,
/// and floating toast above zero-bottom-bar card flow.
class CaptureWorkbenchOverlays extends StatelessWidget {
  const CaptureWorkbenchOverlays({
    super.key,
    required this.child,
    required this.selectedCount,
    required this.trashedView,
    required this.busy,
    required this.showMobileFab,
    required this.activeToast,
    required this.onOrganizeWithAgent,
    required this.onArchiveSelected,
    required this.onTrashSelected,
    required this.onRestoreSelected,
    required this.onClearSelection,
    required this.onCreate,
    required this.onDismissToast,
  });

  final Widget child;
  final int selectedCount;
  final bool trashedView;
  final bool busy;
  final bool showMobileFab;
  final CaptureToastNotice? activeToast;
  final VoidCallback onOrganizeWithAgent;
  final VoidCallback onArchiveSelected;
  final VoidCallback onTrashSelected;
  final VoidCallback onRestoreSelected;
  final VoidCallback onClearSelection;
  final VoidCallback onCreate;
  final ValueChanged<int> onDismissToast;

  @override
  Widget build(BuildContext context) {
    final safeBottom = MediaQuery.paddingOf(context).bottom;
    return Stack(
      children: [
        child,
        Positioned(
          left: 16,
          right: 16,
          bottom: (activeToast != null ? 68 : 16) + safeBottom,
          child: Center(
            child: AnimatedSwitcher(
              duration: KbMotion.overlayOf(context),
              switchInCurve: KbMotion.curve,
              switchOutCurve: KbMotion.curve,
              child: selectedCount == 0
                  ? const SizedBox.shrink()
                  : CaptureBatchBar(
                      selectedCount: selectedCount,
                      trashedView: trashedView,
                      busy: busy,
                      onOrganizeWithAgent: onOrganizeWithAgent,
                      onArchiveSelected: onArchiveSelected,
                      onTrashSelected: onTrashSelected,
                      onRestoreSelected: onRestoreSelected,
                      onClear: onClearSelection,
                    ),
            ),
          ),
        ),
        if (showMobileFab)
          Positioned(
            right: 16,
            bottom: 16 + safeBottom,
            child: KbGlassCircleButton(
              key: const ValueKey('mobile-quick-capture-fab'),
              icon: LucideIcons.plus,
              tooltip: '随手记',
              glow: true,
              size: 52,
              iconSize: 22,
              onPressed: onCreate,
            ),
          ),
        Positioned(
          left: 16,
          right: 16,
          bottom: 16 + safeBottom,
          child: IgnorePointer(
            ignoring: activeToast == null,
            child: Center(
              child: AnimatedSwitcher(
                duration: KbMotion.viewOf(context),
                reverseDuration: KbMotion.overlayOf(context),
                switchInCurve: KbMotion.easeOut,
                switchOutCurve: KbMotion.easeIn,
                transitionBuilder: (child, animation) {
                  if (KbMotion.isReduced(context)) return child;
                  return FadeTransition(
                    opacity: animation,
                    child: AnimatedBuilder(
                      animation: animation,
                      child: child,
                      builder: (context, inner) {
                        final t = animation.value;
                        return Transform.translate(
                          offset: Offset(0, 10.0 * (1 - t)),
                          child: Transform.scale(
                            scale: 0.96 + 0.04 * t,
                            child: inner,
                          ),
                        );
                      },
                    ),
                  );
                },
                child: activeToast == null
                    ? const SizedBox.shrink(key: ValueKey('no-capture-toast'))
                    : CaptureFloatingToast(
                        key: ValueKey('capture-toast-${activeToast!.id}'),
                        notice: activeToast!,
                        onDismiss: () => onDismissToast(activeToast!.id),
                      ),
              ),
            ),
          ),
        ),
      ],
    );
  }
}
