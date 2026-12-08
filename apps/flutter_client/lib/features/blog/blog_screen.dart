import 'dart:async';
import 'dart:typed_data';

import 'package:dio/dio.dart' show CancelToken;
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart'
    show Clipboard, ClipboardData, PlatformException;
import 'package:shadcn_ui/shadcn_ui.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../data/api_client.dart';
import '../../data/asset_service.dart';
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
import 'blog_post_cover.dart';
import 'blog_post_editor.dart';
import 'blog_post_pane.dart';
import 'blog_publication.dart';
import 'blog_publication_flow.dart';
import 'blog_screen_chrome.dart';
import 'blog_screen_dialogs.dart';
import 'blog_shares_pane.dart';
import 'blog_site_pane.dart';
import 'blog_tag_manager.dart';

part 'blog_screen_actions.dart';
part 'blog_screen_source.dart';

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

  void _setState(VoidCallback fn) => setState(fn);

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

  /// Returns whether the article editor handled the workspace back action.
  Future<bool> closePostEditor() => _closePostEditorImpl();

  Future<void> refreshAfterAgent() async {
    if (!mounted || _dirty || _hasPending) return;
    await _load();
  }

  Future<bool> canLeave({bool postOnly = false}) async {
    if (_busy || _aboutEditorOpen) return false;
    if (!(postOnly ? _postDraft.dirty : _dirty) &&
        !_tagNeedsRefresh &&
        !_hasPending) {
      return true;
    }
    return showBlogLeaveDialog(
      context,
      isPostEditor: _sourceId != null,
      hasUncertain: _hasPending || _tagNeedsRefresh,
      hasPending: _hasPending,
    );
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

  @override
  void dispose() {
    _cancelSuggestion();
    _publication.dispose();
    _catalog.dispose();
    _siteDraft.dispose();
    _postDraft.dispose();
    super.dispose();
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
            BlogScreenTopbar(
              isPostEditor: _sourceId != null,
              showBackButton:
                  _sourceId != null &&
                  (widget.documentId == null || widget.onOpenDocument != null),
              backButtonLabel: widget.documentId == null ? '返回文章列表' : '返回文档',
              hasUnsaved: _sourceId == null && _dirty,
              onBack: closePostEditor,
            ),
            if (_sourceId == null)
              BlogScreenTabs(
                activeTab: _activeTab,
                onSelectTab: (index) => setState(() => _activeTab = index),
              ),
            if (_error != null)
              BlogScreenErrorBanner(
                message: _error!,
                hasPending: _hasPending,
                hasPendingPublication: _publication.hasPending,
                hasPendingDraft: _pendingDraft != null,
                hasPendingUpload: _pendingUpload != null,
                onRetryPublication: _retry,
                onRetryDraft: _retryDraft,
                onRetryUpload: _retryUpload,
                onReload: () async {
                  if (await canLeave()) {
                    _siteDraft.dirty = false;
                    _postDraft.dirty = false;
                    await _load();
                  }
                },
              ),
            if (widget.documentId != null && _sourceId != null)
              Expanded(
                child: KbViewTransition(
                  destination: _sourceId,
                  child: _buildPostEditor(_sourceId!),
                ),
              )
            else if (_loading && _sourceId == null)
              const Expanded(child: BlogScreenLoadingSkeleton())
            else
              Expanded(
                child: KbAnimatedIndexedStack(
                  index: _sourceId != null ? 4 : _activeTab,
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
                      excluding: _sourceId != null || _activeTab != 3,
                      child: BlogSharesPane(
                        api: widget.api,
                        active: _sourceId == null && _activeTab == 3,
                        onOpenDocument: widget.onOpenDocument == null
                            ? null
                            : _openDocument,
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
