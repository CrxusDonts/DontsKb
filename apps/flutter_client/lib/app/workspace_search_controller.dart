import 'dart:async';

import 'package:dio/dio.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart' show ChangeNotifier, IconData;
import 'package:shadcn_ui/shadcn_ui.dart' show LucideIcons;

import '../data/api_client.dart';
import '../ui/core/kb_formatters.dart';

typedef WorkspaceSearchChoice = ({String kind, String id, String? blockId});
typedef WorkspaceSearchCommand = ({
  String id,
  String label,
  IconData icon,
  List<String> keywords,
});

enum WorkspaceSearchGroup { results, recent, commands }

typedef WorkspaceSearchEntry = ({
  WorkspaceSearchChoice choice,
  String label,
  String? snippet,
  DateTime? updatedAt,
  IconData icon,
  WorkspaceSearchGroup group,
});

class WorkspaceSearchController extends ChangeNotifier {
  WorkspaceSearchController({required this.currentApi, required this.loadTree});

  final ApiClient Function() currentApi;
  final Future<List<dynamic>>? Function() loadTree;
  bool _disposed = false;

  Timer? _debounce;
  CancelToken? _request;
  int _generation = 0;
  bool _loading = false;
  String? _error;
  String? _cursor;
  String _scope = 'all';
  String _query = '';
  String _tag = '';
  String _rootDocumentId = '';
  int _updatedWithinDays = 0;
  String? _dateFloor;
  bool _loadingFilters = false;
  bool _filterOptionsUnavailable = false;
  bool _loadedFilters = false;
  List<String> _tags = const [];
  Map<String, String> _rootTitles = const {};
  List<WorkspaceSearchEntry> _recent = const [];
  List<WorkspaceSearchEntry> _results = const [];

  bool get loading => _loading;
  String? get error => _error;
  String? get cursor => _cursor;
  String get scope => _scope;
  String get query => _query;
  String get tag => _tag;
  String get rootDocumentId => _rootDocumentId;
  int get updatedWithinDays => _updatedWithinDays;
  bool get loadingFilters => _loadingFilters;
  bool get filterOptionsUnavailable => _filterOptionsUnavailable;
  List<String> get tags => _tags;
  Map<String, String> get rootTitles => _rootTitles;
  List<WorkspaceSearchEntry> get recent => _recent;
  List<WorkspaceSearchEntry> get results => _results;

  Future<void> loadRecent() async {
    try {
      final data = await currentApi().get('/api/v1/navigation');
      if (_disposed || data is! Map || data['recent'] is! List) return;
      _update(() {
        _recent = [
          for (final item in (data['recent'] as List).take(6))
            if (item case {'id': final String id, 'title': final String title})
              (
                choice: (kind: 'document', id: id, blockId: null),
                label: kbNonEmptyString(title) ?? '无标题',
                snippet: null,
                updatedAt: null,
                icon: LucideIcons.fileText,
                group: WorkspaceSearchGroup.recent,
              ),
        ];
      });
    } on Exception {
      // Recent activity can fail independently of search.
    }
  }

  void cancelPendingRequest() {
    _debounce?.cancel();
    _request?.cancel();
  }

  void reset(
    String query, {
    String? scope,
    String? tag,
    String? rootDocumentId,
    int? updatedWithinDays,
  }) {
    cancelPendingRequest();
    if (tag?.isNotEmpty == true || rootDocumentId?.isNotEmpty == true) {
      _scope = 'documents';
    } else {
      _scope = scope ?? _scope;
    }
    _tag = _scope == 'documents' ? tag ?? _tag : '';
    _rootDocumentId = _scope == 'documents'
        ? rootDocumentId ?? _rootDocumentId
        : '';
    _updatedWithinDays = updatedWithinDays ?? _updatedWithinDays;
    _request = null;
    final generation = ++_generation;
    _update(() {
      _query = query;
      _dateFloor = _updatedWithinDays == 0 ? null : _updatedAfter();
      _loading = query.isNotEmpty;
      _error = null;
      _cursor = null;
      _results = const [];
    });
    if (query.isNotEmpty) {
      _debounce = Timer(
        const Duration(milliseconds: 180),
        () => _search(generation, query),
      );
    }
  }

  Future<void> _search(int generation, String query, {String? cursor}) async {
    final request = CancelToken();
    _request = request;
    try {
      final page = await currentApi().get(
        '/api/v1/search',
        query: {
          'q': query,
          'scope': _scope,
          'cursor': ?cursor,
          if (_tag.isNotEmpty) 'tag': _tag,
          if (_rootDocumentId.isNotEmpty) 'rootDocumentId': _rootDocumentId,
          'updatedAfter': ?_dateFloor,
        },
        cancelToken: request,
      );
      if (_disposed || generation != _generation || request.isCancelled) return;
      if (page is! Map || page['items'] is! List) {
        throw const FormatException('无效的搜索结果。');
      }
      final results = (page['items'] as List)
          .whereType<Map>()
          .map(_fromApi)
          .nonNulls;
      _update(() {
        final seen = _results
            .map((item) => (item.choice.kind, item.choice.id))
            .toSet();
        _results = [
          ..._results,
          for (final item in results)
            if (seen.add((item.choice.kind, item.choice.id))) item,
        ];
        final next = page['nextCursor'];
        _cursor = next is String && next.isNotEmpty && next != cursor
            ? next
            : null;
        _loading = false;
        _error = null;
      });
    } on Exception {
      if (_disposed || generation != _generation || request.isCancelled) return;
      _update(() {
        _loading = false;
        _error = '搜索失败，请重试。';
      });
    }
  }

  String _updatedAfter() {
    final today = DateTime.now();
    return DateTime(
      today.year,
      today.month,
      today.day - _updatedWithinDays + 1,
    ).toUtc().toIso8601String();
  }

  Future<void> loadFilterOptions() async {
    if (_loadingFilters || _loadedFilters) return;
    _update(() {
      _loadingFilters = true;
      _filterOptionsUnavailable = false;
    });
    try {
      final api = currentApi();
      final values = await Future.wait([
        api.get('/api/v1/tags', query: {'limit': 100}),
        loadTree() ?? api.get('/api/v1/document-tree'),
      ]);
      if (_disposed) return;
      final tagRows = values.first;
      final tree = values.last;
      if (tagRows is! List || tree is! List) {
        throw const FormatException('无效的筛选选项。');
      }
      final names = <String>{
        for (final row in tagRows)
          if (row case {'name': final String name} when name.isNotEmpty) name,
      };
      _update(() {
        _tags = names.toList();
        _rootTitles = {
          for (final row in tree)
            if (row case {'id': final String id, 'title': final String title})
              id: title.isEmpty ? '无标题' : title,
        };
        _loadedFilters = true;
      });
    } on Exception {
      if (!_disposed) _update(() => _filterOptionsUnavailable = true);
    } finally {
      if (!_disposed) _update(() => _loadingFilters = false);
    }
  }

  WorkspaceSearchEntry? _fromApi(Map item) {
    final kind = item['type'];
    if (kind != 'document' && kind != 'capture') return null;
    final id = item[kind == 'document' ? 'documentId' : 'captureId'];
    if (id is! String || id.isEmpty) return null;
    final title = item['title'];
    final snippet = item['snippet'];
    final block = item['sourceBlockId'];
    final updatedAt = item['updatedAt'];
    final sourceUrl = item['sourceUrl'];
    return (
      choice: (
        kind: kind as String,
        id: id,
        blockId: block is String ? block : null,
      ),
      label: kbNonEmptyString(title) ?? '无标题',
      snippet: snippet is String && snippet.isNotEmpty
          ? snippet
          : kind == 'capture' && sourceUrl is String
          ? sourceUrl
          : null,
      updatedAt: updatedAt is String
          ? DateTime.tryParse(updatedAt)?.toLocal()
          : null,
      icon: kind == 'capture' ? LucideIcons.inbox : LucideIcons.fileText,
      group: WorkspaceSearchGroup.results,
    );
  }

  void loadMore() {
    if (_loading) return;
    _update(() => _loading = true);
    unawaited(_search(_generation, _query, cursor: _cursor));
  }

  void _update(void Function() change) {
    change();
    notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    cancelPendingRequest();
    super.dispose();
  }
}
