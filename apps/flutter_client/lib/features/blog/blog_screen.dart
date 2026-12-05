import 'dart:async';
import 'dart:typed_data';

import 'package:dio/dio.dart' show CancelToken;
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart'
    show Clipboard, ClipboardData, PlatformException;
import 'package:shadcn_ui/shadcn_ui.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../app/responsive_layout.dart';
import '../../app/workspace_shell.dart';
import '../../data/api_client.dart';
import '../../data/asset_service.dart';
import '../../platform/window_chrome.dart';
import '../../ui/core/ui_core.dart';
import '../agent/agent_workspace_cache.dart';
import '../documents/document_content.dart';
import 'blog_about_editor.dart';
import 'blog_api.dart';
import 'blog_drafts.dart';
import 'blog_editor_dialogs.dart';
import 'blog_metadata.dart';
import 'blog_pending_writes.dart';
import 'blog_post_catalog.dart';
import 'blog_post_editor.dart';
import 'blog_post_cover.dart';
import 'blog_post_pane.dart';
import 'blog_preview_dialog.dart';
import 'blog_publication.dart';
import 'blog_publication_flow.dart';
import 'blog_site_pane.dart';
import 'blog_tag_manager.dart';

class BlogScreen extends StatefulWidget {
  const BlogScreen({
    super.key,
    required this.api,
    this.documentId,
    this.onOpenDocument,
  });
  final ApiClient api;
  final String? documentId;
  final void Function(String)? onOpenDocument;
  @override
  BlogScreenState createState() => BlogScreenState();
}

class BlogScreenState extends State<BlogScreen> {
  late BlogApi _service;
  late final BlogPostCatalog _catalog;
  late int _activeTab = widget.documentId == null ? 0 : 1;
  Map<String, dynamic>? _site;
  Map<String, dynamic>? _post;
  Map<String, dynamic>? _source;
  late String? _sourceId = widget.documentId;
  int _sourceRequest = 0;
  String? _sourceFailure;
  String _sourceText = '';
  CancelToken? _suggestionRequest;
  String? _suggestionNotice;
  final _siteDraft = BlogSiteDraft();
  final _postDraft = BlogPostDraft();
  late final _publication = BlogPublicationFlow(
    api: () => _service,
    isPublished: (isSite) =>
        (isSite ? _site : _post)?['currentVersionId'] != null,
    onPostWithdrawn: (id, receipt) {
      if (_post?['id'] == id) {
        _post = {
          ..._post!,
          'currentVersionId': null,
          'revision': receipt['revision'],
        };
      }
    },
    onSiteRefreshed: (site) => setState(() {
      _site = site;
      _error = null;
    }),
    refreshCatalog: () async {
      if (widget.documentId == null) await _catalog.reload();
    },
    refreshPost: () async {
      if (_sourceId case final id? when !_postDraft.dirty) {
        await _loadSource(id);
      }
    },
    onError: (message) => setState(() => _error = message),
    onPublished: _showPublicationResult,
  );
  BlogDraftWrite? _pendingDraft;
  BlogImageUpload? _pendingUpload;
  Object? _imageRequest;
  String? _coverError;
  ({String id, Uint8List bytes})? _localCover;
  bool _aboutEditorOpen = false;
  bool _tagNeedsRefresh = false;
  bool _postChangedInEditor = false;
  bool _busy = false;
  bool _loading = true;
  String? _error;

  bool get _dirty => _siteDraft.dirty || _postDraft.dirty;
  bool get _hasPending =>
      _publication.hasPending ||
      _pendingDraft != null ||
      _pendingUpload != null;
  bool get _editable => !_busy && !_hasPending && !_tagNeedsRefresh;

  String? get _publishedSitePath {
    final key = (_site?['draft'] as Map?)?['siteKey'];
    return _site?['currentVersionId'] != null &&
            key is String &&
            validBlogSlug(key)
        ? '/blog/$key'
        : null;
  }

  String? _publishedPostPath(Map? article) {
    final parent = _publishedSitePath;
    final slug = article?['fixedSlug'];
    return parent != null &&
            article?['currentVersionId'] != null &&
            slug is String &&
            validBlogSlug(slug)
        ? '$parent/$slug'
        : null;
  }

  @override
  void initState() {
    super.initState();
    _service = BlogApi(widget.api);
    _catalog = BlogPostCatalog(_service);
    _load();
  }

  @override
  void didUpdateWidget(covariant BlogScreen oldWidget) {
    super.didUpdateWidget(oldWidget);
    final apiChanged = oldWidget.api != widget.api;
    final sourceChanged = oldWidget.documentId != widget.documentId;
    if (!apiChanged && !sourceChanged) return;
    _publication.reset();
    _pendingDraft = null;
    _pendingUpload = null;
    if (_imageRequest != null) {
      _imageRequest = null;
      _busy = false;
    }
    _postDraft.dirty = false;
    _siteDraft.dirty = false;
    _postChangedInEditor = false;
    _sourceId = widget.documentId;
    if (sourceChanged && widget.documentId != null) _activeTab = 1;
    _service = BlogApi(widget.api);
    _catalog.replaceApi(_service, resetFilters: apiChanged);
    _load();
  }

  Future<void> _load() async {
    final request = _service;
    setState(() {
      _sourceRequest++;
      _cancelSuggestion();
      _source = null;
      _post = null;
      _sourceFailure = null;
      _loading = true;
      _error = null;
    });
    final id = _sourceId;
    try {
      final values = await (
        request.site(),
        id == null ? _catalog.reload() : _loadSource(id),
      ).wait;
      if (!mounted || _service != request) return;
      _site = values.$1;
      _siteDraft.load(_site);
    } catch (e) {
      if (mounted && _service == request) _error = '加载博客失败：$e';
    } finally {
      if (mounted && _service == request) setState(() => _loading = false);
    }
  }

  Future<void> _loadSource(String id) async {
    final request = _service;
    final token = ++_sourceRequest;
    bool current() => mounted && request == _service && token == _sourceRequest;
    setState(() {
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
      setState(() {
        _sourceText = text;
        _source = value;
        _post = value['post'] == null
            ? null
            : Map<String, dynamic>.from(value['post'] as Map);
        _postDraft.load(value, attachments, sourceText: text);
      });
      if (_post == null && text.isNotEmpty) unawaited(_suggestMetadata());
    } catch (failure) {
      if (current()) setState(() => _sourceFailure = '读取文章资料失败：$failure');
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
    setState(() {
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
      setState(() {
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
      if (current()) setState(() => _suggestionNotice = 'AI 整理暂时不可用，可手动填写或重试。');
    } finally {
      if (current()) setState(() => _suggestionRequest = null);
    }
  }

  Future<void> _openDocument(String id) async {
    if (await canLeave() && mounted) {
      _cancelSuggestion();
      widget.onOpenDocument?.call(id);
    }
  }

  /// Returns whether the article editor handled the workspace back action.
  Future<bool> closePostEditor() async {
    final id = _sourceId;
    if (id == null) return false;
    if (widget.documentId != null) {
      await _openDocument(id);
      return true;
    }
    if (!await canLeave(postOnly: true) || !mounted) return true;
    final shouldReloadCatalog = _postChangedInEditor;
    setState(() {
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

  Future<bool> canLeave({bool postOnly = false}) async {
    if (_busy || _aboutEditorOpen) return false;
    if (!(postOnly ? _postDraft.dirty : _dirty) &&
        !_tagNeedsRefresh &&
        !_hasPending) {
      return true;
    }
    final hasUncertain = _hasPending || _tagNeedsRefresh;
    return await showKbDialog<bool>(
          context: context,
          builder: (dialogContext) => ensureKbShadTheme(
            dialogContext,
            child: ShadDialog.alert(
              title: Text(_sourceId == null ? '离开博客管理？' : '离开文章发布？'),
              description: Text(
                hasUncertain ? '上次操作结果未知；离开后将失去本窗口的重试标识，请先重试核对。' : '当前表单尚未保存。',
              ),
              actions: <Widget>[
                ShadButton.outline(
                  size: ShadButtonSize.sm,
                  onPressed: () => Navigator.pop(dialogContext, false),
                  child: const Text('返回'),
                ),
                ShadButton.destructive(
                  size: ShadButtonSize.sm,
                  onPressed: () => Navigator.pop(dialogContext, true),
                  child: Text(_hasPending ? '仍然离开' : '放弃修改'),
                ),
              ],
            ),
          ),
        ) ??
        false;
  }

  Future<bool> _confirm(String prompt, {bool destructive = false}) async {
    return await showKbDialog<bool>(
          context: context,
          builder: (dialogContext) => ensureKbShadTheme(
            dialogContext,
            child: ShadDialog.alert(
              title: const Text('确认操作'),
              description: Text(prompt),
              actions: <Widget>[
                ShadButton.outline(
                  size: ShadButtonSize.sm,
                  onPressed: () => Navigator.pop(dialogContext, false),
                  child: const Text('取消'),
                ),
                destructive
                    ? ShadButton.destructive(
                        size: ShadButtonSize.sm,
                        onPressed: () => Navigator.pop(dialogContext, true),
                        child: const Text('确认'),
                      )
                    : ShadButton(
                        size: ShadButtonSize.sm,
                        onPressed: () => Navigator.pop(dialogContext, true),
                        child: const Text('确认'),
                      ),
              ],
            ),
          ),
        ) ??
        false;
  }

  void _mark(bool isSite) {
    setState(() {
      if (isSite) {
        _siteDraft.dirty = true;
      } else {
        _postDraft.dirty = true;
      }
    });
  }

  Future<void> _run(Future<void> Function() action) async {
    if (!_editable) {
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await action();
    } catch (e) {
      if (mounted) setState(() => _error = '$e');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _editAbout() async {
    if (_busy || _aboutEditorOpen || _hasPending) {
      return;
    }
    final current = _siteDraft.about ?? BlogSiteDraft.emptyAbout();
    final currentEditor = extractEditorMap(current);
    if (currentEditor == null) {
      setState(() => _error = '此 About 正文版本不受支持，原内容已保留。');
      return;
    }
    setState(() => _aboutEditorOpen = true);
    try {
      final editor = await showKbDialog<Map<String, dynamic>>(
        context: context,
        barrierDismissible: false,
        containsPlatformView: true,
        builder: (context) => BlogAboutEditor(content: currentEditor),
      );
      if (editor != null && mounted) {
        setState(() {
          _siteDraft.about = wrapDocumentContent(editor);
          _siteDraft.dirty = true;
        });
      }
    } finally {
      if (mounted) setState(() => _aboutEditorOpen = false);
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
      setState(() => _error = message);
      return;
    }
    setState(_cancelSuggestion);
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
        setState(() => _acceptDraft(saved, isSite: draft.isSite));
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
    setState(() {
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
            setState(() => _acceptDraft(remote, isSite: draft.isSite));
          }
        case DraftReconciliation.retry:
          await _submitDraft();
        case DraftReconciliation.conflict:
          if (mounted) {
            setState(() => _error = '服务器草稿已变化，无法自动核对。请保留本窗口输入，重新加载前确认服务器状态。');
          }
      }
    } catch (e) {
      if (mounted) setState(() => _error = '草稿结果仍未确认：$e');
    } finally {
      if (mounted) setState(() => _busy = false);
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
    setState(() {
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
      setState(() {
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
      setState(() {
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
        setState(() {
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
      setState(() => _error = '最多添加 10 个站点链接。');
      return;
    }
    final result = await showBlogSiteLinkDialog(context);
    if (result != null && mounted) {
      setState(() {
        _siteDraft.links.add(result);
        _siteDraft.dirty = true;
      });
    }
  }

  Future<void> _selectExistingTag() async {
    if (_postDraft.tags.length >= 20) {
      setState(() => _error = '最多添加 20 个标签。');
      return;
    }
    setState(() {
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
        setState(() {
          _postDraft.tags.add(selected);
          _postDraft.dirty = true;
        });
      }
    } catch (e) {
      if (mounted) setState(() => _error = '无法查询已有标签：$e');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _addTag() async {
    if (_postDraft.tags.length >= 20) {
      setState(() => _error = '最多添加 20 个标签。');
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
      setState(() {
        _postDraft.tags.add(selected);
        _postDraft.dirty = true;
      });
    }
  }

  Future<void> _preview(bool isSite) async {
    if (isSite && _siteDraft.dirty) {
      setState(() => _error = '请先保存当前资料草稿。');
      return;
    }
    if ((!isSite ? _postDraft.validationError : null) case final message?) {
      setState(() => _error = message);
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
      final prepared = await showDialog<BlogPublicationPreview>(
        context: context,
        barrierColor: context.kb.scrim,
        builder: (dialogContext) => ensureKbShadTheme(
          dialogContext,
          child: KbAsyncView<BlogPublicationPreview>(
            loadingLabel: '正在准备发布预览…',
            errorLabel: '无法准备发布预览',
            load: () async {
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
            pendingFrame: (context, body) => ShadDialog(
              title: Text(isSite ? '站点发布预览' : '文章发布预览'),
              actions: [
                ShadButton.outline(
                  onPressed: () => Navigator.pop(context),
                  child: const Text('取消'),
                ),
              ],
              child: body,
            ),
            builder: (context, result) => BlogPreviewDialog(
              preview: result.rendered,
              warnings: result.warnings,
              isSite: isSite,
              onConfirm: () => Navigator.pop(context, result),
            ),
          ),
        ),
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

  Widget _publicActions(String path, {required bool isSite}) => Wrap(
    spacing: 8,
    runSpacing: 6,
    children: <Widget>[
      ShadButton.outline(
        size: ShadButtonSize.sm,
        onPressed: () => _usePublicLink(path, copy: false),
        leading: const Icon(LucideIcons.externalLink, size: 13),
        child: Text(isSite ? '访问博客' : '查看博客页面'),
      ),
      ShadButton.outline(
        size: ShadButtonSize.sm,
        onPressed: () => _usePublicLink(path, copy: true),
        leading: const Icon(LucideIcons.copy, size: 13),
        child: Text(isSite ? '复制博客地址' : '复制文章链接'),
      ),
    ],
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
    final kb = context.kb;
    await showKbDialog<void>(
      context: context,
      builder: (dialogContext) => ensureKbShadTheme(
        dialogContext,
        child: ShadDialog(
          constraints: const BoxConstraints(maxWidth: 460),
          title: Row(
            children: <Widget>[
              Icon(LucideIcons.circleCheck, size: 18, color: kb.success),
              const SizedBox(width: 8),
              Text(
                isSite
                    ? '站点已发布'
                    : isUpdate
                    ? '文章公开版本已更新'
                    : '文章已公开发布',
              ),
            ],
          ),
          actions: <Widget>[
            ShadButton(
              size: ShadButtonSize.sm,
              onPressed: () => Navigator.pop(dialogContext),
              child: const Text('完成'),
            ),
          ],
          child: Padding(
            padding: const EdgeInsets.only(top: 12),
            child: path == null
                ? const Text('公开页面已更新。')
                : FutureBuilder<Uri>(
                    future: url,
                    builder: (context, snapshot) => Column(
                      mainAxisSize: MainAxisSize.min,
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: <Widget>[
                        Container(
                          padding: const EdgeInsets.all(10),
                          decoration: BoxDecoration(
                            color: kb.well.withValues(alpha: 0.55),
                            borderRadius: kb.borderRadiusRibbon,
                            border: Border.all(color: kb.hairline, width: 0.5),
                          ),
                          child: snapshot.hasData
                              ? SelectableText(
                                  snapshot.data.toString(),
                                  style: kb.monoTextStyle(
                                    fontSize: 12,
                                    color: kb.fg,
                                  ),
                                )
                              : !snapshot.hasError
                              ? KbLoadingStatus(
                                  '正在读取公开地址…',
                                  style: kb.uiTextStyle(
                                    fontSize: 12.5,
                                    color: kb.fgMuted,
                                  ),
                                )
                              : Text(
                                  '暂时无法读取公开地址。',
                                  style: kb.uiTextStyle(
                                    fontSize: 12.5,
                                    color: kb.fgMuted,
                                  ),
                                ),
                        ),
                        const SizedBox(height: 12),
                        _publicActions(path, isSite: isSite),
                      ],
                    ),
                  ),
          ),
        ),
      ),
    );
  }

  Future<void> _retry() async {
    if (_busy || !_publication.hasPending) return;
    setState(() => _busy = true);
    try {
      await _publication.retry();
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  void dispose() {
    _cancelSuggestion();
    _publication.dispose();
    _catalog.dispose();
    _siteDraft.dispose();
    _postDraft.dispose();
    super.dispose();
  }

  Widget _buildTopbar(BuildContext context) {
    final kb = context.kb;
    final hasUnsaved = _sourceId == null && _dirty;
    final sidebarCollapsed = WorkspaceSidebarChromeScope.isCollapsedOf(context);
    final compact = isCompactViewport(context);
    return WindowDragArea(
      child: Container(
        height: compact ? 56 : kMacTitlebarHeight,
        padding: EdgeInsets.fromLTRB(
          compact || sidebarCollapsed ? 16 : 36,
          0,
          compact ? 16 : 36,
          0,
        ),
        child: Row(
          children: <Widget>[
            const WorkspaceMobileDrawerButton(),
            if (sidebarCollapsed) ...<Widget>[
              const MacTrafficLightSpacer(),
              const SizedBox(width: 40),
            ],
            if (_sourceId != null &&
                (widget.documentId == null ||
                    widget.onOpenDocument != null)) ...[
              ShadButton.ghost(
                size: ShadButtonSize.sm,
                onPressed: closePostEditor,
                leading: const Icon(LucideIcons.arrowLeft, size: 14),
                child: Text(widget.documentId == null ? '返回文章列表' : '返回文档'),
              ),
              const SizedBox(width: 8),
            ],
            Expanded(
              child: Text(
                _sourceId == null ? '博客管理' : '发布到博客',
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: kb.uiTextStyle(
                  fontSize: compact ? 30 : 18,
                  fontWeight: FontWeight.w700,
                  letterSpacing: compact ? -0.6 : -0.25,
                  height: 1.08,
                  color: kb.fg,
                ),
              ),
            ),
            if (hasUnsaved) ...<Widget>[
              const SizedBox(width: 8),
              const KbStatusPill(
                label: '有未保存修改',
                tone: KbStatusTone.warning,
                showDot: true,
              ),
            ],
          ],
        ),
      ),
    );
  }

  Widget _buildUnderlineTabs(BuildContext context) {
    final kb = context.kb;
    final compact = isCompactViewport(context);
    const tabs = <(int, String, String)>[
      (0, '站点资料', 'blog-tab-site'),
      (1, '文章管理', 'blog-tab-posts'),
      (2, '标签管理', 'blog-tab-tags'),
    ];
    return Container(
      decoration: BoxDecoration(
        border: Border(bottom: BorderSide(color: kb.hairline, width: 0.5)),
      ),
      padding: EdgeInsets.symmetric(horizontal: compact ? 16 : 36),
      alignment: Alignment.centerLeft,
      child: KbSlidingTrack(
        selectedIndex: _activeTab,
        spacing: 22,
        duration: KbMotion.segment,
        curve: KbMotion.curve,
        thumbHeight: 2,
        thumb: DecoratedBox(
          key: const ValueKey('blog-tab-indicator'),
          decoration: BoxDecoration(
            color: kb.amber,
            borderRadius: kb.borderRadiusFull,
          ),
        ),
        children: <Widget>[
          for (final (index, label, keyName) in tabs)
            _UnderlineTab(
              key: ValueKey(keyName),
              label: label,
              selected: _activeTab == index,
              onTap: () => setState(() => _activeTab = index),
            ),
        ],
      ),
    );
  }

  Widget _buildErrorBanner(BuildContext context) {
    final kb = context.kb;
    final compact = isCompactViewport(context);
    final hasPending = _hasPending;
    return KbBanner(
      message: _error!,
      tone: hasPending ? KbStatusTone.warning : KbStatusTone.danger,
      rounded: true,
      bordered: true,
      borderRadius: kb.borderRadiusTile,
      margin: EdgeInsets.fromLTRB(compact ? 16 : 28, 12, compact ? 16 : 28, 0),
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
      trailing: _publication.hasPending
          ? ShadButton.outline(
              size: ShadButtonSize.sm,
              onPressed: _retry,
              child: const Text('重试原操作'),
            )
          : _pendingDraft != null
          ? ShadButton.outline(
              size: ShadButtonSize.sm,
              onPressed: _retryDraft,
              child: const Text('核对并重试草稿'),
            )
          : _pendingUpload != null
          ? ShadButton.outline(
              size: ShadButtonSize.sm,
              onPressed: _retryUpload,
              child: const Text('重试图片上传'),
            )
          : ShadButton.outline(
              size: ShadButtonSize.sm,
              onPressed: () async {
                if (await canLeave()) {
                  _siteDraft.dirty = false;
                  _postDraft.dirty = false;
                  await _load();
                }
              },
              child: const Text('重新加载'),
            ),
    );
  }

  Widget _buildLoadingSkeleton() {
    final compact = isCompactViewport(context);
    return SingleChildScrollView(
      padding: EdgeInsets.symmetric(
        horizontal: compact ? 16 : 32,
        vertical: compact ? 18 : 24,
      ),
      child: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 640),
          child: KbSkeleton(
            enabled: true,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: const <Widget>[
                SettingsGroup(
                  title: '发布状态',
                  children: <Widget>[
                    SettingsRow(
                      title: '站点状态',
                      description: '正在读取站点发布状态与公开配置',
                      trailing: SizedBox(width: 68, height: 22),
                    ),
                  ],
                ),
                SettingsGroup(
                  title: '基本信息',
                  children: <Widget>[
                    SettingsRow(
                      title: '站点标识',
                      description: 'my-knowledge-base',
                    ),
                    SettingsRow(title: '站点名称', description: '正在读取博客站点名称'),
                    SettingsRow(title: '简介', description: '正在读取博客简介与关于页面配置'),
                  ],
                ),
              ],
            ),
          ),
        ),
      ),
    );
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
          setState(() {
            _pendingUpload = null;
            _coverError = null;
          });
        },
        onRemove: () {
          if (!_editable) return;
          setState(() {
            _postDraft.coverAssetId = null;
            _localCover = null;
            _coverError = null;
            _postDraft.dirty = true;
          });
        },
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final publishedSite = _publishedSitePath;
    return ensureKbShadTheme(
      context,
      child: ColoredBox(
        color: Colors.transparent,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            _buildTopbar(context),
            if (_sourceId == null) _buildUnderlineTabs(context),
            if (_error != null) _buildErrorBanner(context),
            if (widget.documentId != null && _sourceId != null)
              Expanded(
                child: KbViewTransition(
                  destination: _sourceId,
                  child: _buildPostEditor(_sourceId!),
                ),
              )
            else if (_loading && _sourceId == null)
              Expanded(child: _buildLoadingSkeleton())
            else
              Expanded(
                child: KbAnimatedIndexedStack(
                  index: _sourceId != null ? 3 : _activeTab,
                  children: <Widget>[
                    ExcludeFocus(
                      excluding: _sourceId != null || _activeTab != 0,
                      child: BlogSitePane(
                        site: _site,
                        draft: _siteDraft,
                        editable: _editable,
                        publicActions: publishedSite == null
                            ? null
                            : _publicActions(publishedSite, isSite: true),
                        onDraftChanged: () => _mark(true),
                        onEditAbout: _editAbout,
                        onPickImage: () => _importImage(
                          isSite: true,
                          read: () => BlogImageUpload.pick(
                            isSite: true,
                            isCurrent: () => mounted,
                          ),
                        ),
                        onAddLink: _addSiteLink,
                        onWithdraw: _withdraw,
                        onPreview: () => _preview(true),
                        onSave: _saveSite,
                      ),
                    ),
                    ExcludeFocus(
                      excluding: _sourceId != null || _activeTab != 1,
                      child: BlogPostPane(
                        catalog: _catalog,
                        editable: _editable,
                        publicPath: _publishedPostPath,
                        onOpenPublicPage: (path) =>
                            _usePublicLink(path, copy: false),
                        onOpenDocument: widget.onOpenDocument == null
                            ? null
                            : _openDocument,
                        onSelectSource: _loadSource,
                        onWithdraw: (article) => _withdraw(article: article),
                      ),
                    ),
                    ExcludeFocus(
                      excluding: _sourceId != null || _activeTab != 2,
                      child: BlogTagManager(
                        api: _service,
                        blocked: _dirty || _hasPending,
                        onBusyChanged: (value) {
                          if (mounted) setState(() => _busy = value);
                        },
                        onNeedsRefreshChanged: (value) {
                          if (mounted) {
                            setState(() => _tagNeedsRefresh = value);
                          }
                        },
                        onChanged: _catalog.reload,
                      ),
                    ),
                    ExcludeFocus(
                      excluding: _sourceId == null,
                      child: _sourceId == null
                          ? const SizedBox.shrink()
                          : _buildPostEditor(_sourceId!),
                    ),
                  ],
                ),
              ),
          ],
        ),
      ),
    );
  }
}

class _UnderlineTab extends StatefulWidget {
  const _UnderlineTab({
    super.key,
    required this.label,
    required this.selected,
    required this.onTap,
  });

  final String label;
  final bool selected;
  final VoidCallback onTap;

  @override
  State<_UnderlineTab> createState() => _UnderlineTabState();
}

class _UnderlineTabState extends State<_UnderlineTab> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final fg = widget.selected
        ? kb.fg
        : _hovered
        ? kb.fg
        : kb.fgMuted;

    return Semantics(
      selected: widget.selected,
      button: true,
      child: MouseRegion(
        cursor: SystemMouseCursors.click,
        onEnter: (_) => setState(() => _hovered = true),
        onExit: (_) => setState(() => _hovered = false),
        child: GestureDetector(
          behavior: HitTestBehavior.opaque,
          onTap: widget.onTap,
          child: Padding(
            padding: const EdgeInsets.fromLTRB(2, 10, 2, 11),
            child: TweenAnimationBuilder<Color?>(
              tween: ColorTween(end: fg),
              duration: KbMotion.segmentOf(context),
              curve: KbMotion.curve,
              builder: (context, animatedColor, _) => Text(
                widget.label,
                style: kb.uiTextStyle(
                  fontSize: 13,
                  fontWeight: widget.selected
                      ? FontWeight.w600
                      : FontWeight.w400,
                  color: animatedColor ?? fg,
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
