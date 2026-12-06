// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';
import 'agent_skill_document.dart';
import 'agent_ui_kit.dart';

/// Reactive total byte budget and companion file count summary.
class AgentSkillBudgetSummary extends StatelessWidget {
  const AgentSkillBudgetSummary({
    super.key,
    required this.listenable,
    required this.totalBytesBuilder,
    required this.fileCount,
  });

  final Listenable listenable;
  final int Function() totalBytesBuilder;
  final int fileCount;

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: listenable,
    builder: (context, _) {
      final kb = context.kb;
      final totalBytes = totalBytesBuilder();
      final overLimit = totalBytes > maxSkillTotalBytes;
      final summary = fileCount > 0
          ? '总大小 ${formatSkillBytes(totalBytes)} / ${formatSkillBytes(maxSkillTotalBytes)} · $fileCount 个附带文件'
          : '总大小 ${formatSkillBytes(totalBytes)} / ${formatSkillBytes(maxSkillTotalBytes)}';
      return Text(
        summary,
        style: kb.uiTextStyle(
          fontSize: 12,
          color: overLimit ? kb.danger : kb.fgMuted,
        ),
      );
    },
  );
}

/// Primary SKILL.md tab (form mode and raw Markdown source mode).
class AgentSkillMainTab extends StatelessWidget {
  const AgentSkillMainTab({
    super.key,
    required this.nameController,
    required this.descriptionController,
    required this.instructionsController,
    required this.sourceController,
    required this.readOnly,
    required this.saving,
    required this.raw,
    required this.onModeChanged,
  });

  final TextEditingController nameController;
  final TextEditingController descriptionController;
  final TextEditingController instructionsController;
  final TextEditingController sourceController;
  final bool readOnly;
  final bool saving;
  final bool raw;
  final ValueChanged<bool> onModeChanged;

  Widget _field(
    BuildContext context,
    TextEditingController controller,
    String label, {
    int lines = 1,
    bool mono = false,
  }) {
    final kb = context.kb;
    final multiline = lines > 1;
    final outline = multiline
        ? OutlineInputBorder(
            borderRadius: kb.borderRadiusTile,
            borderSide: BorderSide(color: kb.hairline, width: 0.5),
          )
        : null;
    final focusedOutline = multiline
        ? OutlineInputBorder(
            borderRadius: kb.borderRadiusTile,
            borderSide: BorderSide(color: kb.amber, width: 1.2),
          )
        : null;
    return TextField(
      controller: controller,
      readOnly: readOnly || saving,
      minLines: lines,
      maxLines: lines == 1 ? 1 : null,
      style: mono
          ? kb.monoTextStyle(fontSize: 12.5, height: 1.55, color: kb.fg)
          : kb.uiTextStyle(fontSize: 13.5, height: 1.5, color: kb.fg),
      decoration: InputDecoration(
        labelText: label,
        border: outline,
        enabledBorder: outline,
        focusedBorder: focusedOutline,
      ),
    );
  }

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.stretch,
    mainAxisSize: MainAxisSize.min,
    children: <Widget>[
      if (!readOnly)
        Align(
          alignment: Alignment.centerLeft,
          child: ShadTabs<bool>(
            value: raw,
            onChanged: (value) {
              if (!saving) onModeChanged(value);
            },
            tabs: const <ShadTab<bool>>[
              ShadTab<bool>(value: false, child: Text('表单')),
              ShadTab<bool>(value: true, child: Text('源码')),
            ],
          ),
        ),
      const SizedBox(height: 12),
      if (raw) ...<Widget>[
        _field(context, sourceController, 'SKILL.md 源码', lines: 8, mono: true),
        const SizedBox(height: 6),
        Align(
          alignment: Alignment.centerRight,
          child: ShadButton.outline(
            size: ShadButtonSize.sm,
            onPressed: () {
              Clipboard.setData(ClipboardData(text: sourceController.text));
              showKbToast(context, '已复制源码');
            },
            leading: const Icon(LucideIcons.copy, size: 13),
            child: const Text('复制源码'),
          ),
        ),
      ] else ...<Widget>[
        _field(context, nameController, '技能名称'),
        const SizedBox(height: 12),
        _field(context, descriptionController, '技能简介', lines: 2),
        const SizedBox(height: 12),
        _field(context, instructionsController, '使用说明', lines: 5),
      ],
    ],
  );
}

/// Companion files tab for [AgentSkillEditor], supporting lazy loading,
/// retry on read error, per-file byte budget display, and dirty tracking.
class AgentSkillFilesTab extends StatelessWidget {
  const AgentSkillFilesTab({
    super.key,
    required this.pathController,
    required this.filterController,
    required this.contentController,
    required this.activePaths,
    required this.selectedPath,
    required this.selectedFileBytes,
    required this.selectedIsDirty,
    required this.readOnly,
    required this.saving,
    required this.fileLoading,
    required this.fileError,
    required this.onAddFile,
    required this.onFilterChanged,
    required this.onSelectFile,
    required this.onContentChanged,
    required this.onRetryLoadFile,
    required this.onRemoveSelectedFile,
  });

  final TextEditingController pathController;
  final TextEditingController filterController;
  final TextEditingController contentController;
  final List<String> activePaths;
  final String? selectedPath;
  final int? selectedFileBytes;
  final bool selectedIsDirty;
  final bool readOnly;
  final bool saving;
  final bool fileLoading;
  final String? fileError;
  final VoidCallback onAddFile;
  final VoidCallback onFilterChanged;
  final ValueChanged<String?> onSelectFile;
  final ValueChanged<String> onContentChanged;
  final VoidCallback onRetryLoadFile;
  final VoidCallback onRemoveSelectedFile;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final filter = filterController.text.trim().toLowerCase();
    final visible = activePaths
        .where((path) => path.toLowerCase().contains(filter))
        .toList();
    final selectedVisible =
        selectedPath != null && visible.contains(selectedPath);

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      mainAxisSize: MainAxisSize.min,
      children: <Widget>[
        if (!readOnly)
          Row(
            children: <Widget>[
              Expanded(
                child: TextField(
                  controller: pathController,
                  enabled: !saving,
                  decoration: const InputDecoration(
                    labelText: '文件路径',
                    hintText: 'references/guide.md',
                  ),
                  onSubmitted: (_) => onAddFile(),
                ),
              ),
              const SizedBox(width: 8),
              ShadButton.outline(
                size: ShadButtonSize.sm,
                onPressed: saving ? null : onAddFile,
                child: const Text('添加文件'),
              ),
            ],
          ),
        if (activePaths.isEmpty)
          const KbEmptyState(icon: LucideIcons.fileCode, title: '暂无附带文件')
        else ...<Widget>[
          const SizedBox(height: 10),
          if (activePaths.length > 1) ...<Widget>[
            TextField(
              controller: filterController,
              onChanged: (_) => onFilterChanged(),
              decoration: const InputDecoration(labelText: '筛选附带文件'),
            ),
            const SizedBox(height: 10),
          ],
          if (visible.isEmpty)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 8),
              child: Text(
                '没有匹配的附带文件',
                style: kb.uiTextStyle(fontSize: 12.5, color: kb.fgMuted),
              ),
            )
          else ...<Widget>[
            KbSelect<String>(
              key: ValueKey((selectedPath, filter)),
              label: '附带文件',
              value: selectedVisible ? selectedPath : null,
              enabled: !saving,
              options: <KbSelectOption<String>>[
                for (final path in visible)
                  KbSelectOption<String>(value: path, label: path),
              ],
              onChanged: saving ? null : onSelectFile,
            ),
            if (selectedPath != null) ...<Widget>[
              const SizedBox(height: 10),
              _fileMetadataRow(context),
              const SizedBox(height: 8),
              _fileBody(context),
            ],
          ],
          if (!readOnly && selectedVisible) ...<Widget>[
            const SizedBox(height: 8),
            Align(
              alignment: Alignment.centerRight,
              child: ShadButton.ghost(
                size: ShadButtonSize.sm,
                onPressed: saving ? null : onRemoveSelectedFile,
                child: const Text('移除附带文件'),
              ),
            ),
          ],
        ],
      ],
    );
  }

  Widget _fileMetadataRow(BuildContext context) {
    final kb = context.kb;
    final bytes = selectedFileBytes;
    final overLimit = bytes != null && bytes > maxSkillFileBytes;
    return Row(
      children: <Widget>[
        if (selectedIsDirty)
          const Padding(
            padding: EdgeInsets.only(right: 8),
            child: ShadBadge.secondary(child: Text('已修改')),
          ),
        const Spacer(),
        if (bytes != null)
          Text(
            '${formatSkillBytes(bytes)} / ${formatSkillBytes(maxSkillFileBytes)}',
            style: kb.uiTextStyle(
              fontSize: 12,
              color: overLimit ? kb.danger : kb.fgMuted,
            ),
          ),
      ],
    );
  }

  Widget _fileBody(BuildContext context) {
    final kb = context.kb;
    if (fileLoading) {
      return const Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          KbLoadingStatus('正在读取附带文件…'),
          SizedBox(height: 6),
          AgentLoadingPlaceholder(lines: 3),
        ],
      );
    }
    if (fileError case final error?) {
      return Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          KbBanner(
            message: error,
            tone: KbStatusTone.danger,
            rounded: true,
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
          ),
          const SizedBox(height: 8),
          Align(
            alignment: Alignment.centerLeft,
            child: ShadButton.outline(
              size: ShadButtonSize.sm,
              onPressed: saving ? null : onRetryLoadFile,
              child: const Text('重试读取'),
            ),
          ),
        ],
      );
    }
    final outline = OutlineInputBorder(
      borderRadius: kb.borderRadiusTile,
      borderSide: BorderSide(color: kb.hairline, width: 0.5),
    );
    final focusedOutline = OutlineInputBorder(
      borderRadius: kb.borderRadiusTile,
      borderSide: BorderSide(color: kb.amber, width: 1.2),
    );
    return TextField(
      controller: contentController,
      readOnly: readOnly || saving,
      minLines: 6,
      maxLines: null,
      style: kb.monoTextStyle(fontSize: 12.5, height: 1.55, color: kb.fg),
      onChanged: onContentChanged,
      decoration: InputDecoration(
        labelText: '文件内容',
        border: outline,
        enabledBorder: outline,
        focusedBorder: focusedOutline,
      ),
    );
  }
}
