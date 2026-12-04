import 'package:flutter/foundation.dart' show listEquals;
import 'package:flutter/widgets.dart';

import '../../data/api_client.dart';
import 'document_reference.dart';
import 'document_tree_move.dart';

/// Holds workspace tree data even when the sidebar is hidden.
class DocumentTreeController extends ChangeNotifier {
  DocumentTreeController({
    required this._api,
    required this._authenticatedScope,
    required this.onError,
    required this.onMoveUnavailable,
  });

  ApiClient _api;
  Object? Function()? _authenticatedScope;
  final ValueChanged<String?> onError;
  final VoidCallback onMoveUnavailable;
  final search = TextEditingController();
  final _expanded = <String>{};
  String? _selectedDocumentId;
  List<String> _revealedAncestors = [];
  final _dropPlans = <(String, String?, TreeDropKind), bool>{};
  List<dynamic> _nodes = [];
  int _generation = 0;
  String? _loadedQuery;
  bool _loadingRows = false;
  bool get loadingRows => _loadingRows;
  bool _moving = false;
  bool _disposed = false;

  List<dynamic> get nodes => _nodes;
  bool get filtered => search.text.trim().isNotEmpty;
  bool get moving => _moving;
  ApiClient get api => _api;
  Object? get account => _authenticatedScope?.call();

  List<DocumentTreeItem> get visibleItems =>
      flattenDocumentTree(_nodes, expanded: _expanded, filtered: filtered);

  void updateSource(ApiClient api, Object? Function()? authenticatedScope) {
    if (_api != api) {
      _loadedQuery = null;
      _nodes = [];
      _expanded.clear();
      _selectedDocumentId = null;
      _revealedAncestors = [];
    }
    _api = api;
    _authenticatedScope = authenticatedScope;
  }

  Future<void> refresh({String? expandParent}) async {
    final request = ++_generation;
    bool isCurrent() => !_disposed && request == _generation;
    final query = search.text.trim();
    final api = _api;
    final account = this.account;
    if (_loadedQuery != query) {
      _nodes = [];
      _dropPlans.clear();
      _loadedQuery = null;
      _loadingRows = true;
      notifyListeners();
    }
    try {
      final result = query.isEmpty
          ? await api.get('/api/v1/document-tree')
          : await api.get(
              '/api/v1/search',
              query: {'q': query, 'scope': 'documents', 'limit': 100},
            );
      if (!isCurrent() || !_isCurrent(api, account)) return;
      if (query.isEmpty) {
        _nodes = result as List<dynamic>;
      } else {
        if (result is! Map || result['items'] is! List) {
          throw const FormatException('无效的搜索结果。');
        }
        _nodes = [
          for (final item in (result['items'] as List).whereType<Map>())
            if (item['type'] == 'document' &&
                item['documentId'] is String &&
                item['title'] is String)
              {...item, 'id': item['documentId'], 'parentId': null},
        ];
      }
      _loadedQuery = query;
      if (query.isEmpty) {
        _revealSelection();
        if (expandParent != null) {
          _expanded.addAll(_ancestorIds(expandParent));
          _expanded.add(expandParent);
        }
      }
      _dropPlans.clear();
      onError(null);
    } catch (error) {
      if (isCurrent() && _isCurrent(api, account)) onError('加载页面列表失败：$error');
    } finally {
      if (isCurrent()) {
        _loadingRows = false;
        notifyListeners();
      }
    }
  }

  void confirmTitle(String id, String title) {
    final index = _nodes.indexWhere((node) => node['id'] == id);
    if (index < 0 || _nodes[index]['title'] == title) return;
    _nodes = [..._nodes];
    _nodes[index] = {..._nodes[index] as Map, 'title': title};
    notifyListeners();
  }

  bool isExpanded(String id) => _expanded.contains(id);

  void toggle(String id) {
    if (!_expanded.add(id)) _expanded.remove(id);
    notifyListeners();
  }

  void selectDocument(String? id) {
    if (_selectedDocumentId == id) return;
    _selectedDocumentId = id;
    _revealedAncestors = [];
    if (_revealSelection()) notifyListeners();
  }

  List<String> _ancestorIds(String id) => [
    for (final node in documentAncestors(_nodes, id)) node['id'] as String,
  ];

  bool _revealSelection() {
    final id = _selectedDocumentId;
    if (id == null || _loadedQuery != '') return false;
    final ancestors = _ancestorIds(id);
    if (listEquals(ancestors, _revealedAncestors)) return false;
    _revealedAncestors = ancestors;
    final previousSize = _expanded.length;
    _expanded.addAll(ancestors);
    return _expanded.length != previousSize;
  }

  bool canDrop(TreeDropIntent intent) {
    if (_moving || filtered) return false;
    final key = (intent.documentId, intent.targetId, intent.kind);
    return _dropPlans.putIfAbsent(
      key,
      () => resolveTreeMove(_nodes, intent) != null,
    );
  }

  bool _isCurrent(ApiClient api, Object? account) =>
      !_disposed &&
      _api == api &&
      (_authenticatedScope == null ||
          (account != null && _authenticatedScope?.call() == account));

  Future<void> move(TreeDropIntent intent, {bool chooseParent = false}) async {
    if (_moving) return;
    final api = _api;
    final account = this.account;
    if (!_isCurrent(api, account)) return;
    _moving = true;
    _dropPlans.clear();
    notifyListeners();
    try {
      final fresh = await api.get('/api/v1/document-tree') as List;
      if (!_isCurrent(api, account)) return;
      var plan = resolveTreeMove(fresh, intent);
      if (chooseParent && plan != null) {
        final current = fresh.whereType<Map>().firstWhere(
          (item) => item['id'] == intent.documentId,
        );
        if (current['parentId'] == plan.parentId) plan = null;
      }
      if (plan == null) {
        onMoveUnavailable();
      } else {
        await api.put(
          '/api/v1/document-tree/${Uri.encodeComponent(intent.documentId)}/position',
          data: {'parentId': plan.parentId, 'position': plan.position},
        );
        if (!_isCurrent(api, account)) return;
      }
      await refresh(expandParent: plan?.parentId);
    } catch (error) {
      if (_isCurrent(api, account)) {
        await refresh();
        if (_isCurrent(api, account)) {
          onError('移动结果未确认，已尝试重新读取页面树：$error');
        }
      }
    } finally {
      if (!_disposed) {
        _moving = false;
        _dropPlans.clear();
        notifyListeners();
      }
    }
  }

  Future<void> chooseParent(
    String id,
    Future<String?> Function(List<dynamic> tree) selectDestination,
  ) async {
    if (_moving) return;
    final api = _api;
    final account = this.account;
    if (!_isCurrent(api, account)) return;
    try {
      final tree = await api.get('/api/v1/document-tree') as List;
      if (!_isCurrent(api, account)) return;
      final destination = await selectDestination(tree);
      if (destination == null || !_isCurrent(api, account)) return;
      await move(
        TreeDropIntent(
          documentId: id,
          targetId: destination.isEmpty ? null : destination,
          kind: destination.isEmpty ? TreeDropKind.root : TreeDropKind.inside,
        ),
        chooseParent: true,
      );
    } catch (error) {
      if (_isCurrent(api, account)) onError('读取移动目标失败：$error');
    }
  }

  @override
  void dispose() {
    _disposed = true;
    search.dispose();
    super.dispose();
  }
}
