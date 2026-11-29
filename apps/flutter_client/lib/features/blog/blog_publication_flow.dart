import 'blog_api.dart';
import 'blog_pending_writes.dart';
import 'blog_publication.dart';

/// Owns the publication request until Java confirms or rejects it.
class BlogPublicationFlow {
  BlogPublicationFlow({
    required this._api,
    required this._isPublished,
    required this._onPostWithdrawn,
    required this._onSiteRefreshed,
    required this._refreshCatalog,
    required this._refreshPost,
    required this._onError,
    required this._onPublished,
  });

  final BlogApi Function() _api;
  final bool Function(bool isSite) _isPublished;
  final void Function(String postId, Map<String, dynamic> receipt)
  _onPostWithdrawn;
  final void Function(Map<String, dynamic>? site) _onSiteRefreshed;
  final Future<void> Function() _refreshCatalog;
  final Future<void> Function() _refreshPost;
  final void Function(String message) _onError;
  final Future<void> Function(
    Map<String, dynamic> receipt, {
    required bool isSite,
    required bool isUpdate,
  })
  _onPublished;

  BlogPublicationOperation? _pending;
  bool _submitting = false, _disposed = false;

  bool get hasPending => _pending != null;

  Future<void> submit(BlogPublicationOperation operation) async {
    if (_disposed || _submitting || hasPending) return;
    _pending = operation;
    await retry();
  }

  Future<void> retry() async {
    final operation = _pending;
    if (_disposed || _submitting || operation == null) return;
    _submitting = true;
    try {
      await _perform(operation);
    } finally {
      _submitting = false;
    }
  }

  Future<void> _perform(BlogPublicationOperation operation) async {
    final request = _api();
    bool current() => !_disposed && identical(_api(), request);
    Map<String, dynamic>? publication;
    final isSite = operation is BlogPublish && operation.isSite;
    final isUpdate = _isPublished(isSite);
    try {
      switch (operation) {
        case BlogPublish():
          publication = await operation.submit(request);
        case BlogWithdrawSite():
          await operation.submit(request);
        case BlogWithdrawPost(:final postId):
          final receipt = await operation.submit(request);
          if (current()) _onPostWithdrawn(postId, receipt);
      }
      if (!current()) return;
      _pending = null;
      final refreshedSite = await request.site();
      if (!current()) return;
      _onSiteRefreshed(refreshedSite);
      await _refreshCatalog();
      if (current() && publication != null && !isSite) await _refreshPost();
    } catch (failure) {
      if (!current()) return;
      final completed = !hasPending;
      final definite = isDefinitiveBlogWriteFailure(failure);
      if (definite) _pending = null;
      _onError(
        completed
            ? '操作已完成，但刷新状态失败：$failure'
            : definite
            ? '操作被拒绝，请重新加载后检查：$failure'
            : '操作未确认，请使用原操作重试：$failure',
      );
    }
    if (current() && publication != null) {
      await _onPublished(publication, isSite: isSite, isUpdate: isUpdate);
    }
  }

  void reset() => _pending = null;

  void dispose() {
    _disposed = true;
    reset();
  }
}
