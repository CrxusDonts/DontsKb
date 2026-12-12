import 'dart:async';

// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../data/api_client.dart';
import '../../ui/core/ui_core.dart';
import 'document_mobile_layout.dart';
import 'document_reference.dart';
import 'document_tree_controller.dart';
import 'document_tree_drop_row.dart';
import 'document_tree_mobile_sheet.dart';
import 'document_tree_move.dart';
import 'document_tree_row.dart';

/// Loads `/api/v1/navigation` (`favorites` + `recent`) for touch mobile and
/// wide-foldable document navigation views.
class DocumentNavigationController extends ChangeNotifier {
  DocumentNavigationController({
    required this._api,
    required this._authenticatedScope,
  });

  ApiClient _api;
  late Object? _sourceAccount = _authenticatedScope?.call();
  Object? Function()? _authenticatedScope;
  List<Map<String, dynamic>> _favorites = const [];
  List<Map<String, dynamic>> _recent = const [];
  bool _loading = false;
  bool _loaded = false;
  Object? _error;
  int _generation = 0;
  bool _disposed = false;

  List<Map<String, dynamic>> get favorites => _favorites;
  List<Map<String, dynamic>> get recent => _recent;
  bool get loading => _loading;
  bool get loaded => _loaded;
  Object? get error => _error;

  bool _isCurrent(ApiClient api, Object? account) =>
      !_disposed &&
      _api == api &&
      (_authenticatedScope == null ||
          (account != null && _authenticatedScope?.call() == account));

  void updateSource(ApiClient api, Object? Function()? authenticatedScope) {
    final account = authenticatedScope?.call();
    final changed = _api != api || _sourceAccount != account;
    _api = api;
    _authenticatedScope = authenticatedScope;
    if (changed) {
      _sourceAccount = account;
      _generation++;
      _loading = false;
      _favorites = const [];
      _recent = const [];
      _loaded = false;
      _error = null;
    }
  }

  Future<void> recordVisit(String id) async {
    final api = _api;
    final account = _sourceAccount;
    if (!_isCurrent(api, account)) return;
    try {
      await api.post('/api/v1/documents/$id/visit');
      refreshIfActive(api, account);
    } on Exception {
      // 登记访问失败不能打断阅读和编辑。
    }
  }

  // 桌面首页独立加载导航，只有已启用触屏列表的窗口需要同步。
  void refreshIfActive(ApiClient api, Object? account) {
    if ((_loaded || _loading || _error != null) && _isCurrent(api, account)) {
      unawaited(refresh());
    }
  }

  /// Triggers an initial fetch once when entering a mobile/foldable view.
  void ensureLoaded() {
    if (_loaded || _loading || _error != null) return;
    unawaited(refresh());
  }

  Future<void> refresh() async {
    final token = ++_generation;
    final api = _api;
    final account = _sourceAccount;
    if (!_isCurrent(api, account)) return;
    _loading = true;
    _error = null;
    notifyListeners();
    try {
      final raw = await api.get('/api/v1/navigation');
      if (_disposed || token != _generation || !_isCurrent(api, account)) {
        return;
      }
      final map = raw is Map ? raw : const <Object?, Object?>{};
      _favorites = _asMapList(map['favorites']);
      _recent = _asMapList(map['recent']);
      _loaded = true;
      _error = null;
    } catch (err) {
      if (_disposed || token != _generation || !_isCurrent(api, account)) {
        return;
      }
      _error = err;
    } finally {
      if (!_disposed && token == _generation) {
        _loading = false;
        notifyListeners();
      }
    }
  }

  static List<Map<String, dynamic>> _asMapList(Object? raw) {
    if (raw is! List) return const [];
    return [
      for (final item in raw)
        if (item is Map && item['id'] is String)
          Map<String, dynamic>.from(item),
    ];
  }

  @override
  void dispose() {
    _disposed = true;
    super.dispose();
  }
}

/// Compact horizontal strip of favorited documents shown above the tree when
/// favorites exist.
class DocumentFavoritesStrip extends StatelessWidget {
  const DocumentFavoritesStrip({
    super.key,
    required this.favorites,
    required this.onOpenDocument,
    this.padding = const EdgeInsets.fromLTRB(16, 4, 16, 8),
  });

  final List<Map<String, dynamic>> favorites;
  final ValueChanged<String> onOpenDocument;
  final EdgeInsetsGeometry padding;

  @override
  Widget build(BuildContext context) {
    if (favorites.isEmpty) return const SizedBox.shrink();
    final kb = context.kb;
    return Padding(
      padding: padding,
      child: SizedBox(
        height: 34,
        child: ListView.separated(
          key: const ValueKey('mobile-docs-favorites-strip'),
          scrollDirection: Axis.horizontal,
          itemCount: favorites.length + 1,
          separatorBuilder: (_, _) => const SizedBox(width: 8),
          itemBuilder: (context, index) {
            if (index == 0) {
              return Container(
                width: 30,
                height: 30,
                decoration: BoxDecoration(
                  color: kb.accentSoft,
                  shape: BoxShape.circle,
                ),
                alignment: Alignment.center,
                child: Icon(LucideIcons.star, size: 14, color: kb.amber),
              );
            }
            final item = favorites[index - 1];
            final id = item['id'] as String;
            final title = kbNonEmptyString(item['title']) ?? '无标题';
            return Material(
              color: kb.well,
              borderRadius: kb.borderRadiusFull,
              child: InkWell(
                borderRadius: kb.borderRadiusFull,
                splashFactory: NoSplash.splashFactory,
                onTap: () => onOpenDocument(id),
                child: Padding(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 12,
                    vertical: 6,
                  ),
                  child: Center(
                    child: ConstrainedBox(
                      constraints: const BoxConstraints(maxWidth: 168),
                      child: Text(
                        title,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: kb.uiTextStyle(
                          fontSize: 13,
                          fontWeight: FontWeight.w500,
                          color: kb.ink,
                        ),
                      ),
                    ),
                  ),
                ),
              ),
            );
          },
        ),
      ),
    );
  }
}

/// Touch-native 48dp zero-drag document tree list wrapped in [RefreshIndicator].
class DocumentTouchTreeList extends StatefulWidget {
  const DocumentTouchTreeList({
    super.key,
    required this.tree,
    required this.selectedDocumentId,
    required this.creating,
    required this.onRefresh,
    required this.onOpen,
    required this.onCreate,
    required this.onMove,
    required this.onCopyLink,
    required this.onShare,
    required this.onTrash,
    this.favorites = const [],
    this.wrapInPanel = true,
    this.bottomPadding = 24.0,
    this.horizontalPadding = 16.0,
  });

  final DocumentTreeController tree;
  final String? selectedDocumentId;
  final bool creating;
  final Future<void> Function() onRefresh;
  final Future<void> Function(String id) onOpen;
  final Future<void> Function(String? parentId) onCreate;
  final Future<void> Function(String id) onMove;
  final Future<void> Function(String id) onCopyLink;
  final Future<void> Function(DocumentTreeItem item) onShare;
  final Future<void> Function(DocumentTreeItem item) onTrash;
  final List<Map<String, dynamic>> favorites;
  final bool wrapInPanel;
  final double bottomPadding;
  final double horizontalPadding;

  @override
  State<DocumentTouchTreeList> createState() => _DocumentTouchTreeListState();
}

class _DocumentTouchTreeListState extends State<DocumentTouchTreeList> {
  final _focusNodes = <String, FocusNode>{};

  @override
  void dispose() {
    for (final node in _focusNodes.values) {
      node.dispose();
    }
    super.dispose();
  }

  Future<void> _openRowSheet(DocumentTreeItem item) =>
      showDocumentTreeMobileActionSheet(
        context: context,
        item: item,
        creating: widget.creating,
        moving: widget.tree.moving,
        onCreateChild: () => unawaited(widget.onCreate(item.id)),
        onMove: () => unawaited(widget.onMove(item.id)),
        onCopyLink: () => unawaited(widget.onCopyLink(item.id)),
        onShare: () => unawaited(widget.onShare(item)),
        onTrash: () => unawaited(widget.onTrash(item)),
      );

  Widget _buildRow(DocumentTreeItem item) {
    final focus = _focusNodes.putIfAbsent(
      item.id,
      () => FocusNode(debugLabel: 'touch-tree-${item.id}'),
    );
    return DocumentTreeDropRow(
      key: ValueKey('tree-drop-${item.id}'),
      documentId: item.id,
      title: item.title,
      canDrop: widget.tree.canDrop,
      onDrop: widget.tree.move,
      onDraggingChanged: (_) {},
      dragEnabled: false,
      touchDragDisabled: true,
      child: DocumentTreeRow(
        item: item,
        focus: focus,
        selected: item.id == widget.selectedDocumentId,
        expanded: widget.tree.isExpanded(item.id),
        touchMode: true,
        onOpen: () => unawaited(widget.onOpen(item.id)),
        onToggle: () => widget.tree.toggle(item.id),
        onMenu: (_) => unawaited(_openRowSheet(item)),
        onTouchMenu: () => unawaited(_openRowSheet(item)),
        onKey: (_) => KeyEventResult.ignored,
        onBlur: () {},
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final items = widget.tree.visibleItems;
    final listBody = widget.tree.loadingRows && items.isEmpty
        ? const Padding(
            padding: EdgeInsets.symmetric(vertical: 40),
            child: KbDetailLoading(label: '正在加载页面列表…'),
          )
        : items.isEmpty
        ? Padding(
            padding: EdgeInsets.symmetric(
              horizontal: widget.horizontalPadding,
              vertical: 20,
            ),
            child: KbGlassPanel.reading(
              radius: kb.radiusPanel,
              child: KbEmptyState(
                icon: LucideIcons.fileText,
                title: '还没有文档',
                description: '点击右下角或上方按钮新建第一篇文档。',
                action: ShadButton(
                  size: ShadButtonSize.sm,
                  onPressed: widget.creating
                      ? null
                      : () => unawaited(widget.onCreate(null)),
                  child: const Text('新建文档'),
                ),
              ),
            ),
          )
        : widget.wrapInPanel
        ? Padding(
            padding: EdgeInsets.symmetric(horizontal: widget.horizontalPadding),
            child: KbGlassPanel.reading(
              radius: kb.radiusPanel,
              padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 6),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [for (final item in items) _buildRow(item)],
              ),
            ),
          )
        : Padding(
            padding: EdgeInsets.symmetric(horizontal: widget.horizontalPadding),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [for (final item in items) _buildRow(item)],
            ),
          );

    return RefreshIndicator(
      onRefresh: widget.onRefresh,
      child: ListView(
        key: const ValueKey('document-touch-tree-listview'),
        physics: const AlwaysScrollableScrollPhysics(),
        padding: EdgeInsets.only(top: 4, bottom: widget.bottomPadding),
        children: [
          if (widget.favorites.isNotEmpty)
            DocumentFavoritesStrip(
              favorites: widget.favorites,
              onOpenDocument: (id) => unawaited(widget.onOpen(id)),
              padding: EdgeInsets.fromLTRB(
                widget.horizontalPadding,
                2,
                widget.horizontalPadding,
                10,
              ),
            ),
          listBody,
        ],
      ),
    );
  }
}

/// Touch-friendly 56dp recently visited/edited document list backed by
/// `/api/v1/navigation`.
class DocumentRecentList extends StatelessWidget {
  const DocumentRecentList({
    super.key,
    required this.navigation,
    required this.treeNodes,
    required this.onRefresh,
    required this.onOpenDocument,
    this.selectedDocumentId,
    this.wrapInPanel = true,
    this.bottomPadding = 24.0,
    this.horizontalPadding = 16.0,
  });

  final DocumentNavigationController navigation;
  final List<dynamic> treeNodes;
  final Future<void> Function() onRefresh;
  final ValueChanged<String> onOpenDocument;
  final String? selectedDocumentId;
  final bool wrapInPanel;
  final double bottomPadding;
  final double horizontalPadding;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final now = DateTime.now();
    final items = navigation.recent;

    Widget content;
    if (navigation.loading && !navigation.loaded) {
      content = const Padding(
        padding: EdgeInsets.symmetric(vertical: 40),
        child: KbDetailLoading(label: '正在加载最近文档…'),
      );
    } else if (navigation.error != null && items.isEmpty) {
      content = Padding(
        padding: EdgeInsets.symmetric(
          horizontal: horizontalPadding,
          vertical: 16,
        ),
        child: KbGlassPanel.reading(
          radius: kb.radiusPanel,
          child: KbEmptyState(
            icon: LucideIcons.clock,
            title: '最近文档暂时无法加载',
            description: '请下拉刷新或点击重试。',
            action: ShadButton.outline(
              size: ShadButtonSize.sm,
              onPressed: () => unawaited(onRefresh()),
              child: const Text('重试'),
            ),
          ),
        ),
      );
    } else if (items.isEmpty) {
      content = Padding(
        padding: EdgeInsets.symmetric(
          horizontal: horizontalPadding,
          vertical: 16,
        ),
        child: KbGlassPanel.reading(
          radius: kb.radiusPanel,
          child: const KbEmptyState(
            icon: LucideIcons.clock,
            title: '还没有最近访问的文档',
            description: '打开任意文档后会自动记录在这里。',
          ),
        ),
      );
    } else {
      final rows = <Widget>[
        for (var i = 0; i < items.length; i++) ...[
          _DocumentRecentRow(
            item: items[i],
            pathLabel: documentLocationLabel(
              treeNodes,
              items[i]['id'] as String,
            ),
            relativeTime: formatDocumentRelativeTime(
              items[i]['visitedAt'] ?? items[i]['updatedAt'],
              now,
            ),
            selected: items[i]['id'] == selectedDocumentId,
            onTap: () => onOpenDocument(items[i]['id'] as String),
          ),
          if (i < items.length - 1)
            Padding(
              padding: const EdgeInsets.only(left: 48, right: 12),
              child: Divider(height: 0.5, thickness: 0.5, color: kb.hairline),
            ),
        ],
      ];
      content = Padding(
        padding: EdgeInsets.symmetric(horizontal: horizontalPadding),
        child: wrapInPanel
            ? KbGlassPanel.reading(
                radius: kb.radiusPanel,
                padding: const EdgeInsets.symmetric(vertical: 4),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: rows,
                ),
              )
            : Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: rows,
              ),
      );
    }

    return RefreshIndicator(
      onRefresh: onRefresh,
      child: ListView(
        key: const ValueKey('document-recent-listview'),
        physics: const AlwaysScrollableScrollPhysics(),
        padding: EdgeInsets.only(top: 6, bottom: bottomPadding),
        children: [content],
      ),
    );
  }
}

class _DocumentRecentRow extends StatelessWidget {
  const _DocumentRecentRow({
    required this.item,
    required this.pathLabel,
    required this.relativeTime,
    required this.selected,
    required this.onTap,
  });

  final Map<String, dynamic> item;
  final String pathLabel;
  final String relativeTime;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final title = kbNonEmptyString(item['title']) ?? '无标题';
    return Material(
      color: selected ? kb.well : Colors.transparent,
      borderRadius: selected ? kb.borderRadiusRibbon : BorderRadius.zero,
      child: InkWell(
        key: ValueKey('recent-doc-row-${item['id']}'),
        onTap: onTap,
        splashFactory: NoSplash.splashFactory,
        highlightColor: kb.hover,
        child: ConstrainedBox(
          constraints: const BoxConstraints(minHeight: 56),
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
            child: Row(
              children: [
                Icon(
                  LucideIcons.fileText,
                  size: 18,
                  color: selected ? kb.amber : kb.ink2,
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        title,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: kb.uiTextStyle(
                          fontSize: 15,
                          fontWeight: selected
                              ? FontWeight.w600
                              : FontWeight.w400,
                          color: kb.ink,
                        ),
                      ),
                      const SizedBox(height: 2),
                      Text(
                        pathLabel,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: kb.uiTextStyle(fontSize: 12.5, color: kb.ink2),
                      ),
                    ],
                  ),
                ),
                if (relativeTime.isNotEmpty) ...[
                  const SizedBox(width: 10),
                  Text(
                    relativeTime,
                    style: kb.tabularTextStyle(fontSize: 12, color: kb.ink3),
                  ),
                ],
              ],
            ),
          ),
        ),
      ),
    );
  }
}
