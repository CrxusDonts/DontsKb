import 'dart:async';
import 'dart:typed_data';

// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart' show Clipboard, ClipboardData;
import 'package:file_selector/file_selector.dart';
import 'package:mime/mime.dart';
import 'package:shadcn_ui/shadcn_ui.dart';
import 'package:url_launcher/url_launcher.dart';
import 'package:uuid/uuid.dart';

import '../../app/responsive_layout.dart';
import '../../app/workspace_shell.dart';
import '../../app/workspace_theme.dart';
import '../../data/api_client.dart';
import '../../data/asset_service.dart';
import '../../platform/window_chrome.dart';
import '../../ui/core/ui_core.dart';
import 'blog_about_editor.dart';
import 'blog_api.dart';
import 'blog_metadata.dart';
import 'blog_preview.dart';
import 'blog_preview_dialog.dart';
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
  late BlogApi service;
  late int _activeTab = widget.documentId == null ? 0 : 1;
  Map<String, dynamic>? site;
  Map<String, dynamic>? post;
  Map<String, dynamic>? source;
  List<dynamic> posts = [];
  final query = TextEditingController();
  final siteKey = TextEditingController();
  final name = TextEditingController();
  final tagline = TextEditingController();
  final role = TextEditingController();
  final introduction = TextEditingController();
  final title = TextEditingController();
  final slug = TextEditingController();
  final summary = TextEditingController();
  final _statusSelectController = ShadSelectController<BlogPostStatus>(
    initialValue: {BlogPostStatus.all},
  );
  bool pinned = false;
  List<Map<String, dynamic>> postTags = [];
  List<Map<String, String>> attachments = [];
  Set<String> downloadAssetIds = {};
  String? coverAssetId;
  String? avatarAssetId;
  List<Map<String, String>> siteLinks = [];
  Uint8List? pendingUploadBytes;
  String? pendingUploadName;
  String? pendingUploadMime;
  String? pendingUploadId;
  bool pendingUploadIsSite = false;
  Map<String, dynamic>? pendingDraft;
  int? pendingDraftBase;
  bool pendingDraftIsSite = false;
  bool aboutEditorOpen = false;
  bool tagNeedsRefresh = false;
  Map<String, dynamic>? siteAbout;
  bool dirtySite = false;
  bool dirtyPost = false;
  bool get dirty => dirtySite || dirtyPost;
  bool busy = false;
  bool loading = true;
  String? error;
  int page = 1;
  int total = 0;
  static const _postPageSize = 20;
  static const _postStatusLabels = {
    BlogPostStatus.all: '全部状态',
    BlogPostStatus.unpublished: '草稿',
    BlogPostStatus.published: '已发布',
    BlogPostStatus.withdrawn: '已撤回',
  };
  var _postStatus = BlogPostStatus.all;
  String _postsQuery = '';
  bool _postsQueryTooLong = false;
  Timer? _searchDelay;
  int _postsRequest = 0;
  bool _postsLoading = false;
  String? _postsError;
  String? sourceId;
  String? pendingOperation;
  String? pendingAction;
  Map<String, dynamic>? pendingPreview;
  int? pendingRevision;
  String? _pendingPostId;

  String? get _publishedSitePath {
    final key = (site?['draft'] as Map?)?['siteKey'];
    return site?['currentVersionId'] != null &&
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

  String? _formatPublishTime(Object? raw) {
    if (raw is! String || raw.trim().isEmpty) return null;
    final parsed = DateTime.tryParse(raw.trim());
    if (parsed == null) return raw.trim();
    final local = parsed.toLocal();
    String two(int n) => n.toString().padLeft(2, '0');
    return '${local.year}年${local.month}月${local.day}日 '
        '${two(local.hour)}:${two(local.minute)}';
  }

  Widget _wrapShad(BuildContext context, Widget child) {
    if (ShadTheme.maybeOf(context) != null) return child;
    return ShadTheme(
      data: workspaceShadTheme(Theme.of(context).brightness),
      child: child,
    );
  }

  @override
  void initState() {
    super.initState();
    service = BlogApi(widget.api);
    query.addListener(_queuePostsSearch);
    _load();
  }

  @override
  void didUpdateWidget(covariant BlogScreen oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.api != widget.api ||
        oldWidget.documentId != widget.documentId) {
      if (oldWidget.api != widget.api) {
        _clearPendingPublication();
        _postsQuery = '';
        query.clear();
        _postStatus = BlogPostStatus.all;
        _statusSelectController.value = {BlogPostStatus.all};
        page = 1;
      }
      if (oldWidget.documentId != widget.documentId &&
          widget.documentId != null) {
        _activeTab = 1;
      }
      service = BlogApi(widget.api);
      _load();
    }
  }

  Future<void> _load() async {
    final request = service;
    setState(() {
      loading = true;
      error = null;
    });
    try {
      final values = await (request.site(), _reloadPosts()).wait;
      if (!mounted || service != request) return;
      site = values.$1;
      _fillSite();
      if (widget.documentId != null) await _loadSource(widget.documentId!);
      if (mounted && service == request) setState(() => loading = false);
    } catch (e) {
      if (mounted && service == request) {
        setState(() {
          loading = false;
          error = '加载博客失败：$e';
        });
      }
    }
  }

  Future<void> _reloadPosts() async {
    final request = service;
    final ticket = ++_postsRequest;
    final targetPage = page;
    bool current() => mounted && request == service && ticket == _postsRequest;
    setState(() {
      _postsLoading = true;
      _postsError = null;
    });
    try {
      final result = await request.posts(
        query: _postsQuery,
        status: _postStatus,
        page: targetPage,
        pageSize: _postPageSize,
      );
      if (!current()) return;
      final count = result['total'] as int;
      final lastPage = ((count + _postPageSize - 1) ~/ _postPageSize).clamp(
        1,
        targetPage,
      );
      if (lastPage < targetPage) {
        page = lastPage;
        await _reloadPosts();
        return;
      }
      setState(() {
        posts = result['items'] as List;
        total = count;
      });
    } catch (e) {
      if (current()) setState(() => _postsError = '无法读取文章，请重试。');
    } finally {
      if (current()) setState(() => _postsLoading = false);
    }
  }

  bool get _searchComposing {
    final range = query.value.composing;
    return range.isValid && !range.isCollapsed;
  }

  void _queuePostsSearch() {
    _searchDelay?.cancel();
    if (_searchComposing) return;
    final text = query.text.trim();
    final tooLong = text.length > 100;
    if (_postsQueryTooLong != tooLong) {
      setState(() => _postsQueryTooLong = tooLong);
    }
    if (tooLong || text == _postsQuery) return;
    _searchDelay = Timer(const Duration(milliseconds: 220), _searchPosts);
  }

  void _searchPosts() {
    _searchDelay?.cancel();
    if (_searchComposing || _postsQueryTooLong) return;
    final input = query.text.trim();
    _postsQuery = input;
    page = 1;
    unawaited(_reloadPosts());
  }

  void _fillSite() {
    final draft = site?['draft'] as Map?;
    siteKey.text = draft?['siteKey'] as String? ?? '';
    name.text = draft?['name'] as String? ?? '';
    tagline.text = draft?['tagline'] as String? ?? '';
    role.text = draft?['role'] as String? ?? '';
    introduction.text = draft?['introduction'] as String? ?? '';
    siteAbout = draft?['about'] is Map
        ? Map<String, dynamic>.from(draft!['about'] as Map)
        : null;
    avatarAssetId = draft?['avatarAssetId'] as String?;
    siteLinks = (draft?['links'] as List? ?? [])
        .whereType<Map>()
        .map((e) => {'label': '${e['label']}', 'url': '${e['url']}'})
        .toList();
  }

  Future<void> _loadSource(String id) async {
    final request = service;
    final results = await Future.wait([
      request.source(id),
      request.document(id),
    ]);
    final value = results[0];
    final doc = results[1];
    if (doc['revision'] != value['sourceRevision']) {
      throw const ApiException(message: '源文档已更新，请重新读取。');
    }
    final envelope = doc['content'] as Map;
    final foundAttachments = collectPublishableAttachments(envelope['editor']);
    if (!mounted || request != service) return;
    final metadata = (value['post'] as Map?)?['metadata'] as Map?;
    setState(() {
      sourceId = id;
      source = value;
      post = value['post'] == null
          ? null
          : Map<String, dynamic>.from(value['post'] as Map);
      title.text =
          metadata?['title'] as String? ?? value['sourceTitle'] as String;
      slug.text = metadata?['slug'] as String? ?? '';
      summary.text = metadata?['summary'] as String? ?? '';
      pinned = metadata?['pinned'] as bool? ?? false;
      postTags = (metadata?['tags'] as List? ?? [])
          .whereType<Map>()
          .map((e) => Map<String, dynamic>.from(e))
          .toList();
      coverAssetId = metadata?['coverAssetId'] as String?;
      downloadAssetIds = (metadata?['downloadAssetIds'] as List? ?? [])
          .whereType<String>()
          .toSet();
      attachments = foundAttachments;
      dirtyPost = false;
    });
  }

  Future<bool> canLeave() async {
    if (busy || aboutEditorOpen) return false;
    if (!dirty &&
        !tagNeedsRefresh &&
        pendingAction == null &&
        pendingDraft == null &&
        pendingUploadBytes == null) {
      return true;
    }
    final kb = context.kb;
    final hasUncertain =
        pendingAction != null ||
        pendingDraft != null ||
        pendingUploadBytes != null ||
        tagNeedsRefresh;
    return await showDialog<bool>(
          context: context,
          barrierColor: kb.scrim,
          builder: (dialogContext) => _wrapShad(
            dialogContext,
            ShadDialog.alert(
              title: const Text('离开博客管理？'),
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
                  child: Text(
                    pendingAction == null &&
                            pendingDraft == null &&
                            pendingUploadBytes == null
                        ? '放弃修改'
                        : '仍然离开',
                  ),
                ),
              ],
            ),
          ),
        ) ??
        false;
  }

  Future<bool> _confirm(String prompt, {bool destructive = false}) async {
    final kb = context.kb;
    return await showDialog<bool>(
          context: context,
          barrierColor: kb.scrim,
          builder: (dialogContext) => _wrapShad(
            dialogContext,
            ShadDialog.alert(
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
        dirtySite = true;
      } else {
        dirtyPost = true;
      }
    });
  }

  Future<void> _run(Future<void> Function() action) async {
    if (busy ||
        pendingAction != null ||
        pendingDraft != null ||
        pendingUploadBytes != null ||
        tagNeedsRefresh) {
      return;
    }
    setState(() {
      busy = true;
      error = null;
    });
    try {
      await action();
    } catch (e) {
      if (mounted) setState(() => error = '$e');
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<void> _editAbout() async {
    if (busy ||
        aboutEditorOpen ||
        pendingAction != null ||
        pendingDraft != null ||
        pendingUploadBytes != null) {
      return;
    }
    final current =
        siteAbout ??
        {
          'schemaVersion': 4,
          'editor': {
            'type': 'doc',
            'content': [
              {
                'type': 'paragraph',
                'attrs': {'blockId': const Uuid().v4()},
              },
            ],
          },
        };
    if (current['schemaVersion'] != 4 || current['editor'] is! Map) {
      setState(() => error = '此 About 正文版本不受支持，原内容已保留。');
      return;
    }
    setState(() => aboutEditorOpen = true);
    try {
      final kb = context.kb;
      final editor = await showDialog<Map<String, dynamic>>(
        context: context,
        barrierDismissible: false,
        barrierColor: kb.scrim,
        builder: (context) => BlogAboutEditor(
          content: Map<String, dynamic>.from(current['editor'] as Map),
        ),
      );
      if (editor != null && mounted) {
        setState(() {
          siteAbout = {'schemaVersion': 4, 'editor': editor};
          dirtySite = true;
        });
      }
    } finally {
      if (mounted) setState(() => aboutEditorOpen = false);
    }
  }

  Future<void> _saveSite() async {
    if (!await _confirm('保存站点资料草稿？此操作不会公开站点。')) return;
    await _run(() async {
      final draft = Map<String, dynamic>.from(
        site?['draft'] as Map? ??
            {
              'about': {
                'schemaVersion': 4,
                'editor': {
                  'type': 'doc',
                  'content': [
                    {
                      'type': 'paragraph',
                      'attrs': {'blockId': const Uuid().v4()},
                    },
                  ],
                },
              },
              'links': <Object>[],
            },
      );
      draft.addAll({
        'siteKey': siteKey.text.trim(),
        'name': name.text,
        'tagline': tagline.text,
        'role': role.text,
        'introduction': introduction.text,
        if (siteAbout != null) 'about': siteAbout,
        'avatarAssetId': avatarAssetId,
        'links': siteLinks,
      });
      pendingDraft = draft;
      pendingDraftBase = site?['revision'] as int? ?? 0;
      pendingDraftIsSite = true;
      await _submitDraft();
    });
  }

  Future<void> _savePost() async {
    if (sourceId == null) return;
    if (title.text.trim().isEmpty || !validBlogSlug(slug.text.trim())) {
      setState(() => error = '请填写公开标题与有效的网址标识。');
      return;
    }
    if (downloadAssetIds.any(
      (id) => !attachments.any((item) => item['id'] == id),
    )) {
      setState(() => error = '请先移除不在当前正文中的历史附件授权。');
      return;
    }
    if (!await _confirm('保存此文章的发布资料草稿？')) return;
    await _run(() async {
      final metadata = Map<String, dynamic>.from(
        post?['metadata'] as Map? ??
            {
              'tags': <Object>[],
              'downloadAssetIds': <Object>[],
              'coverAssetId': null,
            },
      );
      metadata.addAll({
        'title': title.text,
        'slug': slug.text.trim(),
        'summary': summary.text,
        'pinned': pinned,
        'tags': postTags,
        'coverAssetId': coverAssetId,
        'downloadAssetIds': downloadAssetIds.toList()..sort(),
      });
      pendingDraft = metadata;
      pendingDraftBase = post?['revision'] as int? ?? 0;
      pendingDraftIsSite = false;
      await _submitDraft();
    });
  }

  bool _definitive(Object e) =>
      e is ApiException &&
      e.statusCode != null &&
      e.statusCode! >= 400 &&
      e.statusCode! < 500 &&
      e.statusCode != 408 &&
      e.statusCode != 429;

  void _acceptDraft(Map<String, dynamic> saved) {
    if (pendingDraftIsSite) {
      site = saved;
      dirtySite = false;
    } else {
      post = saved;
      dirtyPost = false;
    }
    pendingDraft = null;
    pendingDraftBase = null;
  }

  Future<void> _submitDraft() async {
    try {
      final saved = pendingDraftIsSite
          ? await service.saveSite(pendingDraftBase!, pendingDraft!)
          : await service.savePost(sourceId!, pendingDraftBase!, pendingDraft!);
      if (mounted) setState(() => _acceptDraft(saved));
    } catch (e) {
      if (_definitive(e)) {
        pendingDraft = null;
        pendingDraftBase = null;
      }
      rethrow;
    }
  }

  Future<void> _retryDraft() async {
    if (pendingDraft == null || busy) return;
    setState(() {
      busy = true;
      error = null;
    });
    try {
      final remote = pendingDraftIsSite
          ? await service.site()
          : (await service.source(sourceId!))['post'] as Map<String, dynamic>?;
      final revision = remote?['revision'] as int? ?? 0;
      final value = pendingDraftIsSite
          ? (remote?['draft'])
          : (remote?['metadata']);
      switch (reconcileBlogDraft(
        baseRevision: pendingDraftBase!,
        remoteRevision: revision,
        submitted: pendingDraft,
        remoteValue: value,
      )) {
        case DraftReconciliation.confirmed:
          if (remote != null && mounted) setState(() => _acceptDraft(remote));
        case DraftReconciliation.retry:
          await _submitDraft();
        case DraftReconciliation.conflict:
          if (mounted) {
            setState(() => error = '服务器草稿已变化，无法自动核对。请保留本窗口输入，重新加载前确认服务器状态。');
          }
      }
    } catch (e) {
      if (mounted) setState(() => error = '草稿结果仍未确认：$e');
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<void> _pickImage(bool isSite) async {
    if (busy ||
        pendingAction != null ||
        pendingDraft != null ||
        pendingUploadBytes != null) {
      return;
    }
    setState(() {
      busy = true;
      error = null;
    });
    try {
      final file = await openFile(
        acceptedTypeGroups: [
          const XTypeGroup(
            label: '图片',
            extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif'],
          ),
        ],
      );
      if (file == null || !mounted) return;
      final bytes = await file.readAsBytes();
      final mime = lookupMimeType(file.name, headerBytes: bytes);
      if (!const {
        'image/png',
        'image/jpeg',
        'image/webp',
        'image/gif',
        'image/avif',
      }.contains(mime)) {
        throw const ApiException(message: '请选择支持的图片格式。');
      }
      if (bytes.isEmpty || bytes.length > 6 * 1024 * 1024) {
        throw const ApiException(message: '请选择不超过 6 MiB 的非空图片。');
      }
      pendingUploadBytes = bytes;
      pendingUploadName = file.name;
      pendingUploadMime = mime;
      pendingUploadId = const Uuid().v4();
      pendingUploadIsSite = isSite;
    } catch (e) {
      if (mounted) setState(() => error = '无法读取图片：$e');
    } finally {
      if (mounted) setState(() => busy = false);
    }
    if (mounted && pendingUploadBytes != null) await _retryUpload();
  }

  Future<void> _retryUpload() async {
    if (busy || pendingUploadBytes == null) return;
    setState(() {
      busy = true;
      error = null;
    });
    try {
      final asset = await AssetService(widget.api).upload(
        filename: pendingUploadName!,
        mimeType: pendingUploadMime!,
        bytes: pendingUploadBytes!,
        kind: 'image',
        operationId: pendingUploadId,
      );
      if (!mounted) return;
      setState(() {
        if (pendingUploadIsSite) {
          avatarAssetId = asset['id'] as String;
          dirtySite = true;
        } else {
          coverAssetId = asset['id'] as String;
          dirtyPost = true;
        }
        pendingUploadBytes = null;
        pendingUploadName = null;
        pendingUploadMime = null;
        pendingUploadId = null;
      });
    } catch (e) {
      if (mounted) setState(() => error = '图片上传未完成，可使用同一操作重试：$e');
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<void> _addSiteLink() async {
    if (siteLinks.length >= 10) {
      setState(() => error = '最多添加 10 个站点链接。');
      return;
    }
    final label = TextEditingController();
    final url = TextEditingController();
    final kb = context.kb;
    String? linkError;
    final result = await showDialog<Map<String, String>>(
      context: context,
      barrierColor: kb.scrim,
      builder: (dialogContext) => StatefulBuilder(
        builder: (dialogContext, setDialogState) => _wrapShad(
          dialogContext,
          ShadDialog(
            constraints: const BoxConstraints(maxWidth: 420),
            title: const Text('添加站点链接'),
            actions: <Widget>[
              ShadButton.outline(
                size: ShadButtonSize.sm,
                onPressed: () => Navigator.pop(dialogContext),
                child: const Text('取消'),
              ),
              ShadButton(
                size: ShadButtonSize.sm,
                onPressed: () {
                  final trimmedLabel = label.text.trim();
                  final uri = Uri.tryParse(url.text.trim());
                  if (trimmedLabel.isEmpty || trimmedLabel.length > 50) {
                    setDialogState(() => linkError = '请输入 1–50 个字的链接名称。');
                    return;
                  }
                  if (uri == null ||
                      !{'http', 'https'}.contains(uri.scheme) ||
                      uri.host.isEmpty ||
                      uri.userInfo.isNotEmpty) {
                    setDialogState(() => linkError = '请输入有效的 HTTP/HTTPS 链接。');
                    return;
                  }
                  Navigator.pop(dialogContext, {
                    'label': trimmedLabel,
                    'url': uri.toString(),
                  });
                },
                child: const Text('添加'),
              ),
            ],
            child: Padding(
              padding: const EdgeInsets.only(top: 12),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                mainAxisSize: MainAxisSize.min,
                children: <Widget>[
                  _fieldLabel(dialogContext, '名称'),
                  ShadInput(
                    controller: label,
                    placeholder: const Text('例如 GitHub'),
                    onChanged: (_) {
                      if (linkError != null) {
                        setDialogState(() => linkError = null);
                      }
                    },
                  ),
                  const SizedBox(height: 12),
                  _fieldLabel(dialogContext, 'HTTPS 链接'),
                  ShadInput(
                    controller: url,
                    placeholder: const Text('https://example.com'),
                    onChanged: (_) {
                      if (linkError != null) {
                        setDialogState(() => linkError = null);
                      }
                    },
                  ),
                  if (linkError != null) ...<Widget>[
                    const SizedBox(height: 10),
                    Text(
                      linkError!,
                      style: dialogContext.kb.uiTextStyle(
                        fontSize: 12.5,
                        color: dialogContext.kb.danger,
                      ),
                    ),
                  ],
                ],
              ),
            ),
          ),
        ),
      ),
    );
    label.dispose();
    url.dispose();
    if (result != null && mounted) {
      setState(() {
        siteLinks.add(result);
        dirtySite = true;
      });
    }
  }

  Future<void> _selectExistingTag() async {
    if (postTags.length >= 20) {
      setState(() => error = '最多添加 20 个标签。');
      return;
    }
    setState(() {
      busy = true;
      error = null;
    });
    try {
      final tags = await service.tags('');
      if (!mounted) return;
      final available = tags
          .whereType<Map>()
          .where(
            (tag) =>
                tag['name'] is String &&
                tag['slug'] is String &&
                !postTags.any((item) => item['slug'] == tag['slug']),
          )
          .toList();
      final kb = context.kb;
      final selected = await showDialog<Map<String, String>>(
        context: context,
        barrierColor: kb.scrim,
        builder: (dialogContext) => _wrapShad(
          dialogContext,
          ShadDialog(
            constraints: const BoxConstraints(maxWidth: 400, maxHeight: 460),
            title: const Text('选择已有标签'),
            actions: <Widget>[
              ShadButton.outline(
                size: ShadButtonSize.sm,
                onPressed: () => Navigator.pop(dialogContext),
                child: const Text('取消'),
              ),
            ],
            child: Padding(
              padding: const EdgeInsets.only(top: 10),
              child: available.isEmpty
                  ? const KbEmptyState(
                      icon: LucideIcons.tag,
                      title: '暂无已有标签',
                      padding: EdgeInsets.symmetric(vertical: 20),
                    )
                  : ConstrainedBox(
                      constraints: const BoxConstraints(maxHeight: 280),
                      child: SingleChildScrollView(
                        child: SettingsGroup(
                          margin: EdgeInsets.zero,
                          children: <Widget>[
                            for (final tag in available)
                              SettingsRow(
                                leading: Icon(
                                  LucideIcons.hash,
                                  size: 14,
                                  color: kb.fgMuted,
                                ),
                                title: '#${tag['name']}',
                                description: '${tag['slug']}',
                                onTap: () => Navigator.pop(dialogContext, {
                                  'name': tag['name'] as String,
                                  'slug': tag['slug'] as String,
                                }),
                              ),
                          ],
                        ),
                      ),
                    ),
            ),
          ),
        ),
      );
      if (selected != null && mounted) {
        setState(() {
          postTags.add(selected);
          dirtyPost = true;
        });
      }
    } catch (e) {
      if (mounted) setState(() => error = '无法查询已有标签：$e');
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<void> _addTag() async {
    if (postTags.length >= 20) {
      setState(() => error = '最多添加 20 个标签。');
      return;
    }
    final nameInput = TextEditingController();
    final slugInput = TextEditingController();
    final kb = context.kb;
    final input = await showDialog<Map<String, String>>(
      context: context,
      barrierColor: kb.scrim,
      builder: (dialogContext) => _wrapShad(
        dialogContext,
        ShadDialog(
          constraints: const BoxConstraints(maxWidth: 420),
          title: const Text('添加文章标签'),
          actions: <Widget>[
            ShadButton.outline(
              size: ShadButtonSize.sm,
              onPressed: () => Navigator.pop(dialogContext),
              child: const Text('取消'),
            ),
            ShadButton(
              size: ShadButtonSize.sm,
              onPressed: () => Navigator.pop(dialogContext, {
                'name': nameInput.text.trim(),
                'slug': slugInput.text.trim(),
              }),
              child: const Text('添加'),
            ),
          ],
          child: Padding(
            padding: const EdgeInsets.only(top: 12),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              mainAxisSize: MainAxisSize.min,
              children: <Widget>[
                _fieldLabel(dialogContext, '标签名称'),
                ShadInput(
                  controller: nameInput,
                  placeholder: const Text('例如 写作'),
                ),
                const SizedBox(height: 12),
                _fieldLabel(dialogContext, '新标签网址标识', helper: '小写字母、数字、连字符'),
                ShadInput(
                  controller: slugInput,
                  placeholder: const Text('例如 writing'),
                ),
              ],
            ),
          ),
        ),
      ),
    );
    nameInput.dispose();
    slugInput.dispose();
    if (input == null || !mounted) return;
    final name = input['name']!;
    if (name.isEmpty || name.runes.length > 50) {
      setState(() => error = '标签名称须为 1 至 50 个字符。');
      return;
    }
    try {
      final known = await service.tags(name);
      final matches = known
          .whereType<Map>()
          .where((tag) => '${tag['name']}'.toLowerCase() == name.toLowerCase())
          .toList();
      final item = matches.isNotEmpty
          ? {
              'name': '${matches.first['name']}',
              'slug': '${matches.first['slug']}',
            }
          : input;
      if (!validBlogSlug(item['slug']!)) {
        if (mounted) setState(() => error = '新标签需要有效的网址标识。');
        return;
      }
      if (postTags.any(
        (tag) =>
            tag['slug'] == item['slug'] ||
            '${tag['name']}'.toLowerCase() == item['name']!.toLowerCase(),
      )) {
        if (mounted) setState(() => error = '这个标签已添加。');
        return;
      }
      if (mounted) {
        setState(() {
          postTags.add(item);
          dirtyPost = true;
        });
      }
    } catch (e) {
      if (mounted) setState(() => error = '无法查询已有标签，请重试：$e');
    }
  }

  Future<void> _preview(bool isSite) async {
    if (isSite ? dirtySite : dirtyPost) {
      setState(() => error = '请先保存当前资料草稿。');
      return;
    }
    await _run(() async {
      final request = service;
      final currentSite = site;
      final currentPost = post;
      final preview = isSite
          ? await request.previewSite(currentSite!['revision'] as int)
          : await request.previewPost(
              currentPost!['id'] as String,
              currentPost['revision'] as int,
              source!['sourceRevision'] as int,
            );
      if (!mounted || service != request) return;
      final snapshot = Map<String, dynamic>.from(preview['preview'] as Map);
      final projection = Map<String, dynamic>.from(
        snapshot['projection'] as Map,
      );
      final warnings = (projection['warnings'] as List)
          .map(
            (e) => switch (e) {
              'private_link_as_text' => '私有链接将作为文字公开',
              'resource_not_public' => '部分私有资源不会公开',
              'html_download_only' => 'HTML 仅作为下载文件提供',
              _ => '$e',
            },
          )
          .join('\n');
      final key = (currentSite?['draft'] as Map?)?['siteKey'];
      final publicKey =
          currentSite?['currentVersionId'] != null && key is String
          ? key
          : null;
      final (prepared, siteName, homepage) = await (
        prepareBlogPreview(request.api, preview),
        publicKey != null && !isSite
            ? request.publishedSiteName(publicKey)
            : Future<String?>.value(null),
        publicKey != null && isSite
            ? request.publishedHomepage(publicKey)
            : Future<List<BlogPreviewPostRow>?>.value(null),
      ).wait;
      final publishedAt = currentPost?['publishedAt'];
      final firstPublishedAt =
          !isSite &&
              snapshot['postId'] == currentPost?['id'] &&
              snapshot['baseRevision'] == currentPost?['revision'] &&
              publishedAt is String
          ? DateTime.tryParse(publishedAt)
          : null;
      final rendered = prepared.withPublicContext(
        siteName: siteName,
        firstPublishedAt: firstPublishedAt,
        homepage: homepage,
      );
      if (!mounted || service != request) return;
      final kb = context.kb;
      final publish = await showDialog<bool>(
        context: context,
        barrierColor: kb.scrim,
        builder: (context) => BlogPreviewDialog(
          preview: rendered,
          warnings: warnings,
          isSite: isSite,
        ),
      );
      if (publish != true || !mounted || service != request) return;
      pendingPreview = snapshot;
      pendingOperation = const Uuid().v4();
      pendingAction = 'publish';
      await _performPending();
    });
  }

  Future<void> _withdraw({Map? article}) async {
    final request = service;
    final revision = (article ?? site)?['revision'];
    final articleId = article?['id'];
    if (revision is! int || (article != null && articleId is! String)) return;
    final prompt = article == null
        ? '撤回公开站点？'
        : '撤回《${article['metadata']['title']}》？';
    if (!await _confirm(prompt, destructive: true) ||
        !mounted ||
        request != service) {
      return;
    }
    await _run(() async {
      pendingAction = article == null ? 'site' : 'post';
      pendingOperation = const Uuid().v4();
      pendingRevision = revision;
      _pendingPostId = articleId as String?;
      await _performPending();
    });
  }

  void _clearPendingPublication() {
    pendingAction = null;
    pendingOperation = null;
    pendingPreview = null;
    pendingRevision = null;
    _pendingPostId = null;
  }

  Future<void> _performPending() async {
    final request = service;
    bool current() => mounted && request == service;
    Map<String, dynamic>? publication;
    final isSite = pendingPreview?['kind'] == 'site';
    final isUpdate = (isSite ? site : post)?['currentVersionId'] != null;
    try {
      if (pendingAction == 'publish') {
        publication = await request.publish(
          pendingPreview!['id'] as String,
          pendingOperation!,
        );
      } else if (pendingAction == 'site') {
        await request.withdrawSite(pendingRevision!, pendingOperation!);
      } else {
        final id = _pendingPostId!;
        final receipt = await request.withdraw(
          id,
          pendingRevision!,
          pendingOperation!,
        );
        if (current() && post?['id'] == id) {
          post = {
            ...post!,
            'currentVersionId': null,
            'revision': receipt['revision'],
          };
        }
      }
      if (!current()) return;
      _clearPendingPublication();
      final refreshedSite = await request.site();
      if (!current()) return;
      setState(() {
        site = refreshedSite;
        error = null;
      });
      await _reloadPosts();
      if (current() &&
          publication != null &&
          !isSite &&
          sourceId != null &&
          !dirtyPost) {
        await _loadSource(sourceId!);
      }
    } catch (e) {
      if (!current()) return;
      final completed = pendingAction == null;
      final definite =
          e is ApiException &&
          e.statusCode != null &&
          e.statusCode! >= 400 &&
          e.statusCode! < 500 &&
          e.statusCode != 408 &&
          e.statusCode != 429;
      if (definite) _clearPendingPublication();
      setState(
        () => error = completed
            ? '操作已完成，但刷新状态失败：$e'
            : definite
            ? '操作被拒绝，请重新加载后检查：$e'
            : '操作未确认，请使用原操作重试：$e',
      );
    }
    if (current() && publication != null) {
      await _showPublicationResult(
        publication,
        isSite: isSite,
        isUpdate: isUpdate,
      );
    }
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
    final request = service;
    try {
      final url = await request.publicUrl(path);
      if (!mounted || request != service) return;
      if (copy) {
        await Clipboard.setData(ClipboardData(text: url.toString()));
      } else if (!await launchUrl(url, mode: LaunchMode.externalApplication)) {
        throw const FormatException('浏览器未能打开链接。');
      }
      if (copy && mounted && request == service) {
        ScaffoldMessenger.maybeOf(context)
            ?.showSnackBar(const SnackBar(content: Text('链接已复制')));
      }
    } catch (_) {
      if (mounted && request == service) {
        ScaffoldMessenger.maybeOf(context)?.showSnackBar(
          SnackBar(content: Text(copy ? '无法复制公开地址，请重试。' : '无法打开公开页面，请重试。')),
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
    final url = path == null ? null : service.publicUrl(path);
    final kb = context.kb;
    await showDialog<void>(
      context: context,
      barrierColor: kb.scrim,
      builder: (dialogContext) => _wrapShad(
        dialogContext,
        ShadDialog(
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
                            color: kb.paper,
                            borderRadius: kb.borderRadiusControl,
                            border: Border.all(color: kb.line),
                          ),
                          child: snapshot.hasData
                              ? SelectableText(
                                  snapshot.data.toString(),
                                  style: kb.monoTextStyle(
                                    fontSize: 12,
                                    color: kb.fg,
                                  ),
                                )
                              : Text(
                                  snapshot.hasError
                                      ? '暂时无法读取公开地址。'
                                      : '正在读取公开地址…',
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
    if (busy || pendingAction == null) return;
    setState(() => busy = true);
    try {
      await _performPending();
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  void dispose() {
    _searchDelay?.cancel();
    _statusSelectController.dispose();
    for (final c in [
      query,
      siteKey,
      name,
      tagline,
      role,
      introduction,
      title,
      slug,
      summary,
    ]) {
      c.dispose();
    }
    super.dispose();
  }

  Widget _fieldLabel(BuildContext context, String label, {String? helper}) {
    final kb = context.kb;
    return Padding(
      padding: const EdgeInsets.only(bottom: 5),
      child: Row(
        children: <Widget>[
          Text(
            label,
            style: kb.uiTextStyle(
              fontSize: 12.5,
              fontWeight: FontWeight.w500,
              color: kb.fg,
            ),
          ),
          if (helper != null) ...<Widget>[
            const SizedBox(width: 8),
            Expanded(
              child: Text(
                helper,
                style: kb.uiTextStyle(fontSize: 11.5, color: kb.fgFaint),
                overflow: TextOverflow.ellipsis,
              ),
            ),
          ],
        ],
      ),
    );
  }

  Widget _fieldBlock(
    BuildContext context,
    String label,
    TextEditingController controller, {
    String? helper,
    String? placeholder,
    int maxLines = 1,
    bool isSite = false,
    bool readOnly = false,
    Key? inputKey,
  }) {
    final enabled =
        !busy &&
        pendingAction == null &&
        pendingDraft == null &&
        pendingUploadBytes == null &&
        !tagNeedsRefresh;

    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 11),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          _fieldLabel(context, label, helper: helper),
          ShadInput(
            key: inputKey,
            controller: controller,
            readOnly: readOnly,
            enabled: enabled,
            maxLines: maxLines,
            minLines: maxLines > 1 ? maxLines : 1,
            placeholder: placeholder != null ? Text(placeholder) : null,
            onChanged: (_) => _mark(isSite),
          ),
        ],
      ),
    );
  }

  Widget _buildTopbar(BuildContext context) {
    final kb = context.kb;
    final hasUnsaved = dirtySite || dirtyPost;
    final sidebarCollapsed = WorkspaceSidebarChromeScope.isCollapsedOf(context);
    final compact = isCompactViewport(context);
    return WindowDragArea(
      child: Container(
        height: kMacTitlebarHeight,
        decoration: BoxDecoration(
          color: kb.paper,
          border: Border(
            bottom: BorderSide(color: kb.line.withValues(alpha: 0.7)),
          ),
        ),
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
            Text(
              '博客管理',
              style: kb.serifTextStyle(
                fontSize: 18,
                fontWeight: FontWeight.w600,
                color: kb.fg,
              ),
            ),
            const Spacer(),
            if (hasUnsaved)
              const KbStatusPill(
                label: '有未保存修改',
                tone: KbStatusTone.warning,
                showDot: true,
              ),
          ],
        ),
      ),
    );
  }

  Widget _buildUnderlineTabs(BuildContext context) {
    final kb = context.kb;
    const tabs = <(int, String, String)>[
      (0, '站点资料', 'blog-tab-site'),
      (1, '文章管理', 'blog-tab-posts'),
      (2, '标签管理', 'blog-tab-tags'),
    ];
    return Container(
      decoration: BoxDecoration(
        color: kb.paper,
        border: Border(
          bottom: BorderSide(color: kb.line.withValues(alpha: 0.7)),
        ),
      ),
      padding: const EdgeInsets.symmetric(horizontal: 36),
      child: Row(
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
    final hasPending =
        pendingAction != null ||
        pendingDraft != null ||
        pendingUploadBytes != null;
    final bg = hasPending ? kb.warningTint : kb.dangerTint;
    final fg = hasPending ? kb.warning : kb.danger;

    return Container(
      margin: const EdgeInsets.fromLTRB(28, 12, 28, 0),
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: kb.borderRadiusSurface,
        border: Border.all(color: fg.withValues(alpha: 0.28)),
      ),
      child: Row(
        children: <Widget>[
          Icon(
            hasPending ? LucideIcons.triangleAlert : LucideIcons.circleAlert,
            size: 15,
            color: fg,
          ),
          const SizedBox(width: 9),
          Expanded(
            child: Text(
              error!,
              style: kb.uiTextStyle(fontSize: 12.5, height: 1.45, color: fg),
            ),
          ),
          const SizedBox(width: 10),
          if (pendingAction != null)
            ShadButton.outline(
              size: ShadButtonSize.sm,
              onPressed: _retry,
              child: const Text('重试原操作'),
            )
          else if (pendingDraft != null)
            ShadButton.outline(
              size: ShadButtonSize.sm,
              onPressed: _retryDraft,
              child: const Text('核对并重试草稿'),
            )
          else if (pendingUploadBytes != null)
            ShadButton.outline(
              size: ShadButtonSize.sm,
              onPressed: _retryUpload,
              child: const Text('重试图片上传'),
            )
          else
            ShadButton.outline(
              size: ShadButtonSize.sm,
              onPressed: () async {
                if (await canLeave()) {
                  dirtySite = false;
                  dirtyPost = false;
                  await _load();
                }
              },
              child: const Text('重新加载'),
            ),
        ],
      ),
    );
  }

  Widget _buildStickyFooter(
    BuildContext context, {
    required bool dirtyFlag,
    required String unsavedLabel,
    required List<Widget> actions,
  }) {
    final kb = context.kb;
    return Container(
      decoration: BoxDecoration(
        color: kb.surface,
        border: Border(top: BorderSide(color: kb.line.withValues(alpha: 0.7))),
      ),
      padding: const EdgeInsets.symmetric(horizontal: 28, vertical: 10),
      child: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 760),
          child: Row(
            children: <Widget>[
              if (dirtyFlag)
                Flexible(
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: <Widget>[
                      KbBreathingDot(color: kb.warning, size: 7),
                      const SizedBox(width: 7),
                      Flexible(
                        child: Text(
                          unsavedLabel,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: kb.uiTextStyle(
                            fontSize: 12.5,
                            fontWeight: FontWeight.w500,
                            color: kb.warning,
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              const Spacer(),
              Flexible(
                child: Wrap(
                  spacing: 8,
                  runSpacing: 6,
                  alignment: WrapAlignment.end,
                  children: actions,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildSiteTab(BuildContext context, {required bool editable}) {
    final kb = context.kb;
    final (siteStatusLabel, siteStatusTone) = site == null
        ? ('尚未创建站点', KbStatusTone.neutral)
        : site!['currentVersionId'] == null
        ? ('站点未发布', KbStatusTone.neutral)
        : ('站点已发布', KbStatusTone.success);

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        Expanded(
          child: SingleChildScrollView(
            padding: const EdgeInsets.symmetric(horizontal: 36, vertical: 28),
            child: Center(
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 640),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: <Widget>[
                    Text(
                      '站点资料',
                      style: kb.serifTextStyle(
                        fontSize: 22,
                        fontWeight: FontWeight.w600,
                        height: 1.3,
                        letterSpacing: -0.2,
                        color: kb.fg,
                      ),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      '配置公开博客的名称、个人简介与关于页，确认预览后即可上线。',
                      style: kb.uiTextStyle(
                        fontSize: 13,
                        height: 1.5,
                        color: kb.fgMuted,
                      ),
                    ),
                    const SizedBox(height: 20),
                    SettingsGroup(
                      title: '发布状态',
                      children: <Widget>[
                        SettingsRow(
                          title: '站点状态',
                          description: site == null
                              ? '先完善基本资料并保存草稿，再预览公开发布。'
                              : '沿“基本信息 → 关于 → 预览”流程更新公开站点。',
                          trailing: Wrap(
                            spacing: 6,
                            children: <Widget>[
                              KbStatusPill(
                                label: siteStatusLabel,
                                tone: siteStatusTone,
                              ),
                              if (dirtySite)
                                const KbStatusPill(
                                  label: '未保存',
                                  tone: KbStatusTone.warning,
                                  showDot: true,
                                ),
                            ],
                          ),
                          expandedChild: _publishedSitePath == null
                              ? null
                              : _publicActions(
                                  _publishedSitePath!,
                                  isSite: true,
                                ),
                        ),
                      ],
                    ),
                    SettingsGroup(
                      title: '基本信息',
                      children: <Widget>[
                        _fieldBlock(
                          context,
                          '站点标识',
                          siteKey,
                          helper: '小写字母、数字和连字符',
                          placeholder: '例如 my-notes',
                          isSite: true,
                          inputKey: const ValueKey('blog-site-key'),
                        ),
                        _fieldBlock(
                          context,
                          '站点名称',
                          name,
                          placeholder: '公开博客名称',
                          isSite: true,
                          inputKey: const ValueKey('blog-site-name'),
                        ),
                        _fieldBlock(
                          context,
                          '一句话介绍',
                          tagline,
                          placeholder: '简短的副标题或座右铭',
                          isSite: true,
                        ),
                        _fieldBlock(
                          context,
                          '身份',
                          role,
                          placeholder: '例如 作者 / 研究者',
                          isSite: true,
                        ),
                        _fieldBlock(
                          context,
                          '简介',
                          introduction,
                          placeholder: '展示在博客首页的个人或站点介绍',
                          maxLines: 4,
                          isSite: true,
                        ),
                      ],
                    ),
                    SettingsGroup(
                      title: '关于与形象',
                      children: <Widget>[
                        SettingsRow(
                          leading: Icon(
                            LucideIcons.filePenLine,
                            size: 16,
                            color: kb.fgMuted,
                          ),
                          title: '关于页面（About）',
                          description: siteAbout == null
                              ? '尚未编辑关于正文。'
                              : '已配置关于页面正文。',
                          trailing: ShadButton.outline(
                            size: ShadButtonSize.sm,
                            enabled: editable,
                            onPressed: editable ? _editAbout : null,
                            leading: const Icon(
                              LucideIcons.filePenLine,
                              size: 13,
                            ),
                            child: const Text('编辑 About'),
                          ),
                        ),
                        SettingsRow(
                          leading: Icon(
                            LucideIcons.image,
                            size: 16,
                            color: kb.fgMuted,
                          ),
                          title: '站点头像',
                          description: avatarAssetId == null
                              ? '支持 PNG / JPEG / WebP / GIF / AVIF，不超过 6 MiB。'
                              : '已上传头像资源。',
                          trailing: Wrap(
                            spacing: 6,
                            children: <Widget>[
                              ShadButton.outline(
                                size: ShadButtonSize.sm,
                                enabled: editable,
                                onPressed: editable
                                    ? () => _pickImage(true)
                                    : null,
                                leading: const Icon(
                                  LucideIcons.image,
                                  size: 13,
                                ),
                                child: Text(
                                  avatarAssetId == null ? '上传头像' : '更换头像',
                                ),
                              ),
                              if (avatarAssetId != null)
                                ShadButton.ghost(
                                  size: ShadButtonSize.sm,
                                  enabled: editable,
                                  foregroundColor: kb.danger,
                                  hoverForegroundColor: kb.danger,
                                  onPressed: editable
                                      ? () => setState(() {
                                          avatarAssetId = null;
                                          dirtySite = true;
                                        })
                                      : null,
                                  child: const Text('移除头像'),
                                ),
                            ],
                          ),
                        ),
                      ],
                    ),
                    SettingsGroup(
                      title: '站点链接',
                      trailing: ShadButton.ghost(
                        size: ShadButtonSize.sm,
                        enabled: editable,
                        onPressed: editable ? _addSiteLink : null,
                        leading: const Icon(LucideIcons.plus, size: 13),
                        child: const Text('添加链接'),
                      ),
                      children: <Widget>[
                        if (siteLinks.isEmpty)
                          Padding(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 14,
                              vertical: 14,
                            ),
                            child: Text(
                              '尚未添加站点链接。',
                              style: kb.uiTextStyle(
                                fontSize: 12.5,
                                color: kb.fgFaint,
                              ),
                            ),
                          )
                        else
                          for (var i = 0; i < siteLinks.length; i++)
                            SettingsRow(
                              leading: Icon(
                                LucideIcons.link2,
                                size: 15,
                                color: kb.fgMuted,
                              ),
                              title: siteLinks[i]['label']!,
                              description: siteLinks[i]['url']!,
                              trailing: Tooltip(
                                message: '移除链接',
                                child: ShadButton.ghost(
                                  height: 26,
                                  width: 26,
                                  padding: EdgeInsets.zero,
                                  enabled: editable,
                                  onPressed: editable
                                      ? () => setState(() {
                                          siteLinks.removeAt(i);
                                          dirtySite = true;
                                        })
                                      : null,
                                  child: Icon(
                                    LucideIcons.x,
                                    size: 14,
                                    color: kb.fgMuted,
                                  ),
                                ),
                              ),
                            ),
                      ],
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
        _buildStickyFooter(
          context,
          dirtyFlag: dirtySite,
          unsavedLabel: '未保存站点修改',
          actions: <Widget>[
            if (site?['currentVersionId'] != null)
              ShadButton.ghost(
                size: ShadButtonSize.sm,
                enabled: editable,
                foregroundColor: kb.danger,
                hoverForegroundColor: kb.danger,
                onPressed: editable ? _withdraw : null,
                leading: const Icon(LucideIcons.undo2, size: 13),
                child: const Text('撤回站点'),
              ),
            ShadButton.outline(
              size: ShadButtonSize.sm,
              enabled: editable && site != null,
              onPressed: editable && site != null ? () => _preview(true) : null,
              leading: const Icon(LucideIcons.eye, size: 13),
              child: const Text('预览并发布'),
            ),
            ShadButton(
              size: ShadButtonSize.sm,
              enabled: editable,
              onPressed: editable ? _saveSite : null,
              leading: const Icon(LucideIcons.save, size: 13),
              child: const Text('保存资料'),
            ),
          ],
        ),
      ],
    );
  }

  Widget _postFilters(BuildContext context) {
    final kb = context.kb;
    return LayoutBuilder(
      builder: (context, constraints) {
        final searchField = Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: <Widget>[
            ShadInput(
              key: const ValueKey('blog-post-search'),
              controller: query,
              leading: Icon(LucideIcons.search, size: 14, color: kb.fgFaint),
              placeholder: const Text('搜索文章标题'),
              onSubmitted: (_) => _searchPosts(),
            ),
            if (_postsQueryTooLong)
              Padding(
                padding: const EdgeInsets.only(top: 4, left: 2),
                child: Text(
                  '搜索内容最多 100 个字符。',
                  style: kb.uiTextStyle(fontSize: 11.5, color: kb.danger),
                ),
              ),
          ],
        );
        final statusField = Semantics(
          label: '文章状态',
          child: ShadSelect<BlogPostStatus>(
            key: const ValueKey('blog-post-status'),
            controller: _statusSelectController,
            initialValue: _postStatus,
            minWidth: 132,
            onChanged: (status) {
              if (status == null || status == _postStatus) return;
              setState(() => _postStatus = status);
              page = 1;
              unawaited(_reloadPosts());
            },
            selectedOptionBuilder: (context, value) =>
                Text(_postStatusLabels[value]!),
            options: <Widget>[
              for (final entry in _postStatusLabels.entries)
                ShadOption<BlogPostStatus>(
                  value: entry.key,
                  child: Text(entry.value),
                ),
            ],
          ),
        );
        if (constraints.maxWidth < 460) {
          return Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: <Widget>[
              searchField,
              const SizedBox(height: 8),
              statusField,
            ],
          );
        }
        return Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: <Widget>[
            Expanded(child: searchField),
            const SizedBox(width: 12),
            statusField,
          ],
        );
      },
    );
  }

  Widget _postRow(BuildContext context, Map item, {required bool editable}) {
    final kb = context.kb;
    final sourceDoc = item['sourceDocumentId'] as String?;
    final publicPath = _publishedPostPath(item);
    final status = item['currentVersionId'] != null
        ? BlogPostStatus.published
        : item['fixedSlug'] != null
        ? BlogPostStatus.withdrawn
        : BlogPostStatus.unpublished;
    final statusTone = switch (status) {
      BlogPostStatus.published => KbStatusTone.success,
      BlogPostStatus.withdrawn => KbStatusTone.warning,
      BlogPostStatus.unpublished || BlogPostStatus.all => KbStatusTone.neutral,
    };
    final publishedTime = _formatPublishTime(item['publishedAt']);
    final tags = (item['metadata']['tags'] as List? ?? const [])
        .whereType<Map>()
        .map((tag) => '#${tag['name']}')
        .toList();
    final metaParts = <String>[
      if (publishedTime != null) '发布于 $publishedTime',
      if (tags.isNotEmpty) tags.join(' '),
    ];
    final isSelected = sourceDoc != null && sourceDoc == sourceId;

    return _BlogPostRowTile(
      key: ValueKey('blog-post-row-${item['id']}'),
      selected: isSelected,
      onTap: !editable || sourceDoc == null
          ? null
          : () async {
              if (!await canLeave()) return;
              try {
                await _loadSource(sourceDoc);
              } catch (e) {
                if (mounted) setState(() => error = '$e');
              }
            },
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 11),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            Row(
              children: <Widget>[
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: <Widget>[
                      Row(
                        children: <Widget>[
                          Flexible(
                            child: Text(
                              '${item['metadata']['title']}',
                              overflow: TextOverflow.ellipsis,
                              style: kb.uiTextStyle(
                                fontSize: 13.5,
                                fontWeight: FontWeight.w500,
                                color: kb.fg,
                              ),
                            ),
                          ),
                          const SizedBox(width: 8),
                          KbStatusPill(
                            label: _postStatusLabels[status]!,
                            tone: statusTone,
                          ),
                        ],
                      ),
                      if (metaParts.isNotEmpty) ...<Widget>[
                        const SizedBox(height: 3),
                        Text(
                          metaParts.join(' · '),
                          style: kb.uiTextStyle(
                            fontSize: 11.5,
                            color: kb.fgMuted,
                          ),
                        ),
                      ],
                    ],
                  ),
                ),
                if (sourceDoc != null)
                  Icon(LucideIcons.chevronRight, size: 15, color: kb.fgFaint),
              ],
            ),
            if (publicPath != null ||
                (sourceDoc != null && widget.onOpenDocument != null) ||
                status == BlogPostStatus.published) ...<Widget>[
              const SizedBox(height: 8),
              Wrap(
                spacing: 6,
                runSpacing: 6,
                children: <Widget>[
                  if (publicPath != null)
                    ShadButton.outline(
                      size: ShadButtonSize.sm,
                      onPressed: () => _usePublicLink(publicPath, copy: false),
                      leading: const Icon(LucideIcons.externalLink, size: 12.5),
                      child: const Text('打开公开页面'),
                    ),
                  if (sourceDoc != null && widget.onOpenDocument != null)
                    ShadButton.outline(
                      size: ShadButtonSize.sm,
                      onPressed: () => widget.onOpenDocument!(sourceDoc),
                      leading: const Icon(LucideIcons.fileText, size: 12.5),
                      child: const Text('打开源页面'),
                    ),
                  if (status == BlogPostStatus.published)
                    ShadButton.ghost(
                      size: ShadButtonSize.sm,
                      enabled:
                          editable && !_postsLoading && _postsError == null,
                      foregroundColor: kb.danger,
                      hoverForegroundColor: kb.danger,
                      onPressed:
                          !editable || _postsLoading || _postsError != null
                          ? null
                          : () => _withdraw(article: item),
                      leading: const Icon(LucideIcons.undo2, size: 12.5),
                      child: const Text('撤回'),
                    ),
                ],
              ),
            ],
          ],
        ),
      ),
    );
  }

  Widget _buildPostsTab(BuildContext context, {required bool editable}) {
    final kb = context.kb;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        Expanded(
          child: SingleChildScrollView(
            padding: const EdgeInsets.symmetric(horizontal: 36, vertical: 28),
            child: Center(
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 760),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: <Widget>[
                    Text(
                      '文章管理',
                      style: kb.serifTextStyle(
                        fontSize: 22,
                        fontWeight: FontWeight.w600,
                        height: 1.3,
                        letterSpacing: -0.2,
                        color: kb.fg,
                      ),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      '筛选文章状态与标题，管理每篇文章的公开信息与附件下载权限。',
                      style: kb.uiTextStyle(
                        fontSize: 13,
                        height: 1.5,
                        color: kb.fgMuted,
                      ),
                    ),
                    const SizedBox(height: 20),
                    _postFilters(context),
                    const SizedBox(height: 14),
                    if (_postsError case final issue?)
                      Container(
                        margin: const EdgeInsets.only(bottom: 14),
                        padding: const EdgeInsets.symmetric(
                          horizontal: 12,
                          vertical: 10,
                        ),
                        decoration: BoxDecoration(
                          color: kb.dangerTint,
                          borderRadius: kb.borderRadiusSurface,
                          border: Border.all(
                            color: kb.danger.withValues(alpha: 0.28),
                          ),
                        ),
                        child: Row(
                          children: <Widget>[
                            Icon(
                              LucideIcons.circleAlert,
                              size: 15,
                              color: kb.danger,
                            ),
                            const SizedBox(width: 8),
                            Expanded(
                              child: Text(
                                issue,
                                style: kb.uiTextStyle(
                                  fontSize: 12.5,
                                  color: kb.danger,
                                ),
                              ),
                            ),
                            ShadButton.outline(
                              size: ShadButtonSize.sm,
                              onPressed: _reloadPosts,
                              child: const Text('重试读取文章'),
                            ),
                          ],
                        ),
                      )
                    else if (_postsLoading && posts.isEmpty)
                      KbSkeleton(
                        enabled: true,
                        child: SettingsGroup(
                          title: '文章列表',
                          children: <Widget>[
                            for (var i = 0; i < 3; i++)
                              const SettingsRow(
                                title: '正在加载已发布文章标题',
                                description: '发布于 2026年11月24日 12:00',
                                trailing: SizedBox(width: 56, height: 22),
                              ),
                          ],
                        ),
                      )
                    else if (!_postsLoading && posts.isEmpty)
                      Container(
                        margin: const EdgeInsets.only(bottom: 14),
                        decoration: BoxDecoration(
                          color: kb.surface,
                          borderRadius: kb.borderRadiusGroup,
                          boxShadow: kb.shadowCard,
                        ),
                        child: const KbEmptyState(
                          icon: LucideIcons.fileText,
                          title: '没有符合当前条件的文章。',
                          description: '调整筛选条件，或从知识库页面中进入博客发布。',
                        ),
                      )
                    else
                      SettingsGroup(
                        title: '文章列表',
                        children: <Widget>[
                          for (final item in posts.whereType<Map>())
                            _postRow(context, item, editable: editable),
                        ],
                      ),
                    Row(
                      children: <Widget>[
                        Text(
                          _postsLoading ? '正在读取文章…' : '共 $total 篇',
                          style: kb.uiTextStyle(
                            fontSize: 12,
                            color: kb.fgMuted,
                          ),
                        ),
                        const Spacer(),
                        ShadButton.outline(
                          size: ShadButtonSize.sm,
                          enabled: !_postsLoading && page > 1,
                          onPressed: !_postsLoading && page > 1
                              ? () {
                                  page--;
                                  _reloadPosts();
                                }
                              : null,
                          child: const Text('上一页'),
                        ),
                        Padding(
                          padding: const EdgeInsets.symmetric(horizontal: 10),
                          child: Text(
                            '$page',
                            style: kb.uiTextStyle(
                              fontSize: 12,
                              color: kb.fgMuted,
                            ),
                          ),
                        ),
                        ShadButton.outline(
                          size: ShadButtonSize.sm,
                          enabled:
                              !_postsLoading && page * _postPageSize < total,
                          onPressed:
                              !_postsLoading && page * _postPageSize < total
                              ? () {
                                  page++;
                                  _reloadPosts();
                                }
                              : null,
                          child: const Text('下一页'),
                        ),
                      ],
                    ),
                    const SizedBox(height: 22),
                    if (sourceId != null)
                      ..._buildPostEditor(context, editable: editable)
                    else
                      Container(
                        decoration: BoxDecoration(
                          color: kb.surface,
                          borderRadius: kb.borderRadiusGroup,
                          boxShadow: kb.shadowCard,
                        ),
                        child: const KbEmptyState(
                          icon: LucideIcons.bookOpen,
                          title: '选择一篇文章，或从文档进入发布。',
                          description: '点击上方列表中的文章，即可编辑公开标题、摘要、标签与附件下载权限。',
                        ),
                      ),
                  ],
                ),
              ),
            ),
          ),
        ),
        if (sourceId != null)
          _buildStickyFooter(
            context,
            dirtyFlag: dirtyPost,
            unsavedLabel: '未保存文章修改',
            actions: <Widget>[
              if (widget.onOpenDocument != null)
                ShadButton.ghost(
                  size: ShadButtonSize.sm,
                  onPressed: () async {
                    if (await canLeave()) {
                      widget.onOpenDocument!(sourceId!);
                    }
                  },
                  leading: const Icon(LucideIcons.fileText, size: 13),
                  child: const Text('打开源文档'),
                ),
              if (post case final published?
                  when published['currentVersionId'] != null)
                ShadButton.ghost(
                  size: ShadButtonSize.sm,
                  enabled: editable,
                  foregroundColor: kb.danger,
                  hoverForegroundColor: kb.danger,
                  onPressed: editable
                      ? () => _withdraw(article: published)
                      : null,
                  leading: const Icon(LucideIcons.undo2, size: 13),
                  child: const Text('撤回文章'),
                ),
              ShadButton.outline(
                size: ShadButtonSize.sm,
                enabled: editable && post != null,
                onPressed: editable && post != null
                    ? () => _preview(false)
                    : null,
                leading: const Icon(LucideIcons.eye, size: 13),
                child: const Text('预览并发布'),
              ),
              ShadButton(
                size: ShadButtonSize.sm,
                enabled: editable,
                onPressed: editable ? _savePost : null,
                leading: const Icon(LucideIcons.save, size: 13),
                child: const Text('保存资料'),
              ),
            ],
          ),
      ],
    );
  }

  List<Widget> _buildPostEditor(
    BuildContext context, {
    required bool editable,
  }) {
    final kb = context.kb;
    final orphanedIds = downloadAssetIds
        .where((id) => !attachments.any((item) => item['id'] == id))
        .toList();

    return <Widget>[
      Row(
        children: <Widget>[
          Text(
            '发布资料',
            style: kb.serifTextStyle(
              fontSize: 20,
              fontWeight: FontWeight.w600,
              color: kb.fg,
            ),
          ),
          const SizedBox(width: 8),
          if (dirtyPost)
            const KbStatusPill(
              label: '未保存',
              tone: KbStatusTone.warning,
              showDot: true,
            ),
          const Spacer(),
          if (_publishedPostPath(post) case final path?)
            _publicActions(path, isSite: false),
        ],
      ),
      const SizedBox(height: 12),
      SettingsGroup(
        title: '文章信息',
        children: <Widget>[
          _fieldBlock(
            context,
            '标题',
            title,
            placeholder: '公开文章标题',
            inputKey: const ValueKey('blog-post-title'),
          ),
          _fieldBlock(
            context,
            '网址标识',
            slug,
            helper: post?['fixedSlug'] != null ? '已发布后网址标识不可更改' : '小写字母、数字和连字符',
            readOnly: post?['fixedSlug'] != null,
            inputKey: const ValueKey('blog-post-slug'),
          ),
          _fieldBlock(
            context,
            '摘要',
            summary,
            placeholder: '显示在博客列表中的简短摘要',
            maxLines: 4,
          ),
          SettingsRow(
            title: '置顶',
            description: '在博客首页列表中优先展示此文章。',
            trailing: ShadSwitch(
              value: pinned,
              enabled: editable,
              onChanged: !editable
                  ? null
                  : (v) => setState(() {
                      pinned = v;
                      dirtyPost = true;
                    }),
            ),
          ),
        ],
      ),
      SettingsGroup(
        title: '标签与封面',
        children: <Widget>[
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 11),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: <Widget>[
                Row(
                  children: <Widget>[
                    Expanded(
                      child: Text(
                        '文章标签',
                        style: kb.uiTextStyle(
                          fontSize: 13,
                          fontWeight: FontWeight.w500,
                          color: kb.fg,
                        ),
                      ),
                    ),
                    ShadButton.ghost(
                      size: ShadButtonSize.sm,
                      enabled: editable,
                      onPressed: editable ? _selectExistingTag : null,
                      child: const Text('选择已有'),
                    ),
                    const SizedBox(width: 4),
                    ShadButton.outline(
                      size: ShadButtonSize.sm,
                      enabled: editable,
                      onPressed: editable ? _addTag : null,
                      leading: const Icon(LucideIcons.plus, size: 13),
                      child: const Text('添加标签'),
                    ),
                  ],
                ),
                const SizedBox(height: 8),
                if (postTags.isEmpty)
                  Text(
                    '尚未添加标签。',
                    style: kb.uiTextStyle(fontSize: 12, color: kb.fgFaint),
                  )
                else
                  Wrap(
                    spacing: 6,
                    runSpacing: 6,
                    children: <Widget>[
                      for (final tag in postTags)
                        Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 9,
                            vertical: 4,
                          ),
                          decoration: BoxDecoration(
                            color: kb.subtle,
                            borderRadius: kb.borderRadiusMenuItem,
                          ),
                          child: Row(
                            mainAxisSize: MainAxisSize.min,
                            children: <Widget>[
                              Text(
                                '#${tag['name']}',
                                style: kb.uiTextStyle(
                                  fontSize: 12,
                                  fontWeight: FontWeight.w500,
                                  color: kb.fg,
                                ),
                              ),
                              if (editable) ...<Widget>[
                                const SizedBox(width: 4),
                                GestureDetector(
                                  onTap: () => setState(() {
                                    postTags.remove(tag);
                                    dirtyPost = true;
                                  }),
                                  child: MouseRegion(
                                    cursor: SystemMouseCursors.click,
                                    child: Icon(
                                      LucideIcons.x,
                                      size: 12,
                                      color: kb.fgMuted,
                                    ),
                                  ),
                                ),
                              ],
                            ],
                          ),
                        ),
                    ],
                  ),
              ],
            ),
          ),
          SettingsRow(
            leading: Icon(LucideIcons.image, size: 16, color: kb.fgMuted),
            title: '封面',
            description: coverAssetId == null ? '未设置封面图。' : '已上传文章封面图。',
            trailing: Wrap(
              spacing: 6,
              children: <Widget>[
                ShadButton.outline(
                  size: ShadButtonSize.sm,
                  enabled: editable,
                  onPressed: editable ? () => _pickImage(false) : null,
                  leading: const Icon(LucideIcons.image, size: 13),
                  child: Text(coverAssetId == null ? '上传封面' : '更换封面'),
                ),
                if (coverAssetId != null)
                  ShadButton.ghost(
                    size: ShadButtonSize.sm,
                    enabled: editable,
                    foregroundColor: kb.danger,
                    hoverForegroundColor: kb.danger,
                    onPressed: editable
                        ? () => setState(() {
                            coverAssetId = null;
                            dirtyPost = true;
                          })
                        : null,
                    child: const Text('移除封面'),
                  ),
              ],
            ),
          ),
        ],
      ),
      SettingsGroup(
        title: '附件下载权限',
        footer: '正文中的图片与图表会公开；只有勾选的附件允许公开下载。',
        children: <Widget>[
          if (attachments.isEmpty && orphanedIds.isEmpty)
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 14),
              child: Text(
                '正文中没有附件。',
                style: kb.uiTextStyle(fontSize: 12.5, color: kb.fgFaint),
              ),
            ),
          for (final item in attachments)
            SettingsRow(
              key: ValueKey('blog-attachment-${item['id']}'),
              leading: ShadCheckbox(
                value: downloadAssetIds.contains(item['id']),
                enabled: editable,
                onChanged: !editable
                    ? null
                    : (v) => setState(() {
                        if (v) {
                          downloadAssetIds.add(item['id']!);
                        } else {
                          downloadAssetIds.remove(item['id']);
                        }
                        dirtyPost = true;
                      }),
              ),
              title: item['filename']!,
              onTap: !editable
                  ? null
                  : () => setState(() {
                      if (downloadAssetIds.contains(item['id'])) {
                        downloadAssetIds.remove(item['id']);
                      } else {
                        downloadAssetIds.add(item['id']!);
                      }
                      dirtyPost = true;
                    }),
              trailing: KbStatusPill(
                label: downloadAssetIds.contains(item['id']) ? '允许公开下载' : '私有',
                tone: downloadAssetIds.contains(item['id'])
                    ? KbStatusTone.success
                    : KbStatusTone.neutral,
              ),
            ),
          for (final id in orphanedIds)
            SettingsRow(
              leading: Icon(
                LucideIcons.triangleAlert,
                size: 15,
                color: kb.warning,
              ),
              title: '历史授权附件已不在当前正文',
              description: id,
              trailing: ShadButton.outline(
                size: ShadButtonSize.sm,
                enabled: editable,
                onPressed: editable
                    ? () => setState(() {
                        downloadAssetIds.remove(id);
                        dirtyPost = true;
                      })
                    : null,
                child: const Text('移除授权'),
              ),
            ),
        ],
      ),
    ];
  }

  Widget _buildLoadingSkeleton() => SingleChildScrollView(
    padding: const EdgeInsets.symmetric(horizontal: 32, vertical: 24),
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
                  SettingsRow(title: '站点标识', description: 'my-knowledge-base'),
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

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final editable =
        !busy &&
        pendingAction == null &&
        pendingDraft == null &&
        pendingUploadBytes == null &&
        !tagNeedsRefresh;

    return _wrapShad(
      context,
      ColoredBox(
        color: kb.paper,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            _buildTopbar(context),
            _buildUnderlineTabs(context),
            if (error != null) _buildErrorBanner(context),
            if (loading)
              Expanded(child: _buildLoadingSkeleton())
            else
              Expanded(
                child: IndexedStack(
                  index: _activeTab,
                  children: <Widget>[
                    _buildSiteTab(context, editable: editable),
                    _buildPostsTab(context, editable: editable),
                    BlogTagManager(
                      api: service,
                      blocked:
                          dirty ||
                          pendingAction != null ||
                          pendingDraft != null ||
                          pendingUploadBytes != null,
                      onBusyChanged: (value) {
                        if (mounted) setState(() => busy = value);
                      },
                      onNeedsRefreshChanged: (value) {
                        if (mounted) setState(() => tagNeedsRefresh = value);
                      },
                      onChanged: () async {
                        await _reloadPosts();
                        if (sourceId != null && !dirtyPost) {
                          await _loadSource(sourceId!);
                        }
                      },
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
          child: Container(
            padding: const EdgeInsets.fromLTRB(2, 10, 2, 9),
            margin: const EdgeInsets.only(right: 22),
            decoration: BoxDecoration(
              border: Border(
                bottom: BorderSide(
                  color: widget.selected ? kb.accent : Colors.transparent,
                  width: 2,
                ),
              ),
            ),
            child: Text(
              widget.label,
              style: kb.uiTextStyle(
                fontSize: 13,
                fontWeight: widget.selected ? FontWeight.w600 : FontWeight.w400,
                color: fg,
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _BlogPostRowTile extends StatefulWidget {
  const _BlogPostRowTile({
    super.key,
    required this.selected,
    required this.onTap,
    required this.child,
  });

  final bool selected;
  final VoidCallback? onTap;
  final Widget child;

  @override
  State<_BlogPostRowTile> createState() => _BlogPostRowTileState();
}

class _BlogPostRowTileState extends State<_BlogPostRowTile> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final interactive = widget.onTap != null;
    final bg = widget.selected
        ? kb.tint.withValues(alpha: 0.55)
        : _hovered && interactive
        ? kb.hover
        : Colors.transparent;

    return MouseRegion(
      cursor: interactive ? SystemMouseCursors.click : SystemMouseCursors.basic,
      onEnter: (_) => setState(() => _hovered = true),
      onExit: (_) => setState(() => _hovered = false),
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTap: widget.onTap,
        child: ColoredBox(color: bg, child: widget.child),
      ),
    );
  }
}
