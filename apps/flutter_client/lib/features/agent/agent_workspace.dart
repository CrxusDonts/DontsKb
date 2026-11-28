import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:file_selector/file_selector.dart';
// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../app/workspace_shell.dart';
import '../../data/api_client.dart';
import '../../platform/file_saver.dart';
import '../../platform/window_chrome.dart';
import '../../ui/core/ui_core.dart';
import 'agent_controller.dart';
import 'agent_material_viewer.dart';
import 'agent_protocol.dart';
import 'agent_ui_kit.dart';
import 'agent_workspace_data.dart';
import 'agent_workspace_html.dart';
import 'agent_workspace_image.dart';
import 'agent_workspace_table.dart';
import 'agent_workspace_text.dart';

enum AgentWorkspaceArticleAction { create, insert }

typedef AgentWorkspaceArticleRequest = ({
  AgentWorkspaceArticleAction action,
  AgentWorkspaceArticleSource source,
});

enum AgentWorkspaceTab { outputs, files, terminal }

typedef AgentWorkspaceSelection = ({
  String taskId,
  AgentWorkspaceTab tab,
  String? outputId,
  String? filePath,
  String? proposalId,
});

/// Right-side Artifact & Diff split canvas (Scheme 2 Light Editorial Paper).
///
/// Features ONE crisp 44px single-row header (left: artifact filename + muted
/// `vN` chip or compact multi-item pills; right: `预览 | 源码`, compact `文件`
/// / `终端` switcher when multiple tabs exist, and concise action icons) over
/// a calm `kb.paper` / `kb.surface` canvas.
class AgentWorkspace extends StatefulWidget {
  const AgentWorkspace({
    super.key,
    required this.api,
    required this.controller,
    required this.initialTaskId,
    required this.onReviewProposal,
    this.isMaterialScopeCurrent,
    this.onOpenDocument,
    this.allowArticleActions = false,
    this.onClose,
    this.onArticleRequest,
    this.onModifyOutput,
    this.selection,
    this.onSelectionChanged,
    this.buildProposalReview,
  });

  final ApiClient api;
  final AgentController controller;
  final String initialTaskId;
  final Future<void> Function(Map<String, dynamic>) onReviewProposal;
  final bool Function()? isMaterialScopeCurrent;
  final void Function(String)? onOpenDocument;
  final bool allowArticleActions;
  final VoidCallback? onClose;
  final ValueChanged<AgentWorkspaceArticleRequest>? onArticleRequest;
  final void Function(Map<String, dynamic> task, Map<String, dynamic> output)?
  onModifyOutput;
  final AgentWorkspaceSelection? selection;
  final ValueChanged<AgentWorkspaceSelection>? onSelectionChanged;
  final Widget Function(Map<String, dynamic>, VoidCallback)?
  buildProposalReview;

  @override
  State<AgentWorkspace> createState() => _AgentWorkspaceState();
}

class _AgentWorkspaceState extends State<AgentWorkspace> {
  static const double _primaryHeaderHeight = 44.0;

  late final AgentWorkspaceRepository repository;
  late AgentWorkspaceSelection _localSelection;
  final ShadPopoverController _taskPopover = ShadPopoverController();

  AgentWorkspaceData? data;
  bool loading = false;
  String? error;
  int generation = 0;

  // Active asset preview state lifted so the 44px primary header controls
  // `预览 | 源码`, `写入文章`, `复制`, `下载`, and `更多产物操作`.
  String? _loadedAssetKey;
  Uint8List? _assetBytes;
  String? _assetText;
  String? _assetError;
  String? _assetActionStatus;
  bool _assetLoading = false;
  bool _assetDownloading = false;
  bool _showSource = false;
  bool _copiedRecently = false;
  int _assetGeneration = 0;
  Timer? _copiedResetTimer;

  AgentWorkspaceSelection get _selection => widget.selection ?? _localSelection;
  String get taskId => _selection.taskId;
  AgentWorkspaceTab get activeTab => _selection.tab;

  @override
  void initState() {
    super.initState();
    repository = AgentWorkspaceRepository(widget.api);
    _localSelection = (
      taskId: widget.initialTaskId,
      tab: AgentWorkspaceTab.outputs,
      outputId: null,
      filePath: null,
      proposalId: null,
    );
    widget.controller.addListener(_changed);
    unawaited(_load());
  }

  @override
  void dispose() {
    generation++;
    _assetGeneration++;
    _copiedResetTimer?.cancel();
    _taskPopover.dispose();
    widget.controller.removeListener(_changed);
    super.dispose();
  }

  @override
  void didUpdateWidget(covariant AgentWorkspace oldWidget) {
    super.didUpdateWidget(oldWidget);
    final previousTask = oldWidget.selection?.taskId ?? oldWidget.initialTaskId;
    if (previousTask != taskId) {
      data = null;
      _clearActiveAsset();
      unawaited(_load());
    } else if (oldWidget.selection != widget.selection) {
      _syncActiveAsset();
    }
  }

  void _updateSelection(AgentWorkspaceSelection next) {
    if (widget.selection != null) {
      widget.onSelectionChanged?.call(next);
    } else {
      setState(() => _localSelection = next);
      _syncActiveAsset();
    }
  }

  void _selectTask(String id) {
    if (taskId == id) return;
    final next = (
      taskId: id,
      tab: AgentWorkspaceTab.outputs,
      outputId: null,
      filePath: null,
      proposalId: null,
    );
    if (widget.selection != null) {
      widget.onSelectionChanged?.call(next);
      return;
    }
    setState(() {
      _localSelection = next;
      data = null;
      _clearActiveAsset();
    });
    unawaited(_load());
  }

  void _selectTab(AgentWorkspaceTab next) {
    final currentSelection = _selection;
    _updateSelection((
      taskId: currentSelection.taskId,
      tab: next,
      outputId: currentSelection.outputId,
      filePath: currentSelection.filePath,
      proposalId: next == AgentWorkspaceTab.outputs
          ? currentSelection.proposalId
          : null,
    ));
  }

  Map<String, dynamic>? get task {
    final matches =
        (widget.controller.snapshot?.tasks ?? <Map<String, dynamic>>[]).where(
          (t) => t['id'] == taskId,
        );
    return matches.isEmpty ? null : matches.first;
  }

  void _changed() {
    if (!mounted) return;
    setState(() {});
    _syncActiveAsset();
  }

  Future<void> _load({bool reloadAsset = false}) async {
    final target = task;
    if (target == null) return;
    final currentGen = ++generation;
    setState(() {
      loading = true;
      error = null;
    });
    try {
      final result = await repository.load(target);
      if (!mounted || currentGen != generation) return;
      setState(() {
        data = result;
        loading = false;
      });
      _syncActiveAsset(force: reloadAsset);
    } catch (e) {
      if (mounted && currentGen == generation) {
        setState(() {
          error = '$e';
          loading = false;
        });
      }
    }
  }

  AgentWorkspaceData? get current {
    final base = data, latest = task;
    if (base == null ||
        latest == null ||
        base.task['id'] != latest['id'] ||
        base.task['goalRevision'] != latest['goalRevision']) {
      return null;
    }
    return AgentWorkspaceData.fromJson(latest, {
      'taskId': latest['id'],
      'goalRevision': latest['goalRevision'],
      'sandbox': base.sandbox,
      'outputs': base.outputs,
      'inputAssets': base.inputs,
      'files': base.files,
      'commands': base.commands,
    });
  }

  List<Map<String, dynamic>> _docProposals(AgentWorkspaceData view) => view
      .proposals
      .where(
        (proposal) =>
            ['document_edit', 'document_create'].contains(proposal['kind']),
      )
      .toList();

  List<({AgentWorkspaceTab tab, String label, int count})> _visibleTabs(
    AgentWorkspaceData view,
    List<Map<String, dynamic>> docProposals,
  ) {
    final outputCount = view.outputs.length + docProposals.length;
    final outputPaths = {
      for (final output in view.outputs) workspaceFilePath(output),
    }..remove('');
    final hasDistinctFiles =
        view.inputs.isNotEmpty ||
        view.materials.isNotEmpty ||
        view.sandbox.isNotEmpty ||
        view.files.any((f) => !outputPaths.contains(workspaceFilePath(f)));
    final filesCount = view.files.length + view.materials.length;
    final hasFiles =
        hasDistinctFiles ||
        (filesCount > 0 && outputCount == 0) ||
        activeTab == AgentWorkspaceTab.files;
    final hasTerminal =
        view.commands.isNotEmpty || activeTab == AgentWorkspaceTab.terminal;
    final hasOutputs =
        outputCount > 0 ||
        (activeTab == AgentWorkspaceTab.outputs && !hasFiles && !hasTerminal);

    return <({AgentWorkspaceTab tab, String label, int count})>[
      if (hasOutputs)
        (tab: AgentWorkspaceTab.outputs, label: '产物', count: outputCount),
      if (hasFiles)
        (tab: AgentWorkspaceTab.files, label: '文件', count: filesCount),
      if (hasTerminal)
        (
          tab: AgentWorkspaceTab.terminal,
          label: '终端',
          count: view.commands.length,
        ),
    ];
  }

  AgentWorkspaceTab _resolveTab(
    AgentWorkspaceData view,
    List<({AgentWorkspaceTab tab, String label, int count})> tabs,
  ) {
    if (tabs.any((entry) => entry.tab == activeTab)) {
      // If user landed on outputs by default but there are no outputs/proposals
      // while files or terminal exist, jump directly to the first populated tab.
      if (activeTab == AgentWorkspaceTab.outputs &&
          view.outputs.isEmpty &&
          _docProposals(view).isEmpty &&
          tabs.length > 1) {
        return tabs
            .firstWhere(
              (entry) => entry.tab != AgentWorkspaceTab.outputs,
              orElse: () => tabs.first,
            )
            .tab;
      }
      return activeTab;
    }
    return tabs.isNotEmpty ? tabs.first.tab : activeTab;
  }

  ({
    Map<String, dynamic>? item,
    Map<String, dynamic>? proposal,
    bool isOutput,
    String? outputPath,
    String? filePath,
  })
  _resolveActiveObject(
    AgentWorkspaceData view,
    AgentWorkspaceTab tab,
    List<Map<String, dynamic>> docProposals,
  ) {
    if (tab == AgentWorkspaceTab.terminal) {
      return (
        item: null,
        proposal: null,
        isOutput: false,
        outputPath: null,
        filePath: null,
      );
    }
    if (tab == AgentWorkspaceTab.files) {
      final filesMap = {
        for (final file in view.files) workspaceFilePath(file): file,
      }..remove('');
      final target = _selection.filePath;
      final selected = target == null
          ? filesMap.values.firstOrNull
          : findWorkspaceFile(filesMap.values, target);
      return (
        item: selected,
        proposal: null,
        isOutput: false,
        outputPath: null,
        filePath: selected == null ? null : workspaceFilePath(selected),
      );
    }
    // Outputs tab (deliverables + document proposals)
    final review =
        docProposals
            .where((item) => item['id'] == _selection.proposalId)
            .firstOrNull ??
        (view.outputs.isEmpty && widget.buildProposalReview != null
            ? docProposals.firstOrNull
            : null);
    if (review != null && widget.buildProposalReview != null) {
      return (
        item: null,
        proposal: review,
        isOutput: false,
        outputPath: null,
        filePath: null,
      );
    }
    final selected =
        view.outputs
            .where((item) => item['id'] == _selection.outputId)
            .firstOrNull ??
        view.outputs.firstOrNull;
    return (
      item: selected,
      proposal: null,
      isOutput: selected != null,
      outputPath: selected?['workspacePath'] as String?,
      filePath: selected == null ? null : workspaceFilePath(selected),
    );
  }

  void _clearActiveAsset() {
    _assetGeneration++;
    _loadedAssetKey = null;
    _assetBytes = null;
    _assetText = null;
    _assetError = null;
    _assetActionStatus = null;
    _assetLoading = false;
    _assetDownloading = false;
    _showSource = false;
    _copiedRecently = false;
  }

  void _syncActiveAsset({bool force = false}) {
    final view = current;
    if (view == null) {
      if (_loadedAssetKey != null || _assetLoading) {
        setState(_clearActiveAsset);
      }
      return;
    }
    final proposals = _docProposals(view);
    final tabs = _visibleTabs(view, proposals);
    final tab = _resolveTab(view, tabs);
    final active = _resolveActiveObject(view, tab, proposals);
    final item = active.item;
    if (item == null || item['assetId'] is! String) {
      if (_loadedAssetKey != null || _assetLoading) {
        setState(_clearActiveAsset);
      }
      return;
    }
    final key =
        '$taskId|${view.task['goalRevision']}|${active.isOutput ? 'out' : 'file'}|${item['id'] ?? workspaceFilePath(item)}|${item['assetId']}|${item['sha256']}';
    if (!force && key == _loadedAssetKey) return;
    _loadedAssetKey = key;
    unawaited(_loadActiveAsset(item, key));
  }

  Future<void> _loadActiveAsset(Map<String, dynamic> item, String key) async {
    final currentAssetGen = ++_assetGeneration;
    setState(() {
      _assetLoading = true;
      _assetBytes = null;
      _assetText = null;
      _assetError = null;
      _assetActionStatus = null;
      _showSource = false;
    });
    try {
      if (!workspaceCanPreview(item)) {
        throw StateError('文件超过 6 MiB 预览上限。');
      }
      final bytes = await repository.asset(item);
      if (bytes.length > 6 * 1024 * 1024) {
        throw StateError('文件超过 6 MiB 预览上限。');
      }
      if (!mounted ||
          currentAssetGen != _assetGeneration ||
          _loadedAssetKey != key) {
        return;
      }
      setState(() {
        _assetBytes = bytes;
        _assetText = _decodeText(item, bytes);
        _assetLoading = false;
      });
    } catch (e) {
      if (mounted &&
          currentAssetGen == _assetGeneration &&
          _loadedAssetKey == key) {
        setState(() {
          _assetError = '$e';
          _assetLoading = false;
        });
      }
    }
  }

  String _lowerName(Map<String, dynamic> item) =>
      '${item['fileName'] ?? ''}'.toLowerCase();

  String _mimeOf(Map<String, dynamic> item) =>
      '${item['contentType'] ?? ''}'.toLowerCase().split(';').first.trim();

  bool _isRasterImage(Map<String, dynamic> item) {
    final name = _lowerName(item);
    final mime = _mimeOf(item);
    return ['.png', '.jpg', '.jpeg', '.gif', '.webp'].any(name.endsWith) ||
        ['image/png', 'image/jpeg', 'image/gif', 'image/webp'].contains(mime);
  }

  bool _isSvg(Map<String, dynamic> item) =>
      _lowerName(item).endsWith('.svg') || _mimeOf(item) == 'image/svg+xml';

  bool _isHtml(Map<String, dynamic> item) {
    final name = _lowerName(item);
    return name.endsWith('.html') ||
        name.endsWith('.htm') ||
        _mimeOf(item) == 'text/html';
  }

  bool _isMarkdown(Map<String, dynamic> item) {
    final name = _lowerName(item);
    return name.endsWith('.md') ||
        name.endsWith('.markdown') ||
        _mimeOf(item) == 'text/markdown';
  }

  bool _isTable(Map<String, dynamic> item) {
    final name = _lowerName(item);
    final mime = _mimeOf(item);
    return name.endsWith('.csv') ||
        name.endsWith('.tsv') ||
        mime == 'text/csv' ||
        mime == 'text/tab-separated-values';
  }

  bool _supportsSourceToggle(Map<String, dynamic> item) =>
      !_assetLoading &&
      _assetError == null &&
      _assetBytes != null &&
      _assetText != null &&
      (_isHtml(item) || _isSvg(item) || _isMarkdown(item) || _isTable(item));

  String? _decodeText(Map<String, dynamic> item, Uint8List data) {
    if (_isRasterImage(item) && !_isSvg(item) && !_isHtml(item)) return null;
    try {
      final text = utf8.decode(data);
      return text.contains('\u0000') ? null : text;
    } on FormatException {
      return null;
    }
  }

  IconData _iconForItem(Map<String, dynamic> item) {
    if (_isHtml(item)) return LucideIcons.globe;
    if (_isSvg(item) || _isRasterImage(item)) return LucideIcons.image;
    if (_isTable(item)) return LucideIcons.table;
    if (_isMarkdown(item)) return LucideIcons.fileText;
    return LucideIcons.fileCode2;
  }

  Future<void> _saveActiveAsset(Map<String, dynamic> item) async {
    if (_assetDownloading) return;
    setState(() => _assetDownloading = true);
    try {
      final raw = '${item['fileName'] ?? 'download'}';
      final name = raw.replaceAll(RegExp(r'[\\/\x00-\x1f]'), '_');
      if (Platform.isAndroid) {
        final bytes = _assetBytes ?? await repository.asset(item);
        await saveUserFile(suggestedName: name, bytes: bytes);
        return;
      }
      final location = await getSaveLocation(suggestedName: name);
      if (location == null) return;
      final bytes = _assetBytes ?? await repository.asset(item);
      await XFile.fromData(bytes, name: name).saveTo(location.path);
    } catch (e) {
      if (mounted) setState(() => _assetError = '保存失败：$e');
    } finally {
      if (mounted) setState(() => _assetDownloading = false);
    }
  }

  Future<void> _copyTextOrPath(String fallbackPath) async {
    final text = _assetText;
    try {
      await Clipboard.setData(ClipboardData(text: text ?? fallbackPath));
      if (!mounted) return;
      _copiedResetTimer?.cancel();
      setState(() {
        _copiedRecently = true;
        _assetActionStatus = text == null ? '已复制路径' : '已复制内容';
      });
      _copiedResetTimer = Timer(const Duration(seconds: 2), () {
        if (mounted) {
          setState(() => _copiedRecently = false);
        }
      });
    } catch (_) {
      if (mounted) setState(() => _assetActionStatus = '复制失败，请重试');
    }
  }

  void _finishArticleAction(
    AgentWorkspaceArticleAction action,
    Map<String, dynamic> originalTask,
    AgentWorkspaceArticleSource source,
  ) {
    if (!widget.allowArticleActions ||
        widget.isMaterialScopeCurrent?.call() == false) {
      return;
    }
    final latest = current;
    if (latest == null ||
        latest.task['id'] != source.taskId ||
        latest.task['goalRevision'] != originalTask['goalRevision'] ||
        !latest.outputs.any(
          (candidate) =>
              workspaceArticleSource(latest.task, candidate) == source,
        )) {
      setState(() => error = '产物已变更，请刷新后重新选择。');
      return;
    }
    final request = (action: action, source: source);
    if (widget.onArticleRequest case final handle?) {
      handle(request);
    } else {
      Navigator.of(context).pop<AgentWorkspaceArticleRequest>(request);
    }
  }

  @override
  Widget build(BuildContext context) {
    return ensureAgentShadTheme(context, child: Builder(builder: _buildBody));
  }

  Widget _buildBody(BuildContext context) {
    final kb = context.kb;
    final tasks = widget.controller.snapshot?.tasks ?? <Map<String, dynamic>>[];
    final view = current;
    final docProposals = view == null
        ? const <Map<String, dynamic>>[]
        : _docProposals(view);
    final visibleTabs = view == null
        ? const <({AgentWorkspaceTab tab, String label, int count})>[]
        : _visibleTabs(view, docProposals);
    final resolvedTab = view == null
        ? activeTab
        : _resolveTab(view, visibleTabs);
    final active = view == null
        ? (
            item: null,
            proposal: null,
            isOutput: false,
            outputPath: null,
            filePath: null,
          )
        : _resolveActiveObject(view, resolvedTab, docProposals);

    final content = Material(
      color: kb.paper,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          _buildPrimaryHeader(
            context,
            tasks: tasks,
            view: view,
            tabs: visibleTabs,
            resolvedTab: resolvedTab,
            docProposals: docProposals,
            activeItem: active.item,
            activeProposal: active.proposal,
            isOutput: active.isOutput,
            outputPath: active.outputPath,
          ),
          Divider(height: 1, thickness: 1, color: kb.line),
          if (loading && view != null)
            const AgentLoadingPlaceholder(
              lines: 1,
              padding: EdgeInsets.symmetric(horizontal: 14, vertical: 6),
            ),
          if (error != null)
            AgentStatusBanner(
              message: error!,
              tone: KbStatusTone.danger,
              margin: const EdgeInsets.fromLTRB(12, 8, 12, 4),
            ),
          Expanded(
            child: view == null
                ? Center(
                    child: loading
                        ? const Padding(
                            padding: EdgeInsets.all(24),
                            child: AgentLoadingPlaceholder(lines: 3),
                          )
                        : const KbEmptyState(
                            icon: LucideIcons.circleAlert,
                            title: '无法读取当前内容',
                          ),
                  )
                : switch (resolvedTab) {
                    AgentWorkspaceTab.outputs => _buildOutputsCanvas(
                      context,
                      view: view,
                      docProposals: docProposals,
                      selected: active.item,
                      review: active.proposal,
                    ),
                    AgentWorkspaceTab.files => _buildFilesCanvas(
                      context,
                      view: view,
                      selected: active.item,
                      selectedPath: active.filePath,
                    ),
                    AgentWorkspaceTab.terminal => _buildTerminalCanvas(
                      context,
                      view: view,
                    ),
                  },
          ),
        ],
      ),
    );

    if (widget.onClose != null) return content;
    final viewport = MediaQuery.sizeOf(context);
    return Dialog(
      clipBehavior: Clip.antiAlias,
      child: ConstrainedBox(
        constraints: BoxConstraints(
          maxWidth: (viewport.width - 48).clamp(360.0, 1000.0),
          maxHeight: (viewport.height * 0.86).clamp(400.0, 680.0),
        ),
        child: content,
      ),
    );
  }

  Widget _buildPrimaryHeader(
    BuildContext context, {
    required List<Map<String, dynamic>> tasks,
    required AgentWorkspaceData? view,
    required List<({AgentWorkspaceTab tab, String label, int count})> tabs,
    required AgentWorkspaceTab resolvedTab,
    required List<Map<String, dynamic>> docProposals,
    required Map<String, dynamic>? activeItem,
    required Map<String, dynamic>? activeProposal,
    required bool isOutput,
    required String? outputPath,
  }) {
    final kb = context.kb;
    final canToggleSource =
        activeItem != null && _supportsSourceToggle(activeItem);
    final hasAsset = activeItem != null && activeItem['assetId'] is String;
    final hasOutputPath =
        isOutput && outputPath != null && outputPath.isNotEmpty;
    final articleSource =
        isOutput &&
            widget.allowArticleActions &&
            activeItem != null &&
            view != null
        ? workspaceArticleSource(view.task, activeItem)
        : null;
    final copyTarget =
        outputPath ?? (activeItem == null ? '' : workspaceFilePath(activeItem));
    final showMultiOutputPills =
        view != null &&
        resolvedTab == AgentWorkspaceTab.outputs &&
        view.outputs.length + docProposals.length > 1;
    final showCompactTabs = view != null && tabs.length > 1;

    void chooseOutput({String? outputId, String? proposalId}) {
      final sel = _selection;
      _updateSelection((
        taskId: sel.taskId,
        tab: AgentWorkspaceTab.outputs,
        outputId: outputId ?? sel.outputId,
        filePath: sel.filePath,
        proposalId: proposalId,
      ));
    }

    final IconData titleIcon;
    final Color iconColor;
    final String title;
    if (activeProposal != null) {
      titleIcon = LucideIcons.fileDiff;
      iconColor = kb.accent;
      title = '${activeProposal['summary'] ?? '变更审阅'}';
    } else if (activeItem != null) {
      titleIcon = _iconForItem(activeItem);
      iconColor = isOutput ? kb.fg : kb.fgMuted;
      title = '${activeItem['fileName'] ?? workspaceFilePath(activeItem)}';
    } else if (resolvedTab == AgentWorkspaceTab.terminal) {
      titleIcon = LucideIcons.terminal;
      iconColor = kb.fgMuted;
      title = '终端记录';
    } else if (resolvedTab == AgentWorkspaceTab.files) {
      titleIcon = LucideIcons.folderOpen;
      iconColor = kb.fgMuted;
      title = '文件';
    } else {
      titleIcon = LucideIcons.layers;
      iconColor = kb.fgMuted;
      title = '产物预览';
    }

    return WindowDragArea(
      child: LayoutBuilder(
        builder: (context, constraints) {
          final spacious = constraints.maxWidth >= 540;
          final showTabLabels = constraints.maxWidth >= 620;
          final showMetaChips =
              constraints.maxWidth >= 460 &&
              (!showCompactTabs || constraints.maxWidth >= 580);
          final showInlineStatus = constraints.maxWidth >= 540;
          final showCopyButton = hasAsset && (!hasOutputPath || spacious);

          return Container(
            height: _primaryHeaderHeight,
            color: kb.paper,
            padding: const EdgeInsets.symmetric(horizontal: 12),
            child: Row(
              children: <Widget>[
                Expanded(
                  child: showMultiOutputPills
                      ? SingleChildScrollView(
                          scrollDirection: Axis.horizontal,
                          child: Row(
                            mainAxisSize: MainAxisSize.min,
                            children: <Widget>[
                              for (final proposal in docProposals) ...<Widget>[
                                _CanvasItemPill(
                                  key: ValueKey(
                                    'agent-canvas-proposal-${proposal['id']}',
                                  ),
                                  icon: LucideIcons.fileDiff,
                                  label: '${proposal['summary'] ?? '变更审阅'}',
                                  selected: identical(activeProposal, proposal),
                                  onTap: () {
                                    if (widget.buildProposalReview == null) {
                                      unawaited(
                                        widget.onReviewProposal(proposal),
                                      );
                                    } else {
                                      chooseOutput(
                                        proposalId: proposal['id'] as String?,
                                      );
                                    }
                                  },
                                ),
                                const SizedBox(width: 6),
                              ],
                              for (final item in view.outputs) ...<Widget>[
                                _CanvasItemPill(
                                  key: ValueKey(
                                    'agent-canvas-output-${item['id']}',
                                  ),
                                  icon: _iconForItem(item),
                                  label: '${item['fileName'] ?? '文件'}',
                                  badge:
                                      classifyWorkspaceOutput(
                                            item,
                                            deliveries: view.deliveries,
                                          ) ==
                                          WorkspaceOutputCategory.draft
                                      ? '草稿'
                                      : (item['version'] is int &&
                                                (item['version'] as int) >= 1
                                            ? 'v${item['version']}'
                                            : null),
                                  selected:
                                      activeProposal == null &&
                                      identical(item, activeItem),
                                  onTap: () => chooseOutput(
                                    outputId: item['id'] as String?,
                                  ),
                                ),
                                const SizedBox(width: 6),
                              ],
                              if (tasks.length >= 2)
                                _buildTaskSwitcher(context, tasks),
                            ],
                          ),
                        )
                      : Row(
                          mainAxisSize: MainAxisSize.min,
                          children: <Widget>[
                            Icon(titleIcon, size: 15, color: iconColor),
                            const SizedBox(width: 8),
                            Flexible(
                              child: Text(
                                title,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: kb.uiTextStyle(
                                  fontSize: 13.5,
                                  fontWeight: FontWeight.w600,
                                  color: kb.fg,
                                ),
                              ),
                            ),
                            if (showMetaChips &&
                                isOutput &&
                                activeItem != null &&
                                activeItem['version'] is int &&
                                (activeItem['version'] as int) >=
                                    1) ...<Widget>[
                              const SizedBox(width: 6),
                              Container(
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 6,
                                  vertical: 2,
                                ),
                                decoration: BoxDecoration(
                                  color: kb.subtle,
                                  borderRadius: BorderRadius.circular(6),
                                ),
                                child: Text(
                                  'v${activeItem['version']}',
                                  style: kb.monoTextStyle(
                                    fontSize: 10.5,
                                    height: 1.2,
                                    color: kb.fgMuted,
                                  ),
                                ),
                              ),
                            ],
                            if (showMetaChips &&
                                isOutput &&
                                activeItem != null &&
                                view != null &&
                                classifyWorkspaceOutput(
                                      activeItem,
                                      deliveries: view.deliveries,
                                    ) ==
                                    WorkspaceOutputCategory.draft) ...<Widget>[
                              const SizedBox(width: 6),
                              const KbStatusPill(
                                label: '草稿',
                                tone: KbStatusTone.warning,
                                padding: EdgeInsets.symmetric(
                                  horizontal: 6,
                                  vertical: 1.5,
                                ),
                              ),
                            ],
                            if (tasks.length >= 2) ...<Widget>[
                              const SizedBox(width: 6),
                              _buildTaskSwitcher(context, tasks),
                            ],
                          ],
                        ),
                ),
                if (canToggleSource) ...<Widget>[
                  const SizedBox(width: 8),
                  AgentWorkspacePreviewMode(
                    label: '显示方式',
                    primary: '预览',
                    showSource: _showSource,
                    compact: true,
                    onChanged: (value) => setState(() => _showSource = value),
                  ),
                ],
                if (showCompactTabs) ...<Widget>[
                  const SizedBox(width: 6),
                  _HeaderTabPillGroup(
                    tabs: tabs,
                    selectedTab: resolvedTab,
                    compact: !showTabLabels,
                    onSelect: _selectTab,
                  ),
                ],
                const SizedBox(width: 8),
                if (_assetActionStatus case final status?
                    when showInlineStatus) ...<Widget>[
                  Semantics(
                    liveRegion: true,
                    child: Text(
                      status,
                      style: kb.uiTextStyle(fontSize: 11.5, color: kb.fgMuted),
                    ),
                  ),
                  const SizedBox(width: 8),
                ] else if (_assetActionStatus case final status?)
                  Semantics(
                    liveRegion: true,
                    label: status,
                    child: const SizedBox.shrink(),
                  ),
                if (view != null && articleSource != null) ...<Widget>[
                  _articleMenu(view.task, articleSource, compact: !spacious),
                  const SizedBox(width: 4),
                ],
                if (showCopyButton) ...<Widget>[
                  WorkspaceIconButton(
                    tooltip: _copiedRecently ? '已复制' : '复制',
                    icon: _copiedRecently
                        ? LucideIcons.check
                        : LucideIcons.copy,
                    color: _copiedRecently ? kb.success : null,
                    size: 26,
                    iconSize: 14,
                    onPressed: _assetLoading
                        ? null
                        : () => _copyTextOrPath(copyTarget),
                  ),
                  const SizedBox(width: 2),
                ],
                if (hasAsset) ...<Widget>[
                  WorkspaceIconButton(
                    tooltip: _assetDownloading ? '下载中…' : '下载',
                    icon: LucideIcons.download,
                    size: 26,
                    iconSize: 14,
                    onPressed: _assetLoading || _assetDownloading
                        ? null
                        : () => _saveActiveAsset(activeItem),
                  ),
                  const SizedBox(width: 2),
                ],
                if (hasOutputPath)
                  _buildMoreOutputMenu(
                    context,
                    outputPath,
                    task: view?.task,
                    output: activeItem,
                  )
                else if (activeProposal == null)
                  WorkspaceIconButton(
                    tooltip: '刷新内容',
                    icon: LucideIcons.refreshCw,
                    size: 26,
                    iconSize: 14,
                    onPressed: loading ? null : () => _load(reloadAsset: true),
                  ),
                if (spacious) ...<Widget>[
                  const SizedBox(width: 6),
                  Container(width: 1, height: 14, color: kb.line),
                  const SizedBox(width: 6),
                ] else
                  const SizedBox(width: 4),
                WorkspaceIconButton(
                  tooltip: '关闭预览',
                  icon: LucideIcons.x,
                  size: 26,
                  iconSize: 15,
                  onPressed: widget.onClose ?? () => Navigator.pop(context),
                ),
              ],
            ),
          );
        },
      ),
    );
  }

  Widget _buildTaskSwitcher(
    BuildContext context,
    List<Map<String, dynamic>> tasks,
  ) {
    final kb = context.kb;
    return ShadPopover(
      controller: _taskPopover,
      padding: const EdgeInsets.all(4),
      decoration: ShadDecoration(
        color: kb.surface,
        shadows: kb.shadowOverlay,
        border: ShadBorder.all(
          radius: kb.borderRadiusCard,
          color: Colors.transparent,
          width: 0,
        ),
      ),
      popover: (_) => ConstrainedBox(
        constraints: const BoxConstraints(minWidth: 180, maxWidth: 280),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            Padding(
              padding: const EdgeInsets.fromLTRB(8, 4, 8, 4),
              child: Text(
                '切换任务',
                style: kb.uiTextStyle(
                  fontSize: 11,
                  fontWeight: FontWeight.w600,
                  color: kb.fgMuted,
                ),
              ),
            ),
            for (final t in tasks)
              _CanvasMenuOption(
                label: '${t['goal'] ?? '任务'}',
                selected: t['id'] == taskId,
                onTap: () {
                  _taskPopover.hide();
                  final id = t['id'];
                  if (id is String) _selectTask(id);
                },
              ),
          ],
        ),
      ),
      child: WorkspaceIconButton(
        tooltip: '切换任务',
        icon: LucideIcons.chevronsUpDown,
        size: 22,
        iconSize: 13,
        onPressed: _taskPopover.toggle,
      ),
    );
  }

  Widget _articleMenu(
    Map<String, dynamic> originalTask,
    AgentWorkspaceArticleSource source, {
    required bool compact,
  }) => MenuAnchor(
    builder: (context, controller, _) => ShadButton(
      size: ShadButtonSize.sm,
      padding: EdgeInsets.symmetric(horizontal: compact ? 8 : 10, vertical: 0),
      onPressed: controller.isOpen ? controller.close : controller.open,
      leading: compact ? null : const Icon(LucideIcons.filePlus2, size: 13),
      child: const Text('写入文章'),
    ),
    menuChildren: <Widget>[
      MenuItemButton(
        onPressed: () => _finishArticleAction(
          AgentWorkspaceArticleAction.create,
          originalTask,
          source,
        ),
        child: const Text('作为新文章草稿（进入审批）'),
      ),
      MenuItemButton(
        onPressed: () => _finishArticleAction(
          AgentWorkspaceArticleAction.insert,
          originalTask,
          source,
        ),
        child: const Text('插入到已有文章（进入审批）'),
      ),
    ],
  );

  Widget _buildMoreOutputMenu(
    BuildContext context,
    String outputPath, {
    Map<String, dynamic>? task,
    Map<String, dynamic>? output,
  }) {
    final kb = context.kb;
    final canModify =
        widget.onModifyOutput != null &&
        widget.allowArticleActions &&
        task != null &&
        output != null &&
        output['id'] is String;
    return PopupMenuButton<String>(
      tooltip: '更多产物操作',
      padding: EdgeInsets.zero,
      constraints: const BoxConstraints(minWidth: 26, minHeight: 26),
      iconSize: 15,
      icon: Icon(LucideIcons.ellipsis, size: 15, color: kb.fgMuted),
      color: kb.surface,
      onSelected: (value) {
        if (value == 'modify' && canModify) {
          widget.onModifyOutput!(task, output);
        } else if (value == 'copy') {
          unawaited(_copyTextOrPath(outputPath));
        } else if (value == 'refresh') {
          unawaited(_load(reloadAsset: true));
        }
      },
      itemBuilder: (_) => <PopupMenuEntry<String>>[
        if (canModify)
          const PopupMenuItem<String>(
            value: 'modify',
            child: Text('基于此版本继续修改'),
          ),
        PopupMenuItem<String>(
          value: 'copy',
          child: Text(_assetText == null ? '复制工作区路径' : '复制文本内容'),
        ),
        const PopupMenuItem<String>(value: 'refresh', child: Text('刷新内容')),
      ],
    );
  }

  Widget _buildOutputsCanvas(
    BuildContext context, {
    required AgentWorkspaceData view,
    required List<Map<String, dynamic>> docProposals,
    required Map<String, dynamic>? selected,
    required Map<String, dynamic>? review,
  }) {
    if (review != null && widget.buildProposalReview != null) {
      return KeyedSubtree(
        key: ValueKey((taskId, view.task['goalRevision'], review['id'])),
        child: widget.buildProposalReview!(review, () {
          if (view.outputs.isEmpty) {
            (widget.onClose ?? () => Navigator.of(context).pop())();
          } else {
            _updateSelection((
              taskId: _selection.taskId,
              tab: AgentWorkspaceTab.outputs,
              outputId: _selection.outputId,
              filePath: _selection.filePath,
              proposalId: null,
            ));
          }
        }),
      );
    }
    if (selected != null) {
      return _buildFramedAssetPreview(context, selected);
    }
    if (docProposals.isNotEmpty) {
      return ListView(
        padding: const EdgeInsets.all(14),
        children: <Widget>[
          SettingsGroup(
            children: <Widget>[
              for (final p in docProposals)
                SettingsRow(
                  leading: Icon(
                    LucideIcons.fileDiff,
                    size: 16,
                    color: context.kb.primary,
                  ),
                  title: '${p['summary'] ?? '提案'}',
                  description:
                      '变更审阅 · ${agentProposalStatusMeta(p['status']).label}',
                  trailing: Icon(
                    LucideIcons.chevronRight,
                    size: 15,
                    color: context.kb.fgFaint,
                  ),
                  onTap: () {
                    if (widget.buildProposalReview != null) {
                      _updateSelection((
                        taskId: _selection.taskId,
                        tab: AgentWorkspaceTab.outputs,
                        outputId: _selection.outputId,
                        filePath: _selection.filePath,
                        proposalId: p['id'] as String?,
                      ));
                    } else {
                      unawaited(widget.onReviewProposal(p));
                    }
                  },
                ),
            ],
          ),
        ],
      );
    }
    return const KbEmptyState(icon: LucideIcons.packageOpen, title: '暂无产物');
  }

  Widget _buildFilesCanvas(
    BuildContext context, {
    required AgentWorkspaceData view,
    required Map<String, dynamic>? selected,
    required String? selectedPath,
  }) {
    final kb = context.kb;
    final files = {for (final file in view.files) workspaceFilePath(file): file}
      ..remove('');
    final target = _selection.filePath;

    void selectFile(String? path) {
      if (path == null) return;
      _updateSelection((
        taskId: taskId,
        tab: AgentWorkspaceTab.files,
        outputId: _selection.outputId,
        filePath: path,
        proposalId: null,
      ));
    }

    String resolveMaterialSourceTaskId(Map<String, dynamic> material) {
      if (material['sourceTaskId'] is String &&
          (material['sourceTaskId'] as String).isNotEmpty) {
        return material['sourceTaskId'] as String;
      }
      final materialId = material['id'];
      if (materialId is String) {
        for (final summary
            in widget.controller.snapshot?.visibleRefs ??
                const <Map<String, dynamic>>[]) {
          final ref = agentMap(summary['ref']);
          if (ref['refType'] == 'material' &&
              ref['materialId'] == materialId &&
              ref['sourceTaskId'] is String &&
              (ref['sourceTaskId'] as String).isNotEmpty) {
            return ref['sourceTaskId'] as String;
          }
        }
      }
      return taskId;
    }

    void openMaterial(Map<String, dynamic> material) {
      unawaited(
        showAgentMaterial(
          context,
          repository: repository,
          taskId: resolveMaterialSourceTaskId(material),
          material: material,
          isScopeCurrent: widget.isMaterialScopeCurrent,
          onOpenDocument: widget.onOpenDocument,
        ),
      );
    }

    if (files.isEmpty && view.materials.isEmpty) {
      return Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          if (view.sandbox.isNotEmpty) _sandboxStatusStrip(view),
          Expanded(
            child: KbEmptyState(
              icon: LucideIcons.fileCode,
              title: target == null ? '暂无文件' : '找不到工作区文件：$target',
            ),
          ),
        ],
      );
    }

    if (files.isEmpty && view.materials.isNotEmpty) {
      return ListView(
        padding: const EdgeInsets.all(14),
        children: <Widget>[
          if (view.sandbox.isNotEmpty) ...<Widget>[
            _sandboxStatusStrip(view, boxed: true),
            const SizedBox(height: 12),
          ],
          SettingsGroup(
            title: '参考来源',
            children: <Widget>[
              for (final material in view.materials)
                SettingsRow(
                  leading: Icon(
                    LucideIcons.bookOpen,
                    size: 15,
                    color: kb.fgMuted,
                  ),
                  title: '${material['title'] ?? '材料'}',
                  description:
                      '${agentMap(material['card'])['summary'] ?? '修订 ${material['revision'] ?? '—'}'}',
                  trailing: Icon(
                    LucideIcons.chevronRight,
                    size: 15,
                    color: kb.fgFaint,
                  ),
                  onTap: () => openMaterial(material),
                ),
            ],
          ),
        ],
      );
    }

    final preview = selected == null
        ? KbEmptyState(
            icon: LucideIcons.fileCode,
            title: target == null ? '暂无文件' : '找不到工作区文件：$target',
          )
        : selected['assetId'] is String
        ? _buildFramedAssetPreview(context, selected)
        : Center(
            child: Padding(
              padding: const EdgeInsets.all(20),
              child: Text(
                '$selectedPath\n仅在沙箱临时目录中，尚未持久化为可下载文件。',
                textAlign: TextAlign.center,
                style: kb.uiTextStyle(fontSize: 12.5, color: kb.fgMuted),
              ),
            ),
          );

    final deliveredEntries = <MapEntry<String, Map<String, dynamic>>>[];
    final draftEntries = <MapEntry<String, Map<String, dynamic>>>[];
    final inputEntries = <MapEntry<String, Map<String, dynamic>>>[];
    final scratchEntries = <MapEntry<String, Map<String, dynamic>>>[];
    for (final entry in files.entries) {
      if (entry.value['role'] == 'input') {
        inputEntries.add(entry);
      } else {
        switch (classifyWorkspaceOutput(
          entry.value,
          deliveries: view.deliveries,
        )) {
          case WorkspaceOutputCategory.delivered:
            deliveredEntries.add(entry);
          case WorkspaceOutputCategory.draft:
            draftEntries.add(entry);
          case WorkspaceOutputCategory.scratch:
            scratchEntries.add(entry);
        }
      }
    }

    Widget sectionHeading(String title) => Padding(
      padding: const EdgeInsets.fromLTRB(8, 10, 8, 4),
      child: Text(
        title,
        style: kb.uiTextStyle(
          fontSize: 11,
          fontWeight: FontWeight.w600,
          color: kb.fgFaint,
        ),
      ),
    );

    return LayoutBuilder(
      builder: (context, constraints) {
        if (constraints.maxWidth >= 560) {
          return Row(
            children: <Widget>[
              Container(
                width: 192,
                color: kb.panel,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: <Widget>[
                    Expanded(
                      child: ListView(
                        padding: const EdgeInsets.all(8),
                        children: <Widget>[
                          if (deliveredEntries.isNotEmpty) ...<Widget>[
                            sectionHeading('正式交付'),
                            for (final entry in deliveredEntries)
                              _FileTreeRow(
                                icon: _iconForItem(entry.value),
                                label:
                                    '${entry.value['fileName'] ?? entry.key}',
                                badge: entry.value['version'] is int
                                    ? 'v${entry.value['version']}'
                                    : null,
                                selected: entry.key == selectedPath,
                                onTap: () => selectFile(entry.key),
                              ),
                          ],
                          if (draftEntries.isNotEmpty) ...<Widget>[
                            sectionHeading('草稿'),
                            for (final entry in draftEntries)
                              _FileTreeRow(
                                icon: _iconForItem(entry.value),
                                label:
                                    '${entry.value['fileName'] ?? entry.key}',
                                badge: '草稿',
                                selected: entry.key == selectedPath,
                                onTap: () => selectFile(entry.key),
                              ),
                          ],
                          if (inputEntries.isNotEmpty) ...<Widget>[
                            sectionHeading('输入文件'),
                            for (final entry in inputEntries)
                              _FileTreeRow(
                                icon: _iconForItem(entry.value),
                                label:
                                    '${entry.value['fileName'] ?? entry.key}',
                                badge: '输入',
                                selected: entry.key == selectedPath,
                                onTap: () => selectFile(entry.key),
                              ),
                          ],
                          if (scratchEntries.isNotEmpty) ...<Widget>[
                            sectionHeading('检查与调试'),
                            for (final entry in scratchEntries)
                              _FileTreeRow(
                                icon: _iconForItem(entry.value),
                                label:
                                    '${entry.value['fileName'] ?? entry.key}',
                                selected: entry.key == selectedPath,
                                onTap: () => selectFile(entry.key),
                              ),
                          ],
                          if (view.materials.isNotEmpty) ...<Widget>[
                            sectionHeading('参考来源'),
                            for (final material in view.materials)
                              _FileTreeRow(
                                icon: LucideIcons.bookOpen,
                                label: '${material['title'] ?? '材料'}',
                                selected: false,
                                onTap: () => openMaterial(material),
                              ),
                          ],
                        ],
                      ),
                    ),
                    if (view.sandbox.isNotEmpty)
                      _sandboxStatusStrip(view, topBorder: true),
                  ],
                ),
              ),
              VerticalDivider(width: 1, thickness: 1, color: kb.line),
              Expanded(child: preview),
            ],
          );
        }

        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            Container(
              color: kb.surface,
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
              child: SingleChildScrollView(
                scrollDirection: Axis.horizontal,
                child: Row(
                  children: <Widget>[
                    for (final entry in files.entries) ...<Widget>[
                      _CanvasItemPill(
                        icon: _iconForItem(entry.value),
                        label: '${entry.value['fileName'] ?? entry.key}',
                        selected: entry.key == selectedPath,
                        onTap: () => selectFile(entry.key),
                      ),
                      const SizedBox(width: 6),
                    ],
                    for (final material in view.materials) ...<Widget>[
                      _CanvasItemPill(
                        icon: LucideIcons.bookOpen,
                        label: '${material['title'] ?? '材料'}',
                        selected: false,
                        onTap: () => openMaterial(material),
                      ),
                      const SizedBox(width: 6),
                    ],
                  ],
                ),
              ),
            ),
            Divider(height: 1, thickness: 1, color: kb.line),
            if (view.sandbox.isNotEmpty) _sandboxStatusStrip(view),
            Expanded(child: preview),
          ],
        );
      },
    );
  }

  Widget _sandboxStatusStrip(
    AgentWorkspaceData view, {
    bool topBorder = false,
    bool boxed = false,
  }) {
    final kb = context.kb;
    final status = _sandboxStatusLabel(view.sandbox['status']);
    final network = view.sandbox['allowInternet'] == true ? '允许联网' : '离线隔离';
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 7),
      decoration: boxed
          ? BoxDecoration(
              color: kb.surface,
              borderRadius: kb.borderRadiusCard,
              border: Border.all(color: kb.line),
            )
          : BoxDecoration(
              color: kb.surface,
              border: topBorder
                  ? Border(top: BorderSide(color: kb.line))
                  : Border(bottom: BorderSide(color: kb.line)),
            ),
      child: Row(
        children: <Widget>[
          Icon(LucideIcons.terminal, size: 13, color: kb.fgMuted),
          const SizedBox(width: 6),
          Expanded(
            child: Text(
              '沙箱 · $status · $network',
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: kb.uiTextStyle(fontSize: 11.5, color: kb.fgMuted),
            ),
          ),
        ],
      ),
    );
  }

  String _sandboxStatusLabel(Object? raw) => switch (raw) {
    'ready' => '已就绪',
    'running' => '运行中',
    'idle' => '空闲',
    'starting' => '启动中',
    'stopped' => '已停止',
    'failed' || 'error' => '异常',
    _ => '未知',
  };

  Widget _buildTerminalCanvas(
    BuildContext context, {
    required AgentWorkspaceData view,
  }) {
    final kb = context.kb;
    if (view.commands.isEmpty) {
      return const KbEmptyState(icon: LucideIcons.terminal, title: '暂无终端记录');
    }
    return ListView(
      padding: const EdgeInsets.all(12),
      children: <Widget>[
        for (final command in view.commands)
          _TerminalCommandCard(
            command: command,
            initiallyExpanded: view.commands.length <= 2,
          ),
        if (view.sandbox.isNotEmpty) ...<Widget>[
          const SizedBox(height: 4),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 4),
            child: Text(
              '沙箱状态：${_sandboxStatusLabel(view.sandbox['status'])} · '
              '${view.sandbox['allowInternet'] == true ? '已允许联网' : '离线隔离'}',
              style: kb.uiTextStyle(fontSize: 11.5, color: kb.fgFaint),
            ),
          ),
        ],
      ],
    );
  }

  Widget _buildFramedAssetPreview(
    BuildContext context,
    Map<String, dynamic> item,
  ) {
    final kb = context.kb;
    if (item['assetId'] is! String) {
      return const KbEmptyState(icon: LucideIcons.fileX, title: '暂无附件');
    }

    Widget inner;
    if (_assetLoading) {
      inner = const Center(
        child: Padding(
          padding: EdgeInsets.all(24),
          child: AgentLoadingPlaceholder(lines: 4),
        ),
      );
    } else if (_assetError != null) {
      final canRetry = workspaceCanPreview(item);
      inner = Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              Icon(LucideIcons.circleAlert, size: 22, color: kb.danger),
              const SizedBox(height: 10),
              SelectableText(
                _assetError!,
                textAlign: TextAlign.center,
                style: kb.uiTextStyle(fontSize: 13, color: kb.danger),
              ),
              const SizedBox(height: 14),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                alignment: WrapAlignment.center,
                children: <Widget>[
                  if (canRetry)
                    ShadButton.outline(
                      size: ShadButtonSize.sm,
                      onPressed: _assetDownloading
                          ? null
                          : () {
                              if (_loadedAssetKey case final key?) {
                                unawaited(_loadActiveAsset(item, key));
                              }
                            },
                      child: const Text('重试预览'),
                    ),
                  ShadButton.outline(
                    size: ShadButtonSize.sm,
                    onPressed: _assetDownloading
                        ? null
                        : () => _saveActiveAsset(item),
                    leading: const Icon(LucideIcons.download, size: 13),
                    child: Text(_assetDownloading ? '下载中…' : '下载文件'),
                  ),
                ],
              ),
            ],
          ),
        ),
      );
    } else if (_assetBytes == null) {
      inner = const Center(child: AgentLoadingPlaceholder(lines: 3));
    } else {
      inner = _buildPreviewWidget(item, _assetBytes!, _assetText);
    }

    return Padding(
      padding: const EdgeInsets.all(14),
      child: Container(
        decoration: BoxDecoration(
          color: kb.surface,
          borderRadius: kb.borderRadiusCard,
          boxShadow: kb.shadowCard,
        ),
        clipBehavior: Clip.antiAlias,
        child: inner,
      ),
    );
  }

  Widget _buildPreviewWidget(
    Map<String, dynamic> item,
    Uint8List bytes,
    String? decodedText,
  ) {
    final kb = context.kb;
    final html = _isHtml(item);
    final svg = _isSvg(item);
    final raster = _isRasterImage(item);
    if (!html && (svg || raster)) {
      if (svg && decodedText == null) {
        return Center(
          child: Text(
            'SVG 无法预览，可下载原文件。',
            style: kb.uiTextStyle(fontSize: 13, color: kb.fgMuted),
          ),
        );
      }
      return AgentWorkspaceImage(
        key: ValueKey(_loadedAssetKey),
        bytes: bytes,
        fileName: '${item['fileName'] ?? '图像'}',
        svgSource: svg ? decodedText : null,
        showSource: svg ? _showSource : null,
        onShowSourceChanged: svg
            ? (v) => setState(() => _showSource = v)
            : null,
        framed: true,
      );
    }
    if (decodedText == null) {
      return Center(
        child: Text(
          '此文件类型暂不支持预览，可下载查看。',
          style: kb.uiTextStyle(fontSize: 13, color: kb.fgMuted),
        ),
      );
    }
    if (html) {
      return AgentWorkspaceHtml(
        key: ValueKey(_loadedAssetKey),
        source: decodedText,
        api: repository.api,
        showSource: _showSource,
        onShowSourceChanged: (v) => setState(() => _showSource = v),
        framed: true,
      );
    }
    if (_isMarkdown(item)) {
      return AgentWorkspaceMarkdown(
        key: ValueKey(_loadedAssetKey),
        source: decodedText,
        showSource: _showSource,
        onShowSourceChanged: (v) => setState(() => _showSource = v),
        framed: true,
      );
    }
    if (_isTable(item)) {
      final name = _lowerName(item);
      final mime = _mimeOf(item);
      return AgentWorkspaceTable(
        key: ValueKey(_loadedAssetKey),
        source: decodedText,
        tsv: name.endsWith('.tsv') || mime == 'text/tab-separated-values',
        showSource: _showSource,
        onShowSourceChanged: (v) => setState(() => _showSource = v),
        framed: true,
      );
    }
    return AgentWorkspaceSource(
      key: ValueKey(_loadedAssetKey),
      source: decodedText,
      fileName: '${item['fileName'] ?? ''}',
      framed: true,
    );
  }
}

class _HeaderTabPillGroup extends StatelessWidget {
  const _HeaderTabPillGroup({
    required this.tabs,
    required this.selectedTab,
    required this.compact,
    required this.onSelect,
  });

  final List<({AgentWorkspaceTab tab, String label, int count})> tabs;
  final AgentWorkspaceTab selectedTab;
  final bool compact;
  final ValueChanged<AgentWorkspaceTab> onSelect;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Container(
      padding: const EdgeInsets.all(2),
      decoration: BoxDecoration(
        color: kb.subtle,
        borderRadius: kb.borderRadiusControl,
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          for (final entry in tabs)
            _HeaderTabPillItem(
              key: ValueKey('agent-canvas-tab-${entry.tab.name}'),
              label: entry.label,
              icon: switch (entry.tab) {
                AgentWorkspaceTab.outputs => LucideIcons.layers,
                AgentWorkspaceTab.files => LucideIcons.folder,
                AgentWorkspaceTab.terminal => LucideIcons.terminal,
              },
              compact: compact,
              selected: entry.tab == selectedTab,
              onTap: () => onSelect(entry.tab),
            ),
        ],
      ),
    );
  }
}

class _HeaderTabPillItem extends StatefulWidget {
  const _HeaderTabPillItem({
    super.key,
    required this.label,
    required this.icon,
    required this.compact,
    required this.selected,
    required this.onTap,
  });

  final String label;
  final IconData icon;
  final bool compact;
  final bool selected;
  final VoidCallback onTap;

  @override
  State<_HeaderTabPillItem> createState() => _HeaderTabPillItemState();
}

class _HeaderTabPillItemState extends State<_HeaderTabPillItem> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Tooltip(
      message: widget.label,
      child: MouseRegion(
        cursor: SystemMouseCursors.click,
        onEnter: (_) => setState(() => _hovered = true),
        onExit: (_) => setState(() => _hovered = false),
        child: GestureDetector(
          behavior: HitTestBehavior.opaque,
          onTap: widget.onTap,
          child: Container(
            padding: EdgeInsets.symmetric(
              horizontal: widget.compact ? 6 : 8,
              vertical: 3.5,
            ),
            decoration: BoxDecoration(
              color: widget.selected ? kb.surface : Colors.transparent,
              borderRadius: kb.borderRadiusMenuItem,
              boxShadow: widget.selected ? kb.shadowCard : null,
            ),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: <Widget>[
                Icon(
                  widget.icon,
                  size: 12.5,
                  color: widget.selected
                      ? kb.fg
                      : _hovered
                      ? kb.fg
                      : kb.fgMuted,
                ),
                if (!widget.compact) ...<Widget>[
                  const SizedBox(width: 4),
                  Text(
                    widget.label,
                    style: kb.uiTextStyle(
                      fontSize: 11.5,
                      fontWeight: widget.selected
                          ? FontWeight.w600
                          : FontWeight.w400,
                      color: widget.selected
                          ? kb.fg
                          : _hovered
                          ? kb.fg
                          : kb.fgMuted,
                    ),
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

class _CanvasItemPill extends StatefulWidget {
  const _CanvasItemPill({
    super.key,
    required this.icon,
    required this.label,
    this.badge,
    required this.selected,
    required this.onTap,
  });

  final IconData icon;
  final String label;
  final String? badge;
  final bool selected;
  final VoidCallback onTap;

  @override
  State<_CanvasItemPill> createState() => _CanvasItemPillState();
}

class _CanvasItemPillState extends State<_CanvasItemPill> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final bg = widget.selected
        ? kb.surface
        : _hovered
        ? kb.hover
        : kb.subtle;
    final fg = widget.selected ? kb.fg : kb.fgMuted;

    return Semantics(
      button: true,
      selected: widget.selected,
      child: MouseRegion(
        cursor: SystemMouseCursors.click,
        onEnter: (_) => setState(() => _hovered = true),
        onExit: (_) => setState(() => _hovered = false),
        child: GestureDetector(
          behavior: HitTestBehavior.opaque,
          onTap: widget.onTap,
          child: Container(
            constraints: const BoxConstraints(maxWidth: 196),
            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3.5),
            decoration: BoxDecoration(
              color: bg,
              borderRadius: kb.borderRadiusMenuItem,
              boxShadow: widget.selected ? kb.shadowCard : null,
            ),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: <Widget>[
                Icon(
                  widget.icon,
                  size: 12.5,
                  color: widget.selected ? kb.primary : kb.fgMuted,
                ),
                const SizedBox(width: 5),
                Flexible(
                  child: Text(
                    widget.label,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: kb.uiTextStyle(
                      fontSize: 11.5,
                      fontWeight: widget.selected
                          ? FontWeight.w600
                          : FontWeight.w400,
                      color: fg,
                    ),
                  ),
                ),
                if (widget.badge case final badge?) ...<Widget>[
                  const SizedBox(width: 4),
                  Text(
                    badge,
                    style: kb.monoTextStyle(
                      fontSize: 10,
                      color: widget.selected ? kb.tintFg : kb.fgFaint,
                    ),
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

class _FileTreeRow extends StatefulWidget {
  const _FileTreeRow({
    required this.icon,
    required this.label,
    this.badge,
    required this.selected,
    required this.onTap,
  });

  final IconData icon;
  final String label;
  final String? badge;
  final bool selected;
  final VoidCallback onTap;

  @override
  State<_FileTreeRow> createState() => _FileTreeRowState();
}

class _FileTreeRowState extends State<_FileTreeRow> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return MouseRegion(
      cursor: SystemMouseCursors.click,
      onEnter: (_) => setState(() => _hovered = true),
      onExit: (_) => setState(() => _hovered = false),
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTap: widget.onTap,
        child: Container(
          margin: const EdgeInsets.only(bottom: 2),
          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 6),
          decoration: BoxDecoration(
            color: widget.selected
                ? kb.subtle
                : _hovered
                ? kb.hover
                : Colors.transparent,
            borderRadius: kb.borderRadiusMenuItem,
          ),
          child: Row(
            children: <Widget>[
              Icon(
                widget.icon,
                size: 13.5,
                color: widget.selected ? kb.primary : kb.fgMuted,
              ),
              const SizedBox(width: 7),
              Expanded(
                child: Text(
                  widget.label,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: kb.uiTextStyle(
                    fontSize: 12.5,
                    fontWeight: widget.selected
                        ? FontWeight.w600
                        : FontWeight.w400,
                    color: widget.selected ? kb.fg : kb.fgMuted,
                  ),
                ),
              ),
              if (widget.badge case final badge?) ...<Widget>[
                const SizedBox(width: 4),
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 5,
                    vertical: 1,
                  ),
                  decoration: BoxDecoration(
                    color: kb.subtle,
                    borderRadius: BorderRadius.circular(4),
                  ),
                  child: Text(
                    badge,
                    style: kb.uiTextStyle(fontSize: 10, color: kb.fgMuted),
                  ),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

class _TerminalCommandCard extends StatefulWidget {
  const _TerminalCommandCard({
    required this.command,
    required this.initiallyExpanded,
  });

  final Map<String, dynamic> command;
  final bool initiallyExpanded;

  @override
  State<_TerminalCommandCard> createState() => _TerminalCommandCardState();
}

class _TerminalCommandCardState extends State<_TerminalCommandCard> {
  late bool _expanded = widget.initiallyExpanded;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final command = widget.command;
    final state = command['state'];
    final exitCode = command['exitCode'];
    final stdout = '${command['stdout'] ?? ''}';
    final stderr = '${command['stderr'] ?? ''}';
    final hasOutput = stdout.isNotEmpty || stderr.isNotEmpty;
    final ok =
        exitCode == 0 ||
        (exitCode == null && const {'completed', 'succeeded'}.contains(state));
    final failed =
        (exitCode is int && exitCode != 0) ||
        const {'failed', 'timed_out'}.contains(state);
    final statusLabel =
        const {
          'running': '执行中',
          'completed': '已完成',
          'succeeded': '已完成',
          'failed': '失败',
          'cancelled': '已取消',
          'timed_out': '已超时',
          'queued': '排队中',
        }[state] ??
        '${state ?? '未知'}';
    final exitText = exitCode != null ? 'exit $exitCode' : statusLabel;

    return Container(
      margin: const EdgeInsets.only(bottom: 10),
      decoration: BoxDecoration(
        color: kb.codeBg,
        borderRadius: kb.borderRadiusCard,
      ),
      clipBehavior: Clip.antiAlias,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          InkWell(
            onTap: hasOutput
                ? () => setState(() => _expanded = !_expanded)
                : null,
            child: Container(
              color: kb.codeHead,
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
              child: Row(
                children: <Widget>[
                  Text(
                    '\$',
                    style: kb.monoTextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.w600,
                      color: kb.codeMuted,
                    ),
                  ),
                  const SizedBox(width: 7),
                  Expanded(
                    child: SelectableText(
                      '${command['command'] ?? '命令'}',
                      style: kb.monoTextStyle(fontSize: 12.5, color: kb.codeFg),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 6,
                      vertical: 2,
                    ),
                    decoration: BoxDecoration(
                      color: ok
                          ? kb.success.withValues(alpha: 0.18)
                          : failed
                          ? kb.danger.withValues(alpha: 0.2)
                          : kb.codeBg,
                      borderRadius: BorderRadius.circular(5),
                    ),
                    child: Text(
                      exitText,
                      style: kb.monoTextStyle(
                        fontSize: 11,
                        fontWeight: FontWeight.w500,
                        color: ok
                            ? kb.success
                            : failed
                            ? kb.danger
                            : kb.codeMuted,
                      ),
                    ),
                  ),
                  if (hasOutput) ...<Widget>[
                    const SizedBox(width: 6),
                    Icon(
                      _expanded
                          ? LucideIcons.chevronDown
                          : LucideIcons.chevronRight,
                      size: 14,
                      color: kb.codeMuted,
                    ),
                  ],
                ],
              ),
            ),
          ),
          if (_expanded && hasOutput)
            Padding(
              padding: const EdgeInsets.all(12),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: <Widget>[
                  if (stdout.isNotEmpty) ...<Widget>[
                    Text(
                      '标准输出',
                      style: kb.uiTextStyle(fontSize: 11, color: kb.codeMuted),
                    ),
                    const SizedBox(height: 4),
                    SelectableText(
                      stdout,
                      style: kb.monoTextStyle(
                        fontSize: 12,
                        height: 1.5,
                        color: kb.codeFg,
                      ),
                    ),
                  ],
                  if (stderr.isNotEmpty) ...<Widget>[
                    if (stdout.isNotEmpty) const SizedBox(height: 10),
                    Text(
                      '标准错误',
                      style: kb.uiTextStyle(fontSize: 11, color: kb.danger),
                    ),
                    const SizedBox(height: 4),
                    SelectableText(
                      stderr,
                      style: kb.monoTextStyle(
                        fontSize: 12,
                        height: 1.5,
                        color: kb.danger,
                      ),
                    ),
                  ],
                  if (command['truncated'] == true) ...<Widget>[
                    const SizedBox(height: 6),
                    Text(
                      '输出已截断',
                      style: kb.uiTextStyle(fontSize: 11, color: kb.codeMuted),
                    ),
                  ],
                ],
              ),
            ),
        ],
      ),
    );
  }
}

class _CanvasMenuOption extends StatefulWidget {
  const _CanvasMenuOption({
    required this.label,
    required this.selected,
    required this.onTap,
  });

  final String label;
  final bool selected;
  final VoidCallback onTap;

  @override
  State<_CanvasMenuOption> createState() => _CanvasMenuOptionState();
}

class _CanvasMenuOptionState extends State<_CanvasMenuOption> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return MouseRegion(
      cursor: SystemMouseCursors.click,
      onEnter: (_) => setState(() => _hovered = true),
      onExit: (_) => setState(() => _hovered = false),
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTap: widget.onTap,
        child: Container(
          constraints: const BoxConstraints(minHeight: 30),
          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 5),
          decoration: BoxDecoration(
            color: widget.selected
                ? kb.tint
                : _hovered
                ? kb.hover
                : Colors.transparent,
            borderRadius: kb.borderRadiusMenuItem,
          ),
          child: Row(
            children: <Widget>[
              SizedBox(
                width: 16,
                child: widget.selected
                    ? Icon(LucideIcons.check, size: 13, color: kb.primary)
                    : null,
              ),
              Expanded(
                child: Text(
                  widget.label,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: kb.uiTextStyle(
                    fontSize: 12.5,
                    fontWeight: widget.selected
                        ? FontWeight.w600
                        : FontWeight.w400,
                    color: widget.selected ? kb.tintFg : kb.fg,
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
