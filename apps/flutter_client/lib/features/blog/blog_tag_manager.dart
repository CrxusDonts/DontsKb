// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../app/responsive_layout.dart';
import '../../app/workspace_theme.dart';
import '../../ui/core/ui_core.dart';
import 'blog_api.dart';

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
    final kb = context.kb;
    final confirmed = await showDialog<bool>(
      context: context,
      barrierColor: kb.scrim,
      builder: (dialogContext) => ensureKbShadTheme(
        dialogContext,
        child: ShadDialog.alert(
          title: const Text('确认修改标签？'),
          description: Text('将修改本批 ${posts.length} 篇文章的发布草稿，已公开版本需重新发布后才会改变。'),
          actions: <Widget>[
            ShadButton.outline(
              size: ShadButtonSize.sm,
              onPressed: () => Navigator.pop(dialogContext, false),
              child: const Text('取消'),
            ),
            action == 'remove'
                ? ShadButton.destructive(
                    size: ShadButtonSize.sm,
                    onPressed: () => Navigator.pop(dialogContext, true),
                    child: const Text('确认修改'),
                  )
                : ShadButton(
                    size: ShadButtonSize.sm,
                    onPressed: () => Navigator.pop(dialogContext, true),
                    child: const Text('确认修改'),
                  ),
          ],
        ),
      ),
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

  @override
  void dispose() {
    generation++;
    query.dispose();
    rename.dispose();
    _mergeSelectController.dispose();
    super.dispose();
  }

  Widget _noticeBox(
    BuildContext context, {
    required String text,
    required KbStatusTone tone,
    Widget? actionWidget,
  }) {
    final kb = context.kb;
    final (Color bg, Color fg, Color border, IconData icon) = switch (tone) {
      KbStatusTone.danger => (
        kb.dangerTint,
        kb.danger,
        kb.danger.withValues(alpha: 0.28),
        LucideIcons.circleAlert,
      ),
      KbStatusTone.warning => (
        kb.warningTint,
        kb.warning,
        kb.warning.withValues(alpha: 0.28),
        LucideIcons.triangleAlert,
      ),
      KbStatusTone.success => (
        kb.successTint,
        kb.success,
        kb.success.withValues(alpha: 0.28),
        LucideIcons.circleCheck,
      ),
      _ => (kb.well, kb.fgMuted, kb.hairline, LucideIcons.info),
    };
    return Container(
      margin: const EdgeInsets.only(bottom: 12),
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: kb.borderRadiusTile,
        border: Border.all(color: border, width: 0.5),
      ),
      child: Row(
        children: <Widget>[
          Icon(icon, size: 15, color: fg),
          const SizedBox(width: 8),
          Expanded(
            child: Text(
              text,
              style: kb.uiTextStyle(fontSize: 12.5, height: 1.45, color: fg),
            ),
          ),
          if (actionWidget != null) ...<Widget>[
            const SizedBox(width: 10),
            actionWidget,
          ],
        ],
      ),
    );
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
                  _noticeBox(
                    context,
                    text: '请先保存或放弃当前未保存表单。',
                    tone: KbStatusTone.warning,
                  ),
                Row(
                  children: <Widget>[
                    Expanded(
                      child: ShadInput(
                        controller: query,
                        leading: Icon(
                          LucideIcons.search,
                          size: 14,
                          color: kb.fgFaint,
                        ),
                        placeholder: const Text('搜索标签'),
                        onSubmitted: (_) {
                          if (busy && reading != _TagRead.catalog) return;
                          page = 1;
                          _loadCatalog();
                        },
                      ),
                    ),
                    const SizedBox(width: 8),
                    Tooltip(
                      message: '搜索标签',
                      child: ShadButton.outline(
                        size: ShadButtonSize.sm,
                        enabled: !busy,
                        onPressed: busy
                            ? null
                            : () {
                                page = 1;
                                _loadCatalog();
                              },
                        leading: const Icon(LucideIcons.search, size: 13),
                        child: const Text('搜索'),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 14),
                if (error != null)
                  _noticeBox(
                    context,
                    text: error!,
                    tone: needsRefresh
                        ? KbStatusTone.warning
                        : noticeSuccess
                        ? KbStatusTone.success
                        : KbStatusTone.danger,
                    actionWidget: needsRefresh
                        ? ShadButton(
                            size: ShadButtonSize.sm,
                            enabled: !busy,
                            onPressed: busy ? null : _refresh,
                            child: const Text('重新读取并核对'),
                          )
                        : null,
                  ),
                if (reading == _TagRead.catalog && tags.isEmpty)
                  KbSkeleton(
                    enabled: true,
                    child: SettingsGroup(
                      title: '全部标签',
                      children: <Widget>[
                        for (var i = 0; i < 3; i++)
                          const SettingsRow(
                            title: '#标签加载中',
                            description: 'tag-slug · 3 篇',
                            trailing: SizedBox(width: 88, height: 26),
                          ),
                      ],
                    ),
                  )
                else if (tags.isEmpty && error == null)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 14),
                    child: KbGlassPanel(
                      radius: kb.radiusPanel,
                      enableBlur: false,
                      child: const KbEmptyState(
                        icon: LucideIcons.tag,
                        title: '暂无标签',
                        description: '在文章发布资料中添加标签后，会显示在这里。',
                      ),
                    ),
                  )
                else if (tags.isNotEmpty)
                  SettingsGroup(
                    title: '标签目录',
                    trailing: reading == _TagRead.catalog
                        ? KbLoadingStatus(
                            '正在更新…',
                            style: kb.uiTextStyle(
                              fontSize: 12,
                              color: kb.fgMuted,
                            ),
                          )
                        : null,
                    children: <Widget>[
                      for (final raw in tags.whereType<Map>())
                        SettingsRow(
                          key: ValueKey('blog-tag-${raw['slug']}'),
                          leading: Icon(
                            LucideIcons.hash,
                            size: 15,
                            color: selectedSlug == raw['slug']
                                ? kb.amber
                                : kb.fgMuted,
                          ),
                          title: '#${raw['name']}',
                          description: '${raw['slug']} · ${raw['count']} 篇',
                          onTap: canSelectTag
                              ? () => _open(raw, 'inspect')
                              : null,
                          trailing: compact
                              ? PopupMenuButton<String>(
                                  key: ValueKey('blog-tag-menu-${raw['slug']}'),
                                  tooltip: '标签操作',
                                  enabled: canSelectTag,
                                  padding: EdgeInsets.zero,
                                  icon: Icon(
                                    LucideIcons.ellipsis,
                                    size: 16,
                                    color: kb.fgMuted,
                                  ),
                                  onSelected: (value) => _open(raw, value),
                                  itemBuilder: (menuContext) =>
                                      <PopupMenuEntry<String>>[
                                        kbPopupMenuItem<String>(
                                          menuContext,
                                          value: 'inspect',
                                          icon: LucideIcons.fileText,
                                          label: '关联文章',
                                        ),
                                        kbPopupMenuItem<String>(
                                          menuContext,
                                          value: 'rename',
                                          icon: LucideIcons.pencil,
                                          label: '重命名',
                                        ),
                                        kbPopupMenuItem<String>(
                                          menuContext,
                                          value: 'merge',
                                          icon: LucideIcons.gitMerge,
                                          label: '合并',
                                        ),
                                        kbPopupMenuItem<String>(
                                          menuContext,
                                          value: 'remove',
                                          icon: LucideIcons.trash2,
                                          label: '移除',
                                          destructive: true,
                                        ),
                                      ],
                                )
                              : Wrap(
                                  spacing: 2,
                                  children: <Widget>[
                                    Tooltip(
                                      message: '查看关联文章',
                                      child: ShadButton.ghost(
                                        size: ShadButtonSize.sm,
                                        padding: const EdgeInsets.symmetric(
                                          horizontal: 8,
                                        ),
                                        enabled: canSelectTag,
                                        onPressed: canSelectTag
                                            ? () => _open(raw, 'inspect')
                                            : null,
                                        child: const Text('关联文章'),
                                      ),
                                    ),
                                    Tooltip(
                                      message: '重命名',
                                      child: ShadButton.ghost(
                                        size: ShadButtonSize.sm,
                                        padding: const EdgeInsets.symmetric(
                                          horizontal: 8,
                                        ),
                                        enabled: canSelectTag,
                                        onPressed: canSelectTag
                                            ? () => _open(raw, 'rename')
                                            : null,
                                        child: const Text('重命名'),
                                      ),
                                    ),
                                    Tooltip(
                                      message: '合并',
                                      child: ShadButton.ghost(
                                        size: ShadButtonSize.sm,
                                        padding: const EdgeInsets.symmetric(
                                          horizontal: 8,
                                        ),
                                        enabled: canSelectTag,
                                        onPressed: canSelectTag
                                            ? () => _open(raw, 'merge')
                                            : null,
                                        child: const Text('合并'),
                                      ),
                                    ),
                                    Tooltip(
                                      message: '移除',
                                      child: ShadButton.ghost(
                                        size: ShadButtonSize.sm,
                                        padding: const EdgeInsets.symmetric(
                                          horizontal: 8,
                                        ),
                                        enabled: canSelectTag,
                                        foregroundColor: kb.danger,
                                        hoverForegroundColor: kb.danger,
                                        onPressed: canSelectTag
                                            ? () => _open(raw, 'remove')
                                            : null,
                                        child: const Text('移除'),
                                      ),
                                    ),
                                  ],
                                ),
                        ),
                    ],
                  ),
                Row(
                  children: <Widget>[
                    if (reading == _TagRead.catalog)
                      KbLoadingStatus(
                        '正在读取标签…',
                        style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted),
                      )
                    else
                      Text(
                        '共 $total 个标签',
                        style: kb
                            .uiTextStyle(fontSize: 12, color: kb.fgMuted)
                            .copyWith(
                              fontFeatures: const [
                                FontFeature.tabularFigures(),
                              ],
                            ),
                      ),
                    const Spacer(),
                    ShadButton.outline(
                      size: ShadButtonSize.sm,
                      enabled: !busy && page > 1,
                      onPressed: busy || page <= 1
                          ? null
                          : () {
                              page--;
                              _loadCatalog();
                            },
                      child: const Text('上一页'),
                    ),
                    Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 10),
                      child: Text(
                        '$page',
                        style: kb
                            .uiTextStyle(fontSize: 12, color: kb.fgMuted)
                            .copyWith(
                              fontFeatures: const [
                                FontFeature.tabularFigures(),
                              ],
                            ),
                      ),
                    ),
                    ShadButton.outline(
                      size: ShadButtonSize.sm,
                      enabled: !busy && page * 50 < total,
                      onPressed: busy || page * 50 >= total
                          ? null
                          : () {
                              page++;
                              _loadCatalog();
                            },
                      child: const Text('下一页'),
                    ),
                  ],
                ),
                if (selectedSlug != null) ...<Widget>[
                  const SizedBox(height: 20),
                  SettingsGroup(
                    title: '#$selectedName · 关联文章',
                    trailing: Tooltip(
                      message: '关闭关联文章',
                      child: ShadButton.ghost(
                        height: 24,
                        width: 24,
                        padding: EdgeInsets.zero,
                        enabled: !busy || reading == _TagRead.posts,
                        onPressed: busy && reading != _TagRead.posts
                            ? null
                            : () => setState(() {
                                generation++;
                                busy = false;
                                reading = null;
                                error = null;
                                selectedSlug = null;
                                action = null;
                                posts = [];
                                postTotal = null;
                                _postsSlug = null;
                              }),
                        child: Icon(LucideIcons.x, size: 14, color: kb.fgMuted),
                      ),
                    ),
                    children: <Widget>[
                      if (action == 'rename')
                        Padding(
                          padding: const EdgeInsets.all(14),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.stretch,
                            children: <Widget>[
                              Text(
                                '新名称（网址标识保持不变）',
                                style: kb.uiTextStyle(
                                  fontSize: 12.5,
                                  fontWeight: FontWeight.w500,
                                  color: kb.fg,
                                ),
                              ),
                              const SizedBox(height: 6),
                              ShadInput(
                                controller: rename,
                                maxLength: 50,
                                placeholder: const Text('输入新标签名称'),
                              ),
                            ],
                          ),
                        ),
                      if (action == 'merge')
                        Padding(
                          padding: const EdgeInsets.all(14),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.stretch,
                            children: <Widget>[
                              Text(
                                '目标标签（当前目录页）',
                                style: kb.uiTextStyle(
                                  fontSize: 12.5,
                                  fontWeight: FontWeight.w500,
                                  color: kb.fg,
                                ),
                              ),
                              const SizedBox(height: 6),
                              ShadSelect<String>(
                                controller: _mergeSelectController,
                                initialValue: mergeSlug,
                                placeholder: const Text('选择目标标签'),
                                onChanged: (v) => setState(() => mergeSlug = v),
                                selectedOptionBuilder: (context, value) {
                                  final matched = mergeCandidates.where(
                                    (tag) => tag['slug'] == value,
                                  );
                                  final label = matched.isNotEmpty
                                      ? '${matched.first['name']}'
                                      : value;
                                  return Text(label);
                                },
                                options: <Widget>[
                                  for (final tag in mergeCandidates)
                                    ShadOption<String>(
                                      value: tag['slug'] as String,
                                      child: Text('${tag['name']}'),
                                    ),
                                ],
                              ),
                            ],
                          ),
                        ),
                      if (action == 'remove')
                        Padding(
                          padding: const EdgeInsets.all(14),
                          child: Text(
                            '将从当前批次文章中移除此标签。',
                            style: kb.uiTextStyle(
                              fontSize: 12.5,
                              color: kb.warning,
                            ),
                          ),
                        ),
                      if (reading == _TagRead.posts && posts.isEmpty)
                        const KbDetailLoading(label: '正在加载关联文章…')
                      else if (posts.isEmpty && postTotal != null && !busy)
                        const Padding(
                          padding: EdgeInsets.all(14),
                          child: Text('当前批次没有关联文章。'),
                        )
                      else
                        for (final item in posts)
                          SettingsRow(
                            leading: Icon(
                              LucideIcons.fileText,
                              size: 14,
                              color: kb.fgMuted,
                            ),
                            title: '${item['metadata']['title']}',
                            trailing: KbStatusPill(
                              label: '修订 ${item['revision']}',
                              tone: KbStatusTone.neutral,
                            ),
                          ),
                      Padding(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 14,
                          vertical: 10,
                        ),
                        child: Wrap(
                          spacing: 8,
                          runSpacing: 8,
                          alignment: WrapAlignment.spaceBetween,
                          crossAxisAlignment: WrapCrossAlignment.center,
                          children: <Widget>[
                            if (reading == _TagRead.posts)
                              KbLoadingStatus(
                                '正在加载关联文章…',
                                style: kb.uiTextStyle(
                                  fontSize: 12,
                                  color: kb.fgMuted,
                                ),
                              )
                            else if (postTotal != null)
                              Text(
                                '共 $postTotal 篇',
                                style: kb
                                    .uiTextStyle(
                                      fontSize: 12,
                                      color: kb.fgMuted,
                                    )
                                    .copyWith(
                                      fontFeatures: const [
                                        FontFeature.tabularFigures(),
                                      ],
                                    ),
                              ),
                            Wrap(
                              spacing: 8,
                              runSpacing: 6,
                              crossAxisAlignment: WrapCrossAlignment.center,
                              children: <Widget>[
                                ShadButton.outline(
                                  size: ShadButtonSize.sm,
                                  enabled: !busy && postPage > 1,
                                  onPressed: busy || postPage <= 1
                                      ? null
                                      : () {
                                          postPage--;
                                          _loadPosts();
                                        },
                                  child: const Text('上一批'),
                                ),
                                Text(
                                  '$postPage',
                                  style: kb
                                      .uiTextStyle(
                                        fontSize: 12,
                                        color: kb.fgMuted,
                                      )
                                      .copyWith(
                                        fontFeatures: const [
                                          FontFeature.tabularFigures(),
                                        ],
                                      ),
                                ),
                                ShadButton.outline(
                                  size: ShadButtonSize.sm,
                                  enabled:
                                      !busy &&
                                      postPage * 100 < (postTotal ?? 0),
                                  onPressed:
                                      busy || postPage * 100 >= (postTotal ?? 0)
                                      ? null
                                      : () {
                                          postPage++;
                                          _loadPosts();
                                        },
                                  child: const Text('下一批'),
                                ),
                                if (action != 'inspect')
                                  action == 'remove'
                                      ? ShadButton.destructive(
                                          size: ShadButtonSize.sm,
                                          enabled:
                                              interactive &&
                                              _postsSlug == selectedSlug &&
                                              posts.isNotEmpty,
                                          onPressed:
                                              !interactive ||
                                                  _postsSlug != selectedSlug ||
                                                  posts.isEmpty
                                              ? null
                                              : _submit,
                                          child: const Text('移除此批标签'),
                                        )
                                      : ShadButton(
                                          size: ShadButtonSize.sm,
                                          enabled:
                                              interactive &&
                                              _postsSlug == selectedSlug &&
                                              posts.isNotEmpty,
                                          onPressed:
                                              !interactive ||
                                                  _postsSlug != selectedSlug ||
                                                  posts.isEmpty
                                              ? null
                                              : _submit,
                                          child: Text(
                                            action == 'merge'
                                                ? '合并此批标签'
                                                : '重命名此批标签',
                                          ),
                                        ),
                              ],
                            ),
                          ],
                        ),
                      ),
                    ],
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
