part of 'blog_screen.dart';

extension _BlogScreenActions on BlogScreenState {
  Future<bool> _confirm(String prompt, {bool destructive = false}) =>
      showBlogConfirmDialog(context, prompt, destructive: destructive);

  Future<void> _editAbout() async {
    if (_busy || _aboutEditorOpen || _hasPending) {
      return;
    }
    final current = _siteDraft.about ?? BlogSiteDraft.emptyAbout();
    final currentEditor = extractEditorMap(current);
    if (currentEditor == null) {
      _setState(() => _error = '此 About 正文版本不受支持，原内容已保留。');
      return;
    }
    _setState(() => _aboutEditorOpen = true);
    try {
      final editor = await showKbDialog<Map<String, dynamic>>(
        context: context,
        barrierDismissible: false,
        containsPlatformView: true,
        builder: (context) => BlogAboutEditor(content: currentEditor),
      );
      if (editor != null && mounted) {
        _setState(() {
          _siteDraft.about = wrapDocumentContent(editor);
          _siteDraft.dirty = true;
        });
      }
    } finally {
      if (mounted) _setState(() => _aboutEditorOpen = false);
    }
  }

  Future<void> _saveSite() async {
    if (!await _confirm('保存站点资料草稿？此操作不会公开站点。')) return;
    await _run(() async {
      _pendingDraft = BlogDraftWrite(
        isSite: true,
        baseRevision: _site?['revision'] as int? ?? 0,
        value: _siteDraft.payload(_site),
      );
      await _submitDraft();
    });
  }

  Future<void> _savePost() async {
    if (_sourceId == null) return;
    if (_postDraft.validationError case final message?) {
      _setState(() => _error = message);
      return;
    }
    _setState(_cancelSuggestion);
    if (!await _confirm('保存此文章的发布资料草稿？') || !mounted) return;
    await _run(_writePostDraft);
  }

  Future<void> _writePostDraft() async {
    _pendingDraft = BlogDraftWrite(
      isSite: false,
      baseRevision: _post?['revision'] as int? ?? 0,
      value: _postDraft.payload(_post),
    );
    await _submitDraft();
  }

  void _acceptDraft(Map<String, dynamic> saved, {required bool isSite}) {
    if (isSite) {
      _site = saved;
      _siteDraft.dirty = false;
    } else {
      _post = saved;
      _postDraft.dirty = false;
      _postChangedInEditor = true;
    }
    _pendingDraft = null;
  }

  Future<void> _submitDraft() async {
    final draft = _pendingDraft!;
    try {
      final saved = await draft.submit(_service, sourceId: _sourceId);
      if (mounted && identical(draft, _pendingDraft)) {
        _setState(() => _acceptDraft(saved, isSite: draft.isSite));
      }
    } catch (e) {
      if (identical(draft, _pendingDraft) && isDefinitiveBlogWriteFailure(e)) {
        _pendingDraft = null;
      }
      rethrow;
    }
  }

  Future<void> _retryDraft() async {
    final draft = _pendingDraft;
    if (draft == null || _busy) return;
    _setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final (resolution, remote) = await draft.reconcile(
        _service,
        sourceId: _sourceId,
      );
      switch (resolution) {
        case DraftReconciliation.confirmed:
          if (remote != null && mounted) {
            _setState(() => _acceptDraft(remote, isSite: draft.isSite));
          }
        case DraftReconciliation.retry:
          await _submitDraft();
        case DraftReconciliation.conflict:
          if (mounted) {
            _setState(() => _error = '服务器草稿已变化，无法自动核对。请保留本窗口输入，重新加载前确认服务器状态。');
          }
      }
    } catch (e) {
      if (mounted) _setState(() => _error = '草稿结果仍未确认：$e');
    } finally {
      if (mounted) _setState(() => _busy = false);
    }
  }

  Future<void> _importImage({
    required bool isSite,
    Future<BlogImageUpload?> Function()? read,
  }) async {
    if (_busy || (read == null ? _pendingUpload == null : !_editable)) return;
    final request = Object();
    final generation = _sourceRequest;
    bool current() =>
        mounted &&
        identical(_imageRequest, request) &&
        generation == _sourceRequest;
    _setState(() {
      _busy = true;
      _imageRequest = request;
      if (isSite) {
        _error = null;
      } else {
        _coverError = null;
      }
    });
    try {
      final upload = read == null ? _pendingUpload : await read();
      if (!current() || upload == null) return;
      _pendingUpload = upload;
      final assetId = await upload.submit(AssetService(widget.api));
      if (!current()) return;
      _setState(() {
        if (isSite) {
          _siteDraft.avatarAssetId = assetId;
          _siteDraft.dirty = true;
        } else {
          AgentAssetMemoryCache.forApi(widget.api).put(assetId, upload.bytes);
          _postDraft.coverAssetId = assetId;
          _localCover = (id: assetId, bytes: upload.bytes);
          _postDraft.dirty = true;
        }
        _pendingUpload = null;
      });
    } catch (failure) {
      if (!current()) return;
      _setState(() {
        if (isSite) {
          _error = _pendingUpload == null
              ? '无法读取图片：$failure'
              : '图片上传未完成，可使用同一操作重试：$failure';
        } else {
          final reason = switch (failure) {
            FormatException(:final message) => message,
            PlatformException(:final message) => message ?? '无法读取所选图片。',
            ApiException(:final message) => message,
            _ => '无法读取所选图片，请重新选择。',
          };
          if (isDefinitiveBlogWriteFailure(failure)) _pendingUpload = null;
          _coverError = _pendingUpload != null ? '上传结果未确认。$reason' : reason;
        }
      });
    } finally {
      if (mounted && identical(_imageRequest, request)) {
        _setState(() {
          _busy = false;
          _imageRequest = null;
        });
      }
    }
  }

  void _retryUpload() {
    if (_pendingUpload case final upload?) {
      _importImage(isSite: upload.isSite);
    }
  }

  Future<void> _addSiteLink() async {
    if (_siteDraft.links.length >= 10) {
      _setState(() => _error = '最多添加 10 个站点链接。');
      return;
    }
    final result = await showBlogSiteLinkDialog(context);
    if (result != null && mounted) {
      _setState(() {
        _siteDraft.links.add(result);
        _siteDraft.dirty = true;
      });
    }
  }

  Future<void> _selectExistingTag() async {
    if (_postDraft.tags.length >= 20) {
      _setState(() => _error = '最多添加 20 个标签。');
      return;
    }
    _setState(() {
      _busy = true;
      _error = null;
    });
    final service = _service;
    final sourceId = _sourceId;
    bool current() => mounted && _service == service && _sourceId == sourceId;
    try {
      final selected = await showExistingBlogTagDialog(context, () async {
        if (!current()) throw StateError('当前文章已变化。');
        final tags = await service.tags('');
        if (!current()) throw StateError('当前文章已变化。');
        return tags
            .whereType<Map>()
            .where(
              (tag) =>
                  tag['name'] is String &&
                  tag['slug'] is String &&
                  !_postDraft.tags.any((item) => item['slug'] == tag['slug']),
            )
            .toList();
      });
      if (selected != null && current()) {
        _setState(() {
          _postDraft.tags.add(selected);
          _postDraft.dirty = true;
        });
      }
    } catch (e) {
      if (mounted) _setState(() => _error = '无法查询已有标签：$e');
    } finally {
      if (mounted) _setState(() => _busy = false);
    }
  }

  Future<void> _addTag() async {
    if (_postDraft.tags.length >= 20) {
      _setState(() => _error = '最多添加 20 个标签。');
      return;
    }
    final service = _service;
    final sourceId = _sourceId;
    bool current() => mounted && _service == service && _sourceId == sourceId;
    final selected = await showNewBlogTagDialog(context, (name, slug) async {
      if (!current()) throw const FormatException('当前文章已变化。');
      if (name.isEmpty || name.runes.length > 50) {
        throw const FormatException('标签名称须为 1 至 50 个字符。');
      }
      final known = await service.tags(name);
      if (!current()) throw const FormatException('当前文章已变化。');
      final match = known
          .whereType<Map>()
          .where((tag) => '${tag['name']}'.toLowerCase() == name.toLowerCase())
          .firstOrNull;
      final item = match == null
          ? {'name': name, 'slug': slug}
          : {'name': '${match['name']}', 'slug': '${match['slug']}'};
      if (!validBlogSlug(item['slug']!)) {
        throw const FormatException('新标签需要有效的网址标识。');
      }
      if (_postDraft.tags.any(
        (tag) =>
            tag['slug'] == item['slug'] ||
            '${tag['name']}'.toLowerCase() == item['name']!.toLowerCase(),
      )) {
        throw const FormatException('这个标签已添加。');
      }
      return item;
    });
    if (selected != null && current()) {
      _setState(() {
        _postDraft.tags.add(selected);
        _postDraft.dirty = true;
      });
    }
  }

  Future<void> _preview(bool isSite) async {
    if (isSite && _siteDraft.dirty) {
      _setState(() => _error = '请先保存当前资料草稿。');
      return;
    }
    if ((!isSite ? _postDraft.validationError : null) case final message?) {
      _setState(() => _error = message);
      return;
    }
    await _run(() async {
      final request = _service;
      if (!isSite) {
        _cancelSuggestion();
        if (_post == null || _postDraft.dirty) await _writePostDraft();
        if (!mounted || _service != request) return;
      }
      final currentSite = _site;
      final currentPost = _post;
      final sourceRevision = _source?['sourceRevision'] as int?;
      final prepared = await showBlogPublicationPreviewDialog(
        context,
        isSite: isSite,
        load: (dialogContext) async {
          final preview = isSite
              ? await request.previewSite(currentSite!['revision'] as int)
              : await request.previewPost(
                  currentPost!['id'] as String,
                  currentPost['revision'] as int,
                  sourceRevision!,
                );
          if (!dialogContext.mounted ||
              !mounted ||
              _service != request ||
              ModalRoute.of(dialogContext)?.isActive != true) {
            throw StateError('预览已关闭');
          }
          return prepareBlogPublicationPreview(
            request,
            preview,
            isSite: isSite,
            site: currentSite,
            post: currentPost,
          );
        },
      );
      if (prepared == null || !mounted || _service != request) return;
      await _publication.submit(
        BlogPublish(previewId: prepared.id, isSite: prepared.isSite),
      );
    });
  }

  Future<void> _withdraw({Map? article}) async {
    final request = _service;
    final revision = (article ?? _site)?['revision'];
    final articleId = article?['id'];
    if (revision is! int || (article != null && articleId is! String)) return;
    final prompt = article == null
        ? '撤回公开站点？'
        : '撤回《${article['metadata']['title']}》？';
    if (!await _confirm(prompt, destructive: true) ||
        !mounted ||
        request != _service) {
      return;
    }
    await _run(() async {
      await _publication.submit(
        article == null
            ? BlogWithdrawSite(revision)
            : BlogWithdrawPost(articleId as String, revision),
      );
    });
  }

  Widget _publicActions(String path, {required bool isSite}) =>
      BlogPublicActions(
        isSite: isSite,
        onOpen: () => _usePublicLink(path, copy: false),
        onCopy: () => _usePublicLink(path, copy: true),
      );

  Future<void> _usePublicLink(String path, {required bool copy}) async {
    final request = _service;
    try {
      final url = await request.publicUrl(path);
      if (!mounted || request != _service) return;
      if (copy) {
        await Clipboard.setData(ClipboardData(text: url.toString()));
      } else if (!await launchUrl(url, mode: LaunchMode.externalApplication)) {
        throw const FormatException('浏览器未能打开链接。');
      }
      if (copy && mounted && request == _service) {
        showKbToast(context, '链接已复制', tone: KbStatusTone.success);
      }
    } catch (_) {
      if (mounted && request == _service) {
        showKbToast(
          context,
          copy ? '无法复制公开地址，请重试。' : '无法打开公开页面，请重试。',
          tone: KbStatusTone.danger,
        );
      }
    }
  }

  Future<void> _showPublicationResult(
    Map<String, dynamic> receipt, {
    required bool isSite,
    required bool isUpdate,
  }) async {
    final value = receipt['url'];
    final path = value is String ? value : null;
    final url = path == null ? null : _service.publicUrl(path);
    await showBlogPublicationResultDialog(
      context,
      isSite: isSite,
      isUpdate: isUpdate,
      path: path,
      url: url,
      publicActionsBuilder: (publicPath) =>
          _publicActions(publicPath, isSite: isSite),
    );
  }

  Future<void> _retry() async {
    if (_busy || !_publication.hasPending) return;
    _setState(() => _busy = true);
    try {
      await _publication.retry();
    } finally {
      if (mounted) _setState(() => _busy = false);
    }
  }
}
