import 'dart:async';
import 'dart:collection';

import 'package:flutter/foundation.dart' show mapEquals;
import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';

import 'capture_models.dart';
import 'capture_repository.dart';

/// Owns the inbox query, visible card summaries and pending-card polling.
class CaptureInboxController extends ChangeNotifier {
  CaptureInboxController({
    required this._repository,
    required this._currentApi,
    required this._currentScope,
    required this._detailActivity,
    required this._reportError,
    required this._onCardChanged,
  }) {
    search.addListener(_searchChanged);
  }

  final CaptureRepository _repository;
  final Object Function() _currentApi;
  final Object? Function() _currentScope;
  final ({String? openedId, String? openingId, bool busy}) Function()
  _detailActivity;
  final ValueChanged<String?> _reportError;
  final void Function(Map<String, dynamic>, Map<String, dynamic>)
  _onCardChanged;

  final search = TextEditingController();
  final searchFocus = FocusNode();
  Timer? _searchDelay;
  (String, bool) _observedSearch = ('', false);
  String _appliedSearch = '';
  static const maxSearchCodePoints = 200;

  final tagFilter = TextEditingController();
  List<dynamic> _items = const [];
  final Set<String> _selectedIds = <String>{};
  String _view = 'all', _kind = '';
  Map<String, dynamic>? _nextPageQuery, _firstPageQuery;
  (Object, Object)? _listScope;
  bool _loading = false;
  String? _listError;
  String? get listError => _listError;
  bool _disposed = false;
  int _generation = 0;
  Timer? _listPoll;

  bool get loading => _loading;
  List<dynamic> get items => _items;
  late final Set<String> selectedIds = UnmodifiableSetView(_selectedIds);
  String get view => _view;
  String get kind => _kind;
  String get appliedSearch => _appliedSearch;
  bool get hasNextPage => _nextPageQuery != null;
  bool get hasActiveFilter =>
      _appliedSearch.isNotEmpty ||
      _kind.isNotEmpty ||
      tagFilter.text.trim().isNotEmpty;

  void setFilters({
    String? view,
    String? kind,
    String? tag,
    bool clearSelection = false,
  }) {
    _update(() {
      if (view != null) _view = view;
      if (kind != null) _kind = kind;
      if (tag != null) tagFilter.text = tag;
      if (clearSelection) _selectedIds.clear();
    });
    applySearch(refresh: true);
  }

  /// Applies keyword, view, kind, and tag filters in a single inbox refresh
  /// without scheduling a duplicate debounce timer.
  void applyFilters({
    String? view,
    String? kind,
    String? tag,
    String? query,
    bool clearSelection = false,
  }) {
    _searchDelay?.cancel();
    _update(() {
      if (view != null) _view = view;
      if (kind != null) _kind = kind;
      if (tag != null) tagFilter.text = tag.trim();
      if (query != null) {
        final trimmed = query.trim();
        final safe = trimmed.runes.length > maxSearchCodePoints
            ? String.fromCharCodes(trimmed.runes.take(maxSearchCodePoints))
            : trimmed;
        _observedSearch = (safe, false);
        _appliedSearch = safe;
        if (search.text != safe) {
          search.value = TextEditingValue(
            text: safe,
            selection: TextSelection.collapsed(offset: safe.length),
          );
        }
      }
      if (clearSelection) _selectedIds.clear();
    });
    applySearch(refresh: true);
  }

  void toggleTagFilter(String name) => setFilters(
    tag: tagFilter.text.trim().toLowerCase() == name.toLowerCase() ? '' : name,
  );

  void clearSelection() => _update(_selectedIds.clear);

  void toggleSelection(String id) => _update(() {
    if (!_selectedIds.remove(id)) _selectedIds.add(id);
  });

  void removeCard(String id) => _update(() {
    _items = List.unmodifiable(_items.where((row) => row['id'] != id));
    _selectedIds.remove(id);
  });

  String? neighbour(String? id, int offset) {
    if (id == null) return null;
    final index = _items.indexWhere((row) => row['id'] == id);
    final target = index + offset;
    if (index < 0 || target < 0 || target >= _items.length) return null;
    return _items[target]['id'] as String;
  }

  void _update(VoidCallback update) {
    update();
    notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    _listPoll?.cancel();
    _searchDelay?.cancel();
    search.removeListener(_searchChanged);
    search.dispose();
    searchFocus.dispose();
    tagFilter.dispose();
    super.dispose();
  }

  void _searchChanged() {
    final current = (search.text.trim(), _isComposing(search));
    if (current == _observedSearch) return;
    _observedSearch = current;
    _searchDelay?.cancel();
    final (query, composing) = current;
    if (composing ||
        query == _appliedSearch ||
        query.runes.length > maxSearchCodePoints) {
      return;
    }
    _searchDelay = Timer(const Duration(milliseconds: 220), applySearch);
  }

  void applySearch({bool refresh = false}) {
    _searchDelay?.cancel();
    final input = search.text.trim();
    final ready =
        !_isComposing(search) && input.runes.length <= maxSearchCodePoints;
    if (!refresh && (!ready || input == _appliedSearch)) return;
    if (ready) _appliedSearch = input;
    unawaited(load());
  }

  void clearSearch({bool requestFocus = true}) {
    _searchDelay?.cancel();
    _observedSearch = ('', false);
    search.clear();
    applySearch();
    if (requestFocus) searchFocus.requestFocus();
  }

  KeyEventResult searchKeys(FocusNode node, KeyEvent event) {
    if (event is! KeyDownEvent ||
        event.logicalKey != LogicalKeyboardKey.escape ||
        search.text.isEmpty ||
        _isComposing(search)) {
      return KeyEventResult.ignored;
    }
    clearSearch();
    return KeyEventResult.handled;
  }

  Future<void> load({bool more = false}) async {
    if (_disposed) return;
    final next = _nextPageQuery;
    if (more && (next == null || loading)) return;
    final scope = _currentScope();
    if (scope == null) return;
    final token = ++_generation;
    final api = _currentApi();
    bool current() =>
        !_disposed &&
        token == _generation &&
        _currentApi() == api &&
        _currentScope() == scope;
    _listPoll?.cancel();
    final query = more
        ? next!
        : <String, dynamic>{
            'view': view,
            'limit': 24,
            if (kind.isNotEmpty) 'kind': kind,
            if (_appliedSearch.isNotEmpty) 'q': _appliedSearch,
            if (tagFilter.text.trim().isNotEmpty) 'tag': tagFilter.text.trim(),
          };
    _update(() {
      _loading = true;
      _listError = null;
      _reportError(null);
      if (!more) {
        final scopeChanged = _listScope != (api, scope);
        if (scopeChanged) {
          _items = const [];
          _selectedIds.clear();
        } else if (!mapEquals(_firstPageQuery, query) || view == 'random') {
          _selectedIds.clear();
        }
        _listScope = (api, scope);
        _firstPageQuery = query;
        _nextPageQuery = null;
      }
    });
    try {
      final page = await _repository.list(query);
      if (!current()) return;
      final nextItems = more
          ? [...items, ...page['items'] as List]
          : List.from(page['items'] as List);
      final validIds = {
        for (final row in nextItems.whereType<Map>())
          if (row['id'] is String) row['id'] as String,
      };
      _update(() {
        _items = List.unmodifiable(nextItems);
        _selectedIds.removeWhere((id) => !validIds.contains(id));
        final cursor = page['nextCursor'];
        _nextPageQuery = query['view'] == 'random' || cursor is! String
            ? null
            : {...query, 'cursor': cursor};
      });
    } catch (e) {
      if (current()) {
        if (items.isEmpty) {
          _listError = '$e';
        } else {
          _reportError('加载失败：$e');
        }
      }
    } finally {
      if (!_disposed && token == _generation) {
        _update(() => _loading = false);
        if (current()) startPolling();
      }
    }
  }

  Iterable<Map> _pendingListCards() {
    final (:openedId, :openingId, busy: _) = _detailActivity();
    return items.whereType<Map>().where(
      (card) =>
          card['id'] is String &&
          card['id'] != openedId &&
          card['id'] != openingId &&
          captureIsPending(card),
    );
  }

  void startPolling() {
    if (_disposed) return;
    final scope = _currentScope();
    if ((_listPoll?.isActive ?? false) ||
        loading ||
        scope == null ||
        _pendingListCards().isEmpty) {
      return;
    }
    final api = _currentApi();
    final token = _generation;
    final reading = <String>{};
    _listPoll = Timer.periodic(capturePollInterval, (timer) {
      bool current() =>
          !_disposed &&
          timer.isActive &&
          _generation == token &&
          _currentApi() == api &&
          _currentScope() == scope;
      final pending = _pendingListCards().take(5).toList();
      if (!current() || pending.isEmpty || timer.tick > 16) {
        timer.cancel();
        return;
      }
      if (_detailActivity().busy) return;
      for (final before in pending) {
        final id = before['id'] as String;
        if (!reading.add(id)) continue;
        unawaited(() async {
          try {
            final fresh = await _repository.get(id);
            if (!current()) return;
            final (:openedId, :openingId, :busy) = _detailActivity();
            if (!busy &&
                fresh['id'] == id &&
                openedId != id &&
                openingId != id &&
                items.any((card) => identical(card, before))) {
              replaceCard(fresh);
            }
          } catch (_) {
            // Retry pending cards within the current polling window.
          } finally {
            reading.remove(id);
          }
        }());
      }
    });
  }

  void replaceCard(Map<String, dynamic> fresh) {
    final id = fresh['id'];
    final index = items.indexWhere((card) => card['id'] == id);
    if (index < 0 ||
        (fresh['revision'] as int) < (items[index]['revision'] as int)) {
      return;
    }
    _onCardChanged(Map<String, dynamic>.from(items[index] as Map), fresh);
    final trashed = fresh['trashedAt'] != null;
    final archived = fresh['archived'] == true;
    final visible = switch (view) {
      'trashed' => trashed,
      'archived' => !trashed && archived,
      'pinned' => !trashed && !archived && fresh['pinned'] == true,
      _ => !trashed && !archived,
    };
    if (!visible) {
      _items = List.unmodifiable([...items]..removeAt(index));
      _selectedIds.remove(id);
      notifyListeners();
      return;
    }
    final summary = Map<String, dynamic>.of(fresh);
    if (summary.remove('entries') case final List entries) {
      summary['latestEntry'] = entries.lastOrNull;
    }
    if (summary['snapshot'] case final Map snapshot) {
      summary['snapshot'] = {...snapshot}..remove('readableMarkdown');
    }
    _items = List.unmodifiable([...items]..[index] = summary);
    notifyListeners();
  }

  static bool _isComposing(TextEditingController controller) {
    final range = controller.value.composing;
    return range.isValid && !range.isCollapsed;
  }
}
