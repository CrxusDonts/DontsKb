// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import 'package:dontskb_client/ui/core/ui_core.dart';

import 'capture_detail_chrome.dart';
import 'capture_models.dart';
import 'capture_repository.dart';
import 'capture_widgets.dart';

/// Assigned tags, tag input, and focused workspace tag suggestions for a capture card.
class CaptureDetailTagsSection extends StatelessWidget {
  const CaptureDetailTagsSection({
    super.key,
    required this.card,
    required this.trashed,
    required this.busy,
    required this.tagController,
    required this.tagFocus,
    required this.tagSuggestions,
    required this.onAddTag,
    required this.onRemoveTag,
  });

  final Map<String, dynamic> card;
  final bool trashed;
  final bool busy;
  final TextEditingController tagController;
  final FocusNode tagFocus;
  final List<CaptureTagSummary> tagSuggestions;
  final ValueChanged<String> onAddTag;
  final ValueChanged<String> onRemoveTag;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final tags = (card['tags'] as List? ?? []).whereType<Map>().toList();
    final assignedLower = {
      for (final item in tags) (item['name'] as String).toLowerCase(),
    };

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        const CaptureDetailSectionHeader(title: '标签', icon: LucideIcons.hash),
        const SizedBox(height: 8),
        if (tags.isNotEmpty) ...[
          Wrap(
            spacing: 6,
            runSpacing: 6,
            children: [
              for (final t in tags)
                CaptureTagChip(
                  label: '${t['name']}',
                  prefix: '',
                  active: true,
                  suggested: t['origin'] == 'ai',
                  deleteTooltip: '移除标签 ${t['name']}',
                  onDelete: trashed || busy
                      ? null
                      : () => onRemoveTag(t['name'] as String),
                ),
            ],
          ),
          const SizedBox(height: 10),
        ],
        if (!trashed) ...[
          Row(
            children: [
              Expanded(
                child: TextField(
                  controller: tagController,
                  focusNode: tagFocus,
                  readOnly: busy,
                  style: kb.uiTextStyle(fontSize: 13),
                  decoration: InputDecoration(
                    labelText: '添加标签',
                    isDense: true,
                    filled: true,
                    fillColor: kb.well,
                  ),
                  onEditingComplete: () => onAddTag(tagController.text),
                ),
              ),
              const SizedBox(width: 6),
              IconButton(
                onPressed: busy ? null : () => onAddTag(tagController.text),
                icon: Icon(LucideIcons.plus, size: 16, color: kb.fgMuted),
                tooltip: '添加标签',
                visualDensity: VisualDensity.compact,
              ),
            ],
          ),
          ListenableBuilder(
            listenable: Listenable.merge([tagFocus, tagController]),
            builder: (context, _) {
              if (!tagFocus.hasFocus ||
                  busy ||
                  captureIsComposing(tagController)) {
                return const SizedBox.shrink();
              }
              final query = tagController.text
                  .trim()
                  .replaceFirst(RegExp(r'^#+'), '')
                  .toLowerCase();
              final matches = tagSuggestions
                  .map((item) => item.name)
                  .where((name) {
                    final key = name.toLowerCase();
                    return !assignedLower.contains(key) && key.contains(query);
                  })
                  .take(8)
                  .toList();
              if (matches.isEmpty) return const SizedBox.shrink();
              return Padding(
                padding: const EdgeInsets.only(top: 14),
                child: TextFieldTapRegion(
                  child: Wrap(
                    spacing: 6,
                    runSpacing: 6,
                    children: [
                      for (final name in matches)
                        CaptureTagChip(
                          key: ValueKey('capture-tag-suggestion-$name'),
                          label: name,
                          onTap: () => onAddTag(name),
                        ),
                    ],
                  ),
                ),
              );
            },
          ),
        ],
      ],
    );
  }
}

/// Timeline-style follow-up entries and Enter-to-send entry composer.
class CaptureDetailEntriesSection extends StatelessWidget {
  const CaptureDetailEntriesSection({
    super.key,
    required this.entries,
    required this.trashed,
    required this.busy,
    required this.entrySaving,
    required this.entryController,
    required this.onAddEntry,
    required this.onEditEntry,
    required this.onDeleteEntry,
  });

  final List<Map> entries;
  final bool trashed;
  final bool busy;
  final bool entrySaving;
  final TextEditingController entryController;
  final VoidCallback onAddEntry;
  final ValueChanged<Map> onEditEntry;
  final ValueChanged<String> onDeleteEntry;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        CaptureDetailSectionHeader(
          title: '追记',
          icon: LucideIcons.messageSquareText,
          trailing: entries.isNotEmpty ? '${entries.length}' : null,
        ),
        const SizedBox(height: 10),
        if (entries.isNotEmpty) ...[
          for (final (index, entry) in entries.indexed)
            _CaptureTimelineEntry(
              entry: entry,
              isLast: index == entries.length - 1,
              trashed: trashed,
              busy: busy,
              onEditEntry: onEditEntry,
              onDeleteEntry: onDeleteEntry,
            ),
          const SizedBox(height: 10),
        ],
        if (!trashed)
          Container(
            padding: const EdgeInsets.fromLTRB(14, 8, 8, 8),
            decoration: BoxDecoration(
              color: kb.well.withValues(alpha: 0.5),
              borderRadius: kb.borderRadiusTile,
              border: Border.all(color: kb.hairline, width: 0.5),
            ),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.end,
              children: [
                Expanded(
                  child: Focus(
                    onKeyEvent: (_, event) {
                      if (event is! KeyDownEvent ||
                          event.logicalKey != LogicalKeyboardKey.enter ||
                          HardwareKeyboard.instance.isShiftPressed) {
                        return KeyEventResult.ignored;
                      }
                      if (busy || captureIsComposing(entryController)) {
                        return KeyEventResult.ignored;
                      }
                      onAddEntry();
                      return KeyEventResult.handled;
                    },
                    child: TextField(
                      controller: entryController,
                      maxLines: null,
                      readOnly: busy || entrySaving,
                      style: kb.uiTextStyle(
                        fontSize: 13.5,
                        height: 1.55,
                        color: kb.ink,
                      ),
                      decoration: InputDecoration(
                        labelText: '添加追记',
                        floatingLabelBehavior: FloatingLabelBehavior.never,
                        isDense: true,
                        filled: false,
                        border: InputBorder.none,
                        enabledBorder: InputBorder.none,
                        focusedBorder: InputBorder.none,
                        contentPadding: const EdgeInsets.symmetric(vertical: 4),
                      ),
                    ),
                  ),
                ),
                IconButton(
                  onPressed: busy ? null : onAddEntry,
                  icon: Icon(LucideIcons.send, size: 15, color: kb.amber),
                  tooltip: '保存追记',
                  visualDensity: VisualDensity.compact,
                  constraints: const BoxConstraints(
                    minWidth: 30,
                    minHeight: 30,
                  ),
                  padding: EdgeInsets.zero,
                ),
              ],
            ),
          ),
      ],
    );
  }
}

class _CaptureTimelineEntry extends StatelessWidget {
  const _CaptureTimelineEntry({
    required this.entry,
    required this.isLast,
    required this.trashed,
    required this.busy,
    required this.onEditEntry,
    required this.onDeleteEntry,
  });

  final Map entry;
  final bool isLast;
  final bool trashed;
  final bool busy;
  final ValueChanged<Map> onEditEntry;
  final ValueChanged<String> onDeleteEntry;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final timestamp = captureFormatTimestamp(entry['createdAt']);
    return IntrinsicHeight(
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          SizedBox(
            width: 18,
            child: Column(
              children: [
                const SizedBox(height: 6),
                Container(
                  width: 7,
                  height: 7,
                  decoration: BoxDecoration(
                    color: kb.amber,
                    shape: BoxShape.circle,
                  ),
                ),
                if (!isLast)
                  Expanded(
                    child: Container(
                      width: 0.5,
                      margin: const EdgeInsets.symmetric(vertical: 4),
                      color: kb.hairline,
                    ),
                  ),
              ],
            ),
          ),
          const SizedBox(width: 8),
          Expanded(
            child: Padding(
              padding: EdgeInsets.only(bottom: isLast ? 0 : 12),
              child: Container(
                padding: const EdgeInsets.fromLTRB(14, 11, 10, 11),
                decoration: BoxDecoration(
                  color: kb.well.withValues(alpha: 0.45),
                  borderRadius: kb.borderRadiusTile,
                  border: Border.all(color: kb.hairline, width: 0.5),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Expanded(
                          child: SelectableText(
                            '${entry['body'] ?? ''}',
                            style: kb.uiTextStyle(
                              fontSize: 13.5,
                              height: 1.6,
                              color: kb.fg,
                            ),
                          ),
                        ),
                        if (!trashed) ...[
                          IconButton(
                            icon: Icon(
                              LucideIcons.pencil,
                              size: 13,
                              color: kb.fgMuted,
                            ),
                            tooltip: '编辑追记',
                            onPressed: busy ? null : () => onEditEntry(entry),
                            visualDensity: VisualDensity.compact,
                            constraints: const BoxConstraints(
                              minWidth: 26,
                              minHeight: 26,
                            ),
                            padding: EdgeInsets.zero,
                          ),
                          IconButton(
                            icon: Icon(
                              LucideIcons.trash2,
                              size: 13,
                              color: kb.fgMuted,
                            ),
                            tooltip: '删除追记',
                            onPressed: busy
                                ? null
                                : () => onDeleteEntry('${entry['id']}'),
                            visualDensity: VisualDensity.compact,
                            constraints: const BoxConstraints(
                              minWidth: 26,
                              minHeight: 26,
                            ),
                            padding: EdgeInsets.zero,
                          ),
                        ],
                      ],
                    ),
                    if (timestamp != null) ...[
                      const SizedBox(height: 4),
                      Text(
                        timestamp,
                        style: kb.tabularTextStyle(
                          fontSize: 11,
                          color: kb.ink3,
                        ),
                      ),
                    ],
                  ],
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}
