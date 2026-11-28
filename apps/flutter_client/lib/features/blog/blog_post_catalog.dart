import 'dart:async';

import 'package:flutter/widgets.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import 'blog_api.dart';

class BlogPostCatalog extends ChangeNotifier {
  BlogPostCatalog(this._api) {
    query.addListener(_queueSearch);
  }

  BlogApi _api;
  static const _pageSize = 20;
  static const statusLabels = {
    BlogPostStatus.all: '全部状态',
    BlogPostStatus.unpublished: '草稿',
    BlogPostStatus.published: '已发布',
    BlogPostStatus.withdrawn: '已撤回',
  };

  final query = TextEditingController();
  final statusController = ShadSelectController<BlogPostStatus>(
    initialValue: {BlogPostStatus.all},
  );
  final List<Map> _posts = [];
  BlogPostStatus _status = BlogPostStatus.all;
  String _submittedQuery = '';
  bool _queryTooLong = false;
  Timer? _searchDelay;
  int _request = 0;
  bool _loading = false;
  String? _error;
  int _page = 1;
  int _total = 0;

  Iterable<Map> get posts => _posts;
  BlogPostStatus get status => _status;
  bool get loading => _loading;
  bool get queryTooLong => _queryTooLong;
  String? get error => _error;
  int get page => _page;
  int get total => _total;
  bool get hasPreviousPage => !loading && page > 1;
  bool get hasNextPage => !loading && page * _pageSize < total;

  void replaceApi(BlogApi api, {required bool resetFilters}) {
    _api = api;
    _request++;
    if (resetFilters) {
      _searchDelay?.cancel();
      _submittedQuery = '';
      query.clear();
      _status = BlogPostStatus.all;
      statusController.value = {BlogPostStatus.all};
      _page = 1;
    }
  }

  Future<void> reload() async {
    final api = _api;
    final ticket = ++_request;
    final targetPage = _page;
    bool current() => ticket == _request;
    _loading = true;
    _error = null;
    notifyListeners();
    try {
      final result = await api.posts(
        query: _submittedQuery,
        status: _status,
        page: targetPage,
        pageSize: _pageSize,
      );
      if (!current()) return;
      final count = result['total'] as int;
      final lastPage = ((count + _pageSize - 1) ~/ _pageSize).clamp(
        1,
        targetPage,
      );
      if (lastPage < targetPage) {
        _page = lastPage;
        await reload();
        return;
      }
      _posts
        ..clear()
        ..addAll((result['items'] as List).whereType<Map>());
      _total = count;
    } catch (_) {
      if (current()) _error = '无法读取文章，请重试。';
    } finally {
      if (current()) {
        _loading = false;
        notifyListeners();
      }
    }
  }

  bool get _searchComposing {
    final range = query.value.composing;
    return range.isValid && !range.isCollapsed;
  }

  void _queueSearch() {
    _searchDelay?.cancel();
    if (_searchComposing) return;
    final text = query.text.trim();
    final tooLong = text.length > 100;
    if (_queryTooLong != tooLong) {
      _queryTooLong = tooLong;
      notifyListeners();
    }
    if (tooLong || text == _submittedQuery) return;
    _searchDelay = Timer(const Duration(milliseconds: 220), search);
  }

  void search() {
    _searchDelay?.cancel();
    if (_searchComposing || _queryTooLong) return;
    _submittedQuery = query.text.trim();
    _page = 1;
    unawaited(reload());
  }

  void selectStatus(BlogPostStatus? status) {
    if (status == null || status == _status) return;
    _status = status;
    _page = 1;
    unawaited(reload());
  }

  void previousPage() {
    if (!hasPreviousPage) return;
    _page--;
    unawaited(reload());
  }

  void nextPage() {
    if (!hasNextPage) return;
    _page++;
    unawaited(reload());
  }

  @override
  void dispose() {
    _request++;
    _searchDelay?.cancel();
    statusController.dispose();
    query.dispose();
    super.dispose();
  }
}
