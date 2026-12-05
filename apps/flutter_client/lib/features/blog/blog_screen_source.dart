part of 'blog_screen.dart';

extension _BlogScreenSource on BlogScreenState {
  Future<void> _loadSource(String id) async {
    final request = _service;
    final token = ++_sourceRequest;
    bool current() => mounted && request == _service && token == _sourceRequest;
    _setState(() {
      _cancelSuggestion();
      _sourceId = id;
      _postChangedInEditor = false;
      _source = null;
      _sourceText = '';
      _coverError = null;
      _localCover = null;
      _post = null;
      _sourceFailure = null;
    });
    try {
      final (value, doc) = await (
        request.source(id),
        request.document(id),
      ).wait;
      if (!current()) return;
      if (doc['revision'] != value['sourceRevision']) {
        throw const ApiException(message: '源文档已更新，请重新读取。');
      }
      final editor = (doc['content'] as Map)['editor'];
      final attachments = collectPublishableAttachments(editor);
      final text = blogDocumentText(editor).trim();
      _setState(() {
        _sourceText = text;
        _source = value;
        _post = value['post'] == null
            ? null
            : Map<String, dynamic>.from(value['post'] as Map);
        _postDraft.load(value, attachments, sourceText: text);
      });
      if (_post == null && text.isNotEmpty) unawaited(_suggestMetadata());
    } catch (failure) {
      if (current()) _setState(() => _sourceFailure = '读取文章资料失败：$failure');
    }
  }

  void _cancelSuggestion() {
    _suggestionRequest?.cancel();
    _suggestionRequest = null;
    _suggestionNotice = null;
  }

  Future<void> _suggestMetadata() async {
    if (_suggestionRequest != null || _sourceText.isEmpty || !_editable) return;
    final service = _service;
    final request = CancelToken();
    final original = _postDraft.snapshotMetadataFields();
    bool current() => mounted && identical(_suggestionRequest, request);
    _setState(() {
      _suggestionRequest = request;
      _suggestionNotice = null;
    });
    try {
      final suggested = await service.suggestMetadata(
        _source?['sourceTitle'] as String? ?? '',
        _sourceText,
        cancelToken: request,
      );
      if (!current()) return;
      final tags = await service.suggestionTags(
        suggested.tags,
        cancelToken: request,
      );
      if (!current()) return;
      _setState(() {
        if (_postDraft.applyMetadataSuggestion(
          suggested,
          original,
          fixedSlug: _post?['fixedSlug'] != null,
          knownTags: tags,
        )) {
          _postDraft.dirty = true;
        }
      });
    } catch (_) {
      if (current()) {
        _setState(() => _suggestionNotice = 'AI 整理暂时不可用，可手动填写或重试。');
      }
    } finally {
      if (current()) _setState(() => _suggestionRequest = null);
    }
  }

  Future<void> _openDocument(String id) async {
    if (await canLeave() && mounted) {
      _cancelSuggestion();
      widget.onOpenDocument?.call(id);
    }
  }

  Future<bool> _closePostEditorImpl() async {
    final id = _sourceId;
    if (id == null) return false;
    if (widget.documentId != null) {
      await _openDocument(id);
      return true;
    }
    if (!await canLeave(postOnly: true) || !mounted) return true;
    final shouldReloadCatalog = _postChangedInEditor;
    _setState(() {
      ++_sourceRequest;
      _cancelSuggestion();
      _sourceId = null;
      _source = null;
      _post = null;
      _sourceFailure = null;
      _postDraft.dirty = false;
      _postChangedInEditor = false;
      _pendingDraft = null;
      _pendingUpload = null;
      _publication.reset();
      _error = null;
    });
    if (shouldReloadCatalog) {
      await _catalog.reload();
    }
    return true;
  }

  Widget _buildPostEditor(String id) {
    if (_sourceFailure case final message?) {
      return KbEmptyState(
        title: '无法打开文章资料',
        description: message,
        action: ShadButton.outline(
          onPressed: () => _loadSource(id),
          child: const Text('重试'),
        ),
      );
    }
    if (_source == null || _loading) {
      return const KbDetailLoading(label: '正在读取文章资料…');
    }
    final published = _publishedPostPath(_post);
    return BlogPostEditor(
      key: ValueKey(id),
      post: _post,
      draft: _postDraft,
      editable: _editable,
      suggesting: _suggestionRequest != null,
      onSuggest: _sourceText.isEmpty || _suggestionRequest != null
          ? null
          : _suggestMetadata,
      suggestionNotice: [
        if (_sourceText.length > blogMetadataTextLimit) '长文取开头、中段和结尾整理。',
        ?_suggestionNotice,
      ].join(' ').trim(),
      publicActions: published == null
          ? null
          : _publicActions(published, isSite: false),
      onOpenDocument: widget.documentId == null && widget.onOpenDocument != null
          ? () => _openDocument(id)
          : null,
      onWithdraw: (article) => _withdraw(article: article),
      onPreview: () => _preview(false),
      onSave: _savePost,
      onDraftChanged: () => _mark(false),
      onSelectTag: _selectExistingTag,
      onAddTag: _addTag,
      cover: BlogPostCover(
        api: widget.api,
        assetId: _postDraft.coverAssetId,
        localBytes: _localCover?.id == _postDraft.coverAssetId
            ? _localCover?.bytes
            : null,
        editable: _editable,
        busy: _imageRequest != null,
        error: _coverError,
        onImport: (read) => _importImage(isSite: false, read: read),
        onRetry: _pendingUpload?.isSite == false ? _retryUpload : null,
        onDiscardUpload: () {
          if (_busy || _pendingUpload?.isSite != false) return;
          _setState(() {
            _pendingUpload = null;
            _coverError = null;
          });
        },
        onRemove: () {
          if (!_editable) return;
          _setState(() {
            _postDraft.coverAssetId = null;
            _localCover = null;
            _coverError = null;
            _postDraft.dirty = true;
          });
        },
      ),
    );
  }
}
