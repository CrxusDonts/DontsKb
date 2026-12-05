// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../app/responsive_layout.dart';
import '../../app/workspace_theme.dart';
import '../../ui/core/ui_core.dart';
import 'blog_api.dart';
import 'blog_tag_catalog_section.dart';
import 'blog_tag_posts_panel.dart';

enum _TagRead { catalog, posts }

class BlogTagManager extends StatefulWidget {
  const BlogTagManager({
    super.key,
    required this.api,
    required this.blocked,
    required this.onBusyChanged,
    required this.onNeedsRefreshChanged,
    required this.onChanged,
  });
  final BlogApi api;
  final bool blocked;
  final ValueChanged<bool> onBusyChanged;
  final ValueChanged<bool> onNeedsRefreshChanged;
  final Future<void> Function() onChanged;
  @override
  State<BlogTagManager> createState() => _BlogTagManagerState();
}

class _BlogTagManagerState extends State<BlogTagManager>
    with AutomaticKeepAliveClientMixin {
  @override
  bool get wantKeepAlive => true;
  final query = TextEditingController();
  final rename = TextEditingController();
  final _mergeSelectController = ShadSelectController<String>();
  List<dynamic> tags = [];
  List<dynamic> posts = [];
  int page = 1, total = 0, postPage = 1;
  int? postTotal;
  _TagRead? reading;
  bool busy = false, needsRefresh = false;
  String? error, selectedSlug, selectedName, action, mergeSlug, _postsSlug;
  bool noticeSuccess = false;
  int generation = 0;

  @override
  void initState() {
    super.initState();
    _loadCatalog();
  }

  @override
  void didUpdateWidget(covariant BlogTagManager oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.api.api != widget.api.api) {
      selectedSlug = null;
      selectedName = null;
      action = null;
      posts = [];
      tags = [];
      page = 1;
      busy = false;
      postTotal = null;
      _postsSlug = null;
      needsRefresh = false;
      mergeSlug = null;
      _mergeSelectController.value = {};
      _loadCatalog();
    }
  }

  Future<void> _loadCatalog() async {
    if (busy && reading != _TagRead.catalog) return;
    final token = ++generation;
    setState(() {
      reading = _TagRead.catalog;
      busy = true;
      error = null;
      noticeSuccess = false;
    });

    try {
      final result = await widget.api.tagPage(
        query: query.text.trim(),
        page: page,
      );
      if (mounted && token == generation) {
        setState(() {
          tags = result['items'] as List;
          total = result['total'] as int;
          if (mergeSlug != null &&
              !tags.whereType<Map>().any((tag) => tag['slug'] == mergeSlug)) {
            mergeSlug = null;
            _mergeSelectController.value = {};
          }
        });
      }
    } catch (e) {
      if (mounted && token == generation) {
        setState(() {
          error = '读取标签失败：$e';
          noticeSuccess = false;
        });
      }
    } finally {
      if (mounted && token == generation) {
        setState(() {
          busy = false;
          reading = null;
        });
      }
    }
  }

  Future<void> _open(Map raw, String kind) async {
    if ((busy && reading != _TagRead.posts) || widget.blocked || needsRefresh) {
      return;
    }
    setState(() {
      selectedSlug = raw['slug'] as String;
      selectedName = raw['name'] as String;
      rename.text = selectedName!;
      action = kind;
      postPage = 1;
      mergeSlug = null;
      _mergeSelectController.value = {};
    });
    await _loadPosts();
  }

  Future<void> _loadPosts() async {
    final slug = selectedSlug;
    if (slug == null) return;
    final token = ++generation;
    setState(() {
      reading = _TagRead.posts;
      busy = true;
      error = null;
      noticeSuccess = false;
    });

    try {
      final result = await widget.api.posts(
        tag: slug,
        page: postPage,
        pageSize: 100,
      );
      if (mounted && generation == token) {
        setState(() {
          posts = result['items'] as List;
          postTotal = result['total'] as int;
          _postsSlug = slug;
        });
      }
    } catch (e) {
      if (mounted && generation == token) {
        setState(() {
          if (_postsSlug != slug) {
            posts = [];
            postTotal = null;
            _postsSlug = null;
          }
          error = '读取关联文章失败：$e';
          noticeSuccess = false;
        });
      }
    } finally {
      if (mounted && generation == token) {
        setState(() {
          busy = false;
          reading = null;
        });
      }
    }
  }

  Future<void> _refresh() async {
    if (busy) return;
    setState(() {
      busy = true;
      error = null;
      noticeSuccess = false;
    });

    try {
      final catalog = await widget.api.tagPage(
        query: query.text.trim(),
        page: page,
      );
      final association = selectedSlug == null
          ? null
          : await widget.api.posts(
              tag: selectedSlug,
              page: postPage,
              pageSize: 100,
            );
      if (mounted) {
        setState(() {
          tags = catalog['items'] as List;
          total = catalog['total'] as int;
          if (association != null) {
            posts = association['items'] as List;
            postTotal = association['total'] as int;
            _postsSlug = selectedSlug;
          }
          needsRefresh = false;
          error = '已重新读取，请核对当前文章后再操作。';
          noticeSuccess = true;
        });
      }
      widget.onNeedsRefreshChanged(false);
    } catch (e) {
      if (mounted) {
        setState(() {
          error = '重新读取失败：$e';
          noticeSuccess = false;
        });
      }
    } finally {
      if (mounted) {
        setState(() => busy = false);
      }
    }
  }

  Future<void> _submit() async {
    if (busy ||
        widget.blocked ||
        needsRefresh ||
        selectedSlug == null ||
        _postsSlug != selectedSlug ||
        posts.isEmpty ||
        action == null ||
        action == 'inspect') {
      return;
    }
    Map<String, String>? replacement;
    if (action == 'rename') {
      final name = rename.text.trim();
      if (name.isEmpty || name.runes.length > 50) {
        setState(() {
          error = '名称须为 1 至 50 个字符。';
          noticeSuccess = false;
        });
        return;
      }
      replacement = {'name': name, 'slug': selectedSlug!};
    } else if (action == 'merge') {
      final matches = tags
          .whereType<Map>()
          .where((t) => t['slug'] == mergeSlug && t['slug'] != selectedSlug)
          .toList();
      if (matches.isEmpty) {
        setState(() {
          error = '请选择目标标签。';
          noticeSuccess = false;
        });
        return;
      }
      replacement = {
        'name': matches.first['name'] as String,
        'slug': matches.first['slug'] as String,
      };
    }
    final confirmed = await confirmBlogTagBatchDialog(
      context,
      postCount: posts.length,
      destructive: action == 'remove',
    );
    if (confirmed != true || !mounted) return;
    setState(() {
      busy = true;
      error = null;
      noticeSuccess = false;
    });
    widget.onBusyChanged(true);
    try {
      await widget.api.changeTags(
        slug: selectedSlug!,
        replacement: replacement,
        posts: [
          for (final post in posts)
            {'id': post['id'], 'baseRevision': post['revision']},
        ],
      );
      await widget.onChanged();
      final catalog = await widget.api.tagPage(
        query: query.text.trim(),
        page: page,
      );
      final association = await widget.api.posts(
        tag: selectedSlug,
        page: postPage,
        pageSize: 100,
      );
      if (mounted) {
        setState(() {
          tags = catalog['items'] as List;
          total = catalog['total'] as int;
          posts = association['items'] as List;
          postTotal = association['total'] as int;
          _postsSlug = selectedSlug;
          error = '本批发布草稿已更新，请核对剩余文章。';
          noticeSuccess = true;
        });
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          needsRefresh = true;
          error = '修改结果未确认或修订冲突，请先重新读取并核对：$e';
          noticeSuccess = false;
        });
      }
      widget.onNeedsRefreshChanged(true);
    } finally {
      if (mounted) {
        setState(() => busy = false);
        widget.onBusyChanged(false);
      }
    }
  }

  void _closePostsPanel() {
    setState(() {
      generation++;
      busy = false;
      reading = null;
      error = null;
      selectedSlug = null;
      action = null;
      posts = [];
      postTotal = null;
      _postsSlug = null;
    });
  }

  @override
  void dispose() {
    generation++;
    query.dispose();
    rename.dispose();
    _mergeSelectController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    super.build(context);
    final kb = context.kb;
    final compact = isCompactViewport(context);
    final interactive = !busy && !widget.blocked && !needsRefresh;
    final canSelectTag =
        (!busy || reading == _TagRead.posts) &&
        !widget.blocked &&
        !needsRefresh;
    final mergeCandidates = tags
        .whereType<Map>()
        .where((tag) => tag['slug'] != selectedSlug)
        .toList();

    return ensureKbShadTheme(
      context,
      child: SingleChildScrollView(
        padding: EdgeInsets.fromLTRB(
          compact ? 16 : 36,
          compact ? 18 : 28,
          compact ? 16 : 36,
          compact ? 108 : 28,
        ),
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 720),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: <Widget>[
                Text(
                  '标签管理',
                  style: kb.uiTextStyle(
                    fontSize: 22,
                    fontWeight: FontWeight.w700,
                    height: 1.25,
                    letterSpacing: -0.35,
                    color: kb.fg,
                  ),
                ),
                const SizedBox(height: 4),
                Text(
                  '标签变更只修改发布草稿；公开文章需重新发布。',
                  style: kb.uiTextStyle(
                    fontSize: 13,
                    height: 1.5,
                    color: kb.fgMuted,
                  ),
                ),
                const SizedBox(height: 20),
                if (widget.blocked)
                  const BlogTagNoticeBox(
                    text: '请先保存或放弃当前未保存表单。',
                    tone: KbStatusTone.warning,
                  ),
                BlogTagCatalogSection(
                  query: query,
                  tags: tags,
                  total: total,
                  page: page,
                  busy: busy,
                  readingCatalog: reading == _TagRead.catalog,
                  canSelectTag: canSelectTag,
                  compact: compact,
                  selectedSlug: selectedSlug,
                  error: error,
                  needsRefresh: needsRefresh,
                  noticeSuccess: noticeSuccess,
                  onSearchSubmit: () {
                    if (busy && reading != _TagRead.catalog) return;
                    page = 1;
                    _loadCatalog();
                  },
                  onSearchTap: () {
                    page = 1;
                    _loadCatalog();
                  },
                  onRefresh: _refresh,
                  onOpenTagAction: _open,
                  onPreviousPage: () {
                    page--;
                    _loadCatalog();
                  },
                  onNextPage: () {
                    page++;
                    _loadCatalog();
                  },
                ),
                if (selectedSlug != null) ...<Widget>[
                  const SizedBox(height: 20),
                  BlogTagPostsPanel(
                    selectedName: selectedName,
                    action: action,
                    renameController: rename,
                    mergeSelectController: _mergeSelectController,
                    mergeSlug: mergeSlug,
                    mergeCandidates: mergeCandidates,
                    posts: posts,
                    postPage: postPage,
                    postTotal: postTotal,
                    busy: busy,
                    readingPosts: reading == _TagRead.posts,
                    canSubmit:
                        interactive &&
                        _postsSlug == selectedSlug &&
                        posts.isNotEmpty,
                    onClose: _closePostsPanel,
                    onMergeSlugChanged: (v) => setState(() => mergeSlug = v),
                    onPreviousBatch: () {
                      postPage--;
                      _loadPosts();
                    },
                    onNextBatch: () {
                      postPage++;
                      _loadPosts();
                    },
                    onSubmit: _submit,
                  ),
                ],
              ],
            ),
          ),
        ),
      ),
    );
  }
}
