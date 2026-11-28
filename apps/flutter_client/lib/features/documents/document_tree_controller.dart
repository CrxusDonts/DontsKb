import 'package:flutter/widgets.dart';

import '../../data/api_client.dart';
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
  final _collapsed = <String>{};
  final _dropPlans = <(String, String?, TreeDropKind), bool>{};
  List<dynamic> _nodes = [];
  int _generation = 0;
  bool _moving = false;
  bool _disposed = false;

  List<dynamic> get nodes => _nodes;
  bool get filtered => search.text.trim().isNotEmpty;
  bool get moving => _moving;
  ApiClient get api => _api;
  Object? get account => _authenticatedScope?.call();

  List<DocumentTreeItem> get visibleItems =>
      flattenDocumentTree(_nodes, _collapsed, filtered: filtered);

  void updateSource(ApiClient api, Object? Function()? authenticatedScope) {
    _api = api;
    _authenticatedScope = authenticatedScope;
  }

  Future<void> refresh({String? reveal}) async {
    final request = ++_generation;
    bool isCurrent() => !_disposed && request == _generation;
    try {
      final query = search.text.trim();
      final result = query.isEmpty
          ? await api.get('/api/v1/document-tree')
          : await api.get('/api/v1/documents/search', query: {'q': query});
      if (!isCurrent()) return;
      _nodes = result as List<dynamic>;
      if (reveal != null) _reveal(reveal, expand: true);
      _dropPlans.clear();
      onError(null);
      notifyListeners();
    } catch (error) {
      if (isCurrent()) onError('加载页面列表失败：$error');
    }
  }

  void confirmTitle(String id, String title) {
    final index = _nodes.indexWhere((node) => node['id'] == id);
    if (index < 0 || _nodes[index]['title'] == title) return;
    _nodes = [..._nodes];
    _nodes[index] = {..._nodes[index] as Map, 'title': title};
    notifyListeners();
  }

  bool isExpanded(String id) => !_collapsed.contains(id);

  void toggle(String id) {
    if (!_collapsed.add(id)) _collapsed.remove(id);
    notifyListeners();
  }

  void reveal(String id, {bool expand = false}) {
    if (_reveal(id, expand: expand)) notifyListeners();
  }

  bool _reveal(String id, {required bool expand}) {
    final parents = <String, String?>{
      for (final node in _nodes.whereType<Map>())
        node['id'] as String: node['parentId'] as String?,
    };
    final seen = <String>{};
    var cursor = expand ? id : parents[id];
    var changed = false;
    while (cursor != null && seen.add(cursor)) {
      if (_collapsed.remove(cursor)) changed = true;
      cursor = parents[cursor];
    }
    return changed;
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
      await refresh(reveal: plan?.parentId);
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
