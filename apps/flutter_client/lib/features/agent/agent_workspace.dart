import 'dart:convert';

import 'package:file_selector/file_selector.dart';
// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../data/api_client.dart';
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
  String workspacePath,
  String fileName,
});

enum AgentWorkspaceTab { outputs, inputs, files }

typedef AgentWorkspaceSelection = ({
  String taskId,
  AgentWorkspaceTab tab,
  String? outputId,
  String? filePath,
  String? proposalId,
});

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
  final AgentWorkspaceSelection? selection;
  final ValueChanged<AgentWorkspaceSelection>? onSelectionChanged;
  final Widget Function(Map<String, dynamic>, VoidCallback)?
  buildProposalReview;

  @override
  State<AgentWorkspace> createState() => _AgentWorkspaceState();
}

class _AgentWorkspaceState extends State<AgentWorkspace> {
  late final AgentWorkspaceRepository repository;
  late String _dialogTaskId;
  AgentWorkspaceTab _dialogTab = AgentWorkspaceTab.outputs;
  String get taskId => widget.selection?.taskId ?? _dialogTaskId;
  AgentWorkspaceTab get activeTab => widget.selection?.tab ?? _dialogTab;
  AgentWorkspaceData? data;
  bool loading = false;
  String? error;
  int generation = 0;

  @override
  void initState() {
    super.initState();
    repository = AgentWorkspaceRepository(widget.api);
    _dialogTaskId = widget.initialTaskId;
    widget.controller.addListener(_changed);
    _load();
  }

  @override
  void dispose() {
    generation++;
    widget.controller.removeListener(_changed);
    super.dispose();
  }

  @override
  void didUpdateWidget(covariant AgentWorkspace oldWidget) {
    super.didUpdateWidget(oldWidget);
    if ((oldWidget.selection?.taskId ?? oldWidget.initialTaskId) != taskId) {
      data = null;
      _load();
    }
  }

  void _selectTask(String id) {
    if (taskId == id) return;
    if (widget.selection case final selection?) {
      widget.onSelectionChanged?.call((
        taskId: id,
        tab: selection.tab,
        outputId: null,
        filePath: null,
        proposalId: null,
      ));
      return;
    }
    setState(() {
      _dialogTaskId = id;
      data = null;
    });
    _load();
  }

  void _selectTab(AgentWorkspaceTab next) {
    if (widget.selection case final selection?) {
      widget.onSelectionChanged?.call((
        taskId: selection.taskId,
        tab: next,
        outputId: selection.outputId,
        filePath: selection.filePath,
        proposalId: next == AgentWorkspaceTab.outputs
            ? selection.proposalId
            : null,
      ));
    } else {
      setState(() => _dialogTab = next);
    }
  }

  Map<String, dynamic>? get task {
    final matches =
        (widget.controller.snapshot?.tasks ?? <Map<String, dynamic>>[]).where(
          (t) => t['id'] == taskId,
        );
    return matches.isEmpty ? null : matches.first;
  }

  void _changed() {
    if (mounted) setState(() {});
  }

  Future<void> _load() async {
    final target = task;
    if (target == null) return;
    final current = ++generation;
    setState(() {
      loading = true;
      error = null;
    });
    try {
      final result = await repository.load(target);
      if (!mounted || current != generation) return;
      setState(() {
        data = result;
        loading = false;
      });
    } catch (e) {
      if (mounted && current == generation) {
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

  @override
  Widget build(BuildContext context) {
    return ensureAgentShadTheme(context, child: Builder(builder: _buildBody));
  }

  Widget _buildBody(BuildContext context) {
    final kb = context.kb;
    final tasks = widget.controller.snapshot?.tasks ?? <Map<String, dynamic>>[];
    final view = current;
    final selection = widget.selection;

    final content = Material(
      color: kb.panel,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          WindowDragArea(
            child: Container(
              height: 46,
              color: kb.surface,
              padding: const EdgeInsets.fromLTRB(14, 0, 8, 0),
              child: Row(
                children: <Widget>[
                  Icon(LucideIcons.layers, size: 15, color: kb.primary),
                  const SizedBox(width: 7),
                  Text(
                    '任务工作台',
                    style: kb.uiTextStyle(
                      fontSize: 13,
                      fontWeight: FontWeight.w600,
                      color: kb.fg,
                    ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: DropdownButtonHideUnderline(
                      child: DropdownButton<String>(
                        isDense: true,
                        isExpanded: true,
                        dropdownColor: kb.surface,
                        style: kb.uiTextStyle(
                          fontSize: 12.5,
                          color: kb.fgMuted,
                        ),
                        value: tasks.any((t) => t['id'] == taskId)
                            ? taskId
                            : null,
                        items: <DropdownMenuItem<String>>[
                          for (final t in tasks)
                            DropdownMenuItem<String>(
                              value: '${t['id']}',
                              child: Text(
                                '${t['goal'] ?? '任务'}',
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                              ),
                            ),
                        ],
                        onChanged: (value) {
                          if (value != null) _selectTask(value);
                        },
                      ),
                    ),
                  ),
                  IconButton(
                    tooltip: '刷新工作台',
                    onPressed: loading ? null : _load,
                    icon: Icon(
                      LucideIcons.refreshCw,
                      size: 15,
                      color: kb.fgMuted,
                    ),
                  ),
                  IconButton(
                    tooltip: '关闭工作台',
                    onPressed: widget.onClose ?? () => Navigator.pop(context),
                    icon: Icon(LucideIcons.x, size: 16, color: kb.fgMuted),
                  ),
                ],
              ),
            ),
          ),
          Divider(height: 1, thickness: 1, color: kb.line),
          Padding(
            padding: const EdgeInsets.fromLTRB(12, 8, 12, 8),
            child: ShadTabs<AgentWorkspaceTab>(
              value: activeTab,
              onChanged: _selectTab,
              tabs: const <ShadTab<AgentWorkspaceTab>>[
                ShadTab<AgentWorkspaceTab>(
                  value: AgentWorkspaceTab.outputs,
                  child: Text('产物'),
                ),
                ShadTab<AgentWorkspaceTab>(
                  value: AgentWorkspaceTab.inputs,
                  child: Text('输入'),
                ),
                ShadTab<AgentWorkspaceTab>(
                  value: AgentWorkspaceTab.files,
                  child: Text('文件与终端'),
                ),
              ],
            ),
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
                            title: '无法读取当前任务工作台',
                          ),
                  )
                : selection == null
                ? switch (activeTab) {
                    AgentWorkspaceTab.outputs => _outputs(view),
                    AgentWorkspaceTab.inputs => _inputs(view),
                    AgentWorkspaceTab.files => _files(view),
                  }
                : switch (selection.tab) {
                    AgentWorkspaceTab.inputs => _inputs(view),
                    AgentWorkspaceTab.files => _inlineFiles(view, selection),
                    AgentWorkspaceTab.outputs => _inlineOutputs(
                      view,
                      selection,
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

  Widget _inlineOutputs(
    AgentWorkspaceData view,
    AgentWorkspaceSelection selection,
  ) {
    final kb = context.kb;
    final outputs = view.outputs;
    final proposals = view.proposals.where(
      (proposal) =>
          ['document_edit', 'document_create'].contains(proposal['kind']),
    );
    if (outputs.isEmpty && proposals.isEmpty) return _outputs(view);
    final selected =
        outputs.where((item) => item['id'] == selection.outputId).firstOrNull ??
        outputs.firstOrNull;
    final review = proposals
        .where((item) => item['id'] == selection.proposalId)
        .firstOrNull;
    final buildReview = widget.buildProposalReview;
    void choose({String? outputId, String? proposalId}) =>
        widget.onSelectionChanged?.call((
          taskId: selection.taskId,
          tab: selection.tab,
          outputId: outputId ?? selection.outputId,
          filePath: selection.filePath,
          proposalId: proposalId,
        ));
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
          child: Row(
            spacing: 8,
            children: [
              for (final proposal in proposals)
                ChoiceChip(
                  avatar: Icon(
                    LucideIcons.fileDiff,
                    size: 14,
                    color: identical(review, proposal)
                        ? kb.primary
                        : kb.fgMuted,
                  ),
                  label: Text('${proposal['summary'] ?? '提案'}'),
                  selected: identical(review, proposal),
                  onSelected: (selected) {
                    if (buildReview == null) {
                      widget.onReviewProposal(proposal);
                    } else {
                      choose(
                        proposalId: selected ? proposal['id'] as String? : null,
                      );
                    }
                  },
                ),
              for (final item in outputs)
                ChoiceChip(
                  label: Text('${item['fileName'] ?? '文件'}'),
                  selected: review == null && identical(item, selected),
                  onSelected: (_) => choose(outputId: item['id'] as String?),
                ),
            ],
          ),
        ),
        Divider(height: 1, color: kb.line),
        if (review != null && buildReview != null)
          Expanded(
            child: KeyedSubtree(
              key: ValueKey((taskId, view.task['goalRevision'], review['id'])),
              child: buildReview(review, () => choose()),
            ),
          )
        else if (selected?['assetId'] is String)
          Expanded(
            child: _AssetViewer(
              key: ValueKey((
                taskId,
                view.task['goalRevision'],
                selected!['id'],
                selected['assetId'],
                selected['sha256'],
              )),
              repository: repository,
              item: selected,
              outputPath: selected['workspacePath'] as String?,
              allowArticleActions: widget.allowArticleActions,
              embedded: true,
              onArticleAction: (action) =>
                  _finishArticleAction(action, view.task, selected),
            ),
          )
        else if (selected != null)
          const Expanded(
            child: KbEmptyState(icon: LucideIcons.fileX, title: '暂无附件'),
          )
        else if (proposals.isNotEmpty)
          const Expanded(
            child: KbEmptyState(
              icon: LucideIcons.fileDiff,
              title: '选择文章提案开始审阅',
            ),
          ),
      ],
    );
  }

  Widget _outputs(AgentWorkspaceData view) => ListView(
    padding: const EdgeInsets.all(14),
    children: [
      if (view.outputs.isEmpty &&
          !view.proposals.any(
            (p) => ['document_edit', 'document_create'].contains(p['kind']),
          ))
        const KbEmptyState(icon: LucideIcons.packageOpen, title: '暂无产物')
      else
        SettingsGroup(
          children: <Widget>[
            for (final p in view.proposals)
              if (['document_edit', 'document_create'].contains(p['kind']))
                SettingsRow(
                  leading: Icon(
                    LucideIcons.fileDiff,
                    size: 16,
                    color: context.kb.primary,
                  ),
                  title: '${p['summary'] ?? '提案'}',
                  description:
                      '提案 · ${agentProposalStatusMeta(p['status']).label}',
                  trailing: Icon(
                    LucideIcons.chevronRight,
                    size: 15,
                    color: context.kb.fgFaint,
                  ),
                  onTap: () => widget.onReviewProposal(p),
                ),
            for (final item in view.outputs)
              _assetRow(
                item,
                subtitle: '产物 · ${item['relativePath'] ?? ''}',
                output: true,
              ),
          ],
        ),
    ],
  );

  Widget _inputs(AgentWorkspaceData view) => ListView(
    padding: const EdgeInsets.all(14),
    children: [
      if (view.inputs.isEmpty && view.materials.isEmpty)
        const KbEmptyState(icon: LucideIcons.bookOpen, title: '暂无输入材料')
      else
        SettingsGroup(
          children: <Widget>[
            for (final item in view.inputs)
              _assetRow(item, subtitle: '输入文件 · ${item['size'] ?? 0} 字节'),
            for (final material in view.materials)
              SettingsRow(
                leading: Icon(
                  LucideIcons.bookOpen,
                  size: 16,
                  color: context.kb.fgMuted,
                ),
                title: '${material['title'] ?? '材料'}',
                description:
                    '${agentMap(material['card'])['summary'] ?? '修订 ${material['revision'] ?? '—'}'}',
                trailing: Icon(
                  LucideIcons.chevronRight,
                  size: 15,
                  color: context.kb.fgFaint,
                ),
                onTap: () => showAgentMaterial(
                  context,
                  repository: repository,
                  taskId: taskId,
                  material: material,
                  isScopeCurrent: widget.isMaterialScopeCurrent,
                  onOpenDocument: widget.onOpenDocument,
                ),
              ),
          ],
        ),
    ],
  );

  Widget _inlineFiles(
    AgentWorkspaceData view,
    AgentWorkspaceSelection selection,
  ) {
    final kb = context.kb;
    final files = {for (final file in view.files) workspaceFilePath(file): file}
      ..remove('');
    final target = selection.filePath;
    final selected = target == null
        ? files.values.firstOrNull
        : findWorkspaceFile(files.values, target);
    final selectedPath = selected == null ? null : workspaceFilePath(selected);
    void select(String? path) {
      if (path == null) return;
      widget.onSelectionChanged?.call((
        taskId: taskId,
        tab: AgentWorkspaceTab.files,
        outputId: selection.outputId,
        filePath: path,
        proposalId: null,
      ));
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (view.sandbox.isNotEmpty) _sandboxStatus(view),
        Expanded(
          child: LayoutBuilder(
            builder: (context, constraints) {
              final preview = selected == null
                  ? KbEmptyState(
                      icon: LucideIcons.fileCode,
                      title: target == null ? '暂无文件' : '找不到工作区文件：$target',
                    )
                  : selected['assetId'] is String
                  ? _AssetViewer(
                      key: ValueKey((
                        taskId,
                        view.task['goalRevision'],
                        selectedPath,
                        selected['assetId'],
                        selected['sha256'],
                      )),
                      repository: repository,
                      item: selected,
                      outputPath: null,
                      allowArticleActions: false,
                      embedded: true,
                    )
                  : Center(
                      child: Padding(
                        padding: const EdgeInsets.all(16),
                        child: Text(
                          '$selectedPath\n仅在沙箱临时目录中，尚未持久化为可下载文件。',
                          textAlign: TextAlign.center,
                          style: kb.uiTextStyle(
                            fontSize: 12.5,
                            color: kb.fgMuted,
                          ),
                        ),
                      ),
                    );
              if (files.isEmpty) return preview;
              if (constraints.maxWidth >= 560) {
                return Row(
                  children: [
                    SizedBox(
                      width: 184,
                      child: ListView(
                        padding: const EdgeInsets.all(6),
                        children: [
                          for (final entry in files.entries)
                            InkWell(
                              borderRadius: kb.borderRadiusMenuItem,
                              onTap: () => select(entry.key),
                              child: Container(
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 8,
                                  vertical: 7,
                                ),
                                decoration: BoxDecoration(
                                  color: entry.key == selectedPath
                                      ? kb.surface
                                      : Colors.transparent,
                                  borderRadius: kb.borderRadiusMenuItem,
                                  border: entry.key == selectedPath
                                      ? Border.all(color: kb.line)
                                      : null,
                                ),
                                child: Text(
                                  '${entry.value['fileName'] ?? entry.key}',
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: kb.uiTextStyle(
                                    fontSize: 12.5,
                                    fontWeight: entry.key == selectedPath
                                        ? FontWeight.w600
                                        : FontWeight.w400,
                                    color: kb.fg,
                                  ),
                                ),
                              ),
                            ),
                        ],
                      ),
                    ),
                    VerticalDivider(width: 1, color: kb.line),
                    Expanded(child: preview),
                  ],
                );
              }
              return Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 12),
                    child: DropdownButtonHideUnderline(
                      child: DropdownButton<String>(
                        isExpanded: true,
                        hint: const Text('选择工作区文件'),
                        value: selectedPath,
                        items: [
                          for (final path in files.keys)
                            DropdownMenuItem(
                              value: path,
                              child: Text(
                                path,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                              ),
                            ),
                        ],
                        onChanged: select,
                      ),
                    ),
                  ),
                  Divider(height: 1, color: kb.line),
                  Expanded(child: preview),
                ],
              );
            },
          ),
        ),
        Divider(height: 1, color: kb.line),
        ExpansionTile(
          title: Text(
            '终端记录',
            style: kb.uiTextStyle(
              fontSize: 13,
              fontWeight: FontWeight.w600,
              color: kb.fg,
            ),
          ),
          initiallyExpanded: view.commands.isNotEmpty,
          children: [
            SizedBox(
              height: 140,
              child: ListView(
                padding: const EdgeInsets.symmetric(horizontal: 12),
                children: _terminalRecords(view),
              ),
            ),
          ],
        ),
      ],
    );
  }

  Widget _sandboxStatus(AgentWorkspaceData view) {
    final kb = context.kb;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
      decoration: BoxDecoration(
        color: kb.surface,
        border: Border(bottom: BorderSide(color: kb.line)),
      ),
      child: Row(
        children: <Widget>[
          Icon(LucideIcons.terminal, size: 15, color: kb.fgMuted),
          const SizedBox(width: 8),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                Text(
                  '沙箱 · ${_sandboxStatusLabel(view.sandbox['status'])}',
                  style: kb.uiTextStyle(
                    fontSize: 12.5,
                    fontWeight: FontWeight.w500,
                    color: kb.fg,
                  ),
                ),
                Text(
                  view.sandbox['allowInternet'] == true ? '已允许联网' : '未显示联网许可',
                  style: kb.uiTextStyle(fontSize: 11.5, color: kb.fgMuted),
                ),
              ],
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

  Widget _files(AgentWorkspaceData view) {
    final kb = context.kb;
    return ListView(
      padding: const EdgeInsets.all(14),
      children: [
        if (view.sandbox.isNotEmpty) ...[
          Container(
            margin: const EdgeInsets.only(bottom: 12),
            decoration: BoxDecoration(
              borderRadius: kb.borderRadiusGroup,
              border: Border.all(color: kb.line),
            ),
            clipBehavior: Clip.antiAlias,
            child: _sandboxStatus(view),
          ),
        ],
        if (view.files.isEmpty)
          const SettingsGroup(
            title: '文件',
            children: [SettingsRow(title: '暂无文件')],
          )
        else
          SettingsGroup(
            title: '文件',
            children: [
              for (final item in view.files)
                _assetRow(
                  item,
                  subtitle:
                      '${item['relativePath'] ?? item['workspacePath'] ?? ''}',
                ),
            ],
          ),
        const SizedBox(height: 8),
        Text(
          '终端记录',
          style: kb.uiTextStyle(
            fontSize: 12,
            fontWeight: FontWeight.w500,
            color: kb.fgMuted,
          ),
        ),
        const SizedBox(height: 6),
        ..._terminalRecords(view),
      ],
    );
  }

  List<Widget> _terminalRecords(AgentWorkspaceData view) {
    final kb = context.kb;
    return [
      if (view.commands.isEmpty)
        Padding(
          padding: const EdgeInsets.symmetric(vertical: 8),
          child: Text(
            '暂无终端记录',
            style: kb.uiTextStyle(fontSize: 12.5, color: kb.fgFaint),
          ),
        ),
      for (final command in view.commands)
        Container(
          margin: const EdgeInsets.only(bottom: 8),
          decoration: BoxDecoration(
            color: kb.codeBg,
            borderRadius: kb.borderRadiusSurface,
            border: Border.all(color: kb.codeHead),
          ),
          clipBehavior: Clip.antiAlias,
          child: ExpansionTile(
            iconColor: kb.codeMuted,
            collapsedIconColor: kb.codeMuted,
            title: SelectableText(
              '${command['command'] ?? '命令'}',
              style: kb.monoTextStyle(fontSize: 12.5, color: kb.codeFg),
            ),
            subtitle: Text(
              '${const {'running': '执行中', 'completed': '已完成', 'failed': '失败', 'cancelled': '已取消', 'timed_out': '已超时', 'queued': '排队中'}[command['state']] ?? '${command['state'] ?? '未知'}'} · 退出码 ${command['exitCode'] ?? '—'}${command['truncated'] == true ? ' · 已截断' : ''}',
              style: kb.uiTextStyle(fontSize: 11.5, color: kb.codeMuted),
            ),
            children: [
              if ('${command['stdout'] ?? ''}'.isNotEmpty)
                Padding(
                  padding: const EdgeInsets.fromLTRB(14, 0, 14, 10),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Text(
                        '标准输出',
                        style: kb.uiTextStyle(
                          fontSize: 11,
                          color: kb.codeMuted,
                        ),
                      ),
                      const SizedBox(height: 4),
                      SelectableText(
                        '${command['stdout']}',
                        style: kb.monoTextStyle(
                          fontSize: 12,
                          height: 1.5,
                          color: kb.codeFg,
                        ),
                      ),
                    ],
                  ),
                ),
              if ('${command['stderr'] ?? ''}'.isNotEmpty)
                Padding(
                  padding: const EdgeInsets.fromLTRB(14, 0, 14, 10),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Text(
                        '标准错误',
                        style: kb.uiTextStyle(fontSize: 11, color: kb.danger),
                      ),
                      const SizedBox(height: 4),
                      SelectableText(
                        '${command['stderr']}',
                        style: kb.monoTextStyle(
                          fontSize: 12,
                          height: 1.5,
                          color: kb.danger,
                        ),
                      ),
                    ],
                  ),
                ),
            ],
          ),
        ),
    ];
  }

  Widget _assetRow(
    Map<String, dynamic> item, {
    required String subtitle,
    bool output = false,
  }) {
    final kb = context.kb;
    final hasAsset = item['assetId'] is String;
    return SettingsRow(
      leading: Icon(
        output ? LucideIcons.fileOutput : LucideIcons.fileText,
        size: 16,
        color: output ? kb.primary : kb.fgMuted,
      ),
      title: '${item['fileName'] ?? '文件'}',
      description: subtitle,
      trailing: hasAsset
          ? Icon(LucideIcons.chevronRight, size: 15, color: kb.fgFaint)
          : Text(
              '暂无附件',
              style: kb.uiTextStyle(fontSize: 11.5, color: kb.fgFaint),
            ),
      onTap: hasAsset ? () => _openAsset(item, output: output) : null,
    );
  }

  Future<void> _openAsset(
    Map<String, dynamic> item, {
    required bool output,
  }) async {
    final path = output ? item['workspacePath'] as String? : null;
    final originalTask = task;
    final action = await showDialog<AgentWorkspaceArticleAction>(
      context: context,
      builder: (_) => _AssetViewer(
        repository: repository,
        item: item,
        outputPath: path,
        allowArticleActions: widget.allowArticleActions,
      ),
    );
    if (!mounted || action == null || originalTask == null) return;
    _finishArticleAction(action, originalTask, item);
  }

  void _finishArticleAction(
    AgentWorkspaceArticleAction action,
    Map<String, dynamic> originalTask,
    Map<String, dynamic> item,
  ) {
    final path = item['workspacePath'];
    final fileName = item['fileName'];
    if (path is! String || fileName is! String) return;
    final latest = current;
    if (latest == null ||
        latest.task['id'] != originalTask['id'] ||
        latest.task['goalRevision'] != originalTask['goalRevision'] ||
        !latest.outputs.any(
          (candidate) =>
              candidate['id'] == item['id'] &&
              candidate['workspacePath'] == path &&
              candidate['assetId'] == item['assetId'],
        )) {
      setState(() => error = '产物已变更，请刷新工作台后重新选择。');
      return;
    }
    final request = (action: action, workspacePath: path, fileName: fileName);
    if (widget.onArticleRequest case final handle?) {
      handle(request);
    } else {
      Navigator.of(context).pop<AgentWorkspaceArticleRequest>(request);
    }
  }
}

class _AssetViewer extends StatefulWidget {
  const _AssetViewer({
    super.key,
    required this.repository,
    required this.item,
    required this.outputPath,
    required this.allowArticleActions,
    this.onArticleAction,
    this.embedded = false,
  });
  final AgentWorkspaceRepository repository;
  final Map<String, dynamic> item;
  final String? outputPath;
  final bool allowArticleActions;
  final bool embedded;
  final ValueChanged<AgentWorkspaceArticleAction>? onArticleAction;

  @override
  State<_AssetViewer> createState() => _AssetViewerState();
}

class _AssetViewerState extends State<_AssetViewer> {
  Uint8List? bytes;
  String? error, actionStatus, decodedText;
  bool loading = true;
  bool downloading = false;

  String get _name => '${widget.item['fileName'] ?? ''}'.toLowerCase();
  String get _mime => '${widget.item['contentType'] ?? ''}'
      .toLowerCase()
      .split(';')
      .first
      .trim();
  bool get _image =>
      ['.png', '.jpg', '.jpeg', '.gif', '.webp'].any(_name.endsWith) ||
      ['image/png', 'image/jpeg', 'image/gif', 'image/webp'].contains(_mime);
  bool get _svg => _name.endsWith('.svg') || _mime == 'image/svg+xml';
  bool get _html =>
      _name.endsWith('.html') || _name.endsWith('.htm') || _mime == 'text/html';

  String? _decodeText(Uint8List data) {
    if (_image && !_svg && !_html) return null;
    try {
      final text = utf8.decode(data);
      return text.contains('\u0000') ? null : text;
    } on FormatException {
      return null;
    }
  }

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      loading = true;
      bytes = null;
      decodedText = null;
      error = null;
    });
    try {
      if (!workspaceCanPreview(widget.item)) {
        throw StateError('文件超过 6 MiB 预览上限。');
      }
      final value = await widget.repository.asset(widget.item);
      if (value.length > 6 * 1024 * 1024) throw StateError('文件超过 6 MiB 预览上限。');
      if (mounted) {
        setState(() {
          bytes = value;
          decodedText = _decodeText(value);
        });
      }
    } catch (e) {
      if (mounted) setState(() => error = '$e');
    } finally {
      if (mounted) setState(() => loading = false);
    }
  }

  Future<void> _save() async {
    if (downloading) return;
    setState(() => downloading = true);
    try {
      final raw = '${widget.item['fileName'] ?? 'download'}';
      final name = raw.replaceAll(RegExp(r'[\\/\x00-\x1f]'), '_');
      final location = await getSaveLocation(suggestedName: name);
      if (location == null) return;
      final data = bytes ?? await widget.repository.asset(widget.item);
      await XFile.fromData(data, name: name).saveTo(location.path);
    } catch (e) {
      if (mounted) setState(() => error = '保存失败：$e');
    } finally {
      if (mounted) setState(() => downloading = false);
    }
  }

  Future<void> _copyOutput(String path) async {
    final text = decodedText;
    try {
      await Clipboard.setData(ClipboardData(text: text ?? path));
      if (mounted) {
        setState(() => actionStatus = text == null ? '已复制路径' : '已复制内容');
      }
    } catch (_) {
      if (mounted) setState(() => actionStatus = '复制失败，请重试');
    }
  }

  Widget _articleMenu() => MenuAnchor(
    builder: (context, controller, _) => ShadButton(
      size: ShadButtonSize.sm,
      onPressed: controller.isOpen ? controller.close : controller.open,
      leading: const Icon(LucideIcons.filePlus2, size: 14),
      child: const Text('写入文章'),
    ),
    menuChildren: [
      MenuItemButton(
        onPressed: () =>
            _chooseArticleAction(AgentWorkspaceArticleAction.create),
        child: const Text('作为新文章草稿（进入审批）'),
      ),
      MenuItemButton(
        onPressed: () =>
            _chooseArticleAction(AgentWorkspaceArticleAction.insert),
        child: const Text('插入到已有文章（进入审批）'),
      ),
    ],
  );

  void _chooseArticleAction(AgentWorkspaceArticleAction action) {
    if (!mounted) return;
    if (widget.onArticleAction case final handle?) {
      handle(action);
    } else {
      Navigator.pop(context, action);
    }
  }

  @override
  Widget build(BuildContext context) {
    return ensureAgentShadTheme(context, child: Builder(builder: _buildBody));
  }

  Widget _buildBody(BuildContext context) {
    final kb = context.kb;
    final preview = loading
        ? const Center(child: AgentLoadingPlaceholder(lines: 4))
        : error != null
        ? SelectableText(
            error!,
            style: kb.uiTextStyle(fontSize: 13, color: kb.danger),
          )
        : _preview();
    final actions = <Widget>[
      TextButton(
        onPressed: loading || downloading ? null : _save,
        child: Text(downloading ? '下载中…' : '下载'),
      ),
      if (error != null && workspaceCanPreview(widget.item))
        ShadButton.outline(
          size: ShadButtonSize.sm,
          onPressed: downloading ? null : _load,
          child: const Text('重试预览'),
        ),
      if (widget.outputPath case final path? when path.isNotEmpty) ...[
        if (widget.allowArticleActions && widget.item['fileName'] is String)
          _articleMenu(),
        PopupMenuButton<String>(
          tooltip: '更多产物操作',
          icon: Icon(LucideIcons.ellipsis, size: 16, color: kb.fgMuted),
          color: kb.surface,
          onSelected: (_) => _copyOutput(path),
          itemBuilder: (_) => [
            PopupMenuItem(
              value: 'copy',
              child: Text(decodedText == null ? '复制工作区路径' : '复制文本内容'),
            ),
          ],
        ),
      ],
      if (actionStatus case final status?)
        Semantics(
          liveRegion: true,
          child: Text(
            status,
            style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted),
          ),
        ),
    ];
    if (widget.embedded) {
      return Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Expanded(
            child: Padding(padding: const EdgeInsets.all(12), child: preview),
          ),
          Divider(height: 1, color: kb.line),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
            child: Wrap(
              alignment: WrapAlignment.end,
              spacing: 6,
              crossAxisAlignment: WrapCrossAlignment.center,
              children: actions,
            ),
          ),
        ],
      );
    }
    final viewport = MediaQuery.sizeOf(context);
    return AlertDialog(
      title: Text('${widget.item['fileName'] ?? '文件'}'),
      content: ConstrainedBox(
        constraints: BoxConstraints(
          maxWidth: (viewport.width - 48).clamp(360.0, 720.0),
          maxHeight: (viewport.height * 0.78).clamp(280.0, 480.0),
        ),
        child: SizedBox(
          width: 720,
          height: (viewport.height * 0.78).clamp(280.0, 480.0),
          child: preview,
        ),
      ),
      actions: [
        ...actions,
        ShadButton.ghost(
          onPressed: () => Navigator.pop(context),
          child: const Text('关闭'),
        ),
      ],
    );
  }

  Widget _preview() {
    final data = bytes!;
    final name = _name;
    final mime = _mime;
    if (!_html && (_svg || _image)) {
      if (_svg && decodedText == null) {
        return const Center(child: Text('SVG 无法预览，可下载原文件。'));
      }
      return AgentWorkspaceImage(
        bytes: data,
        fileName: '${widget.item['fileName'] ?? '图像'}',
        svgSource: _svg ? decodedText : null,
      );
    }
    final decoded = decodedText;
    if (decoded == null) {
      return const Center(child: Text('此文件类型暂不支持预览，可下载查看。'));
    }
    if (_html) {
      return AgentWorkspaceHtml(source: decoded, api: widget.repository.api);
    }
    if (name.endsWith('.md') ||
        name.endsWith('.markdown') ||
        mime == 'text/markdown') {
      return AgentWorkspaceMarkdown(source: decoded);
    }
    if (name.endsWith('.csv') ||
        name.endsWith('.tsv') ||
        mime == 'text/csv' ||
        mime == 'text/tab-separated-values') {
      return AgentWorkspaceTable(
        source: decoded,
        tsv: name.endsWith('.tsv') || mime == 'text/tab-separated-values',
      );
    }
    return AgentWorkspaceSource(
      source: decoded,
      fileName: '${widget.item['fileName'] ?? ''}',
    );
  }
}
