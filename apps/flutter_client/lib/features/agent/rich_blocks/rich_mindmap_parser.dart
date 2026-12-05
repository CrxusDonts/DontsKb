import 'dart:convert';

import 'rich_block_models.dart';

class _RawMindMapNode {
  _RawMindMapNode(this.text, {this.headingLevel});

  final String text;
  final int? headingLevel;
  final List<String> noteLines = <String>[];
  final List<_RawMindMapNode> children = <_RawMindMapNode>[];
}

final RegExp _mmCommentPattern = RegExp(r'^<!--[\s\S]*-->$');
final RegExp _mmHeadingPattern = RegExp(r'^(#{1,6})[ \t]+(.+)$');
final RegExp _mmListPattern = RegExp(r'^([ \t]*)(?:[-*+]|\d+\.)[ \t]+(.+)$');
final RegExp _mmNotePattern = RegExp(r'^[ \t]*>(?:[ \t]?(.*))?$');
final RegExp _mmIncompleteHeading = RegExp(r'^#{1,6}$');
final RegExp _mmIncompleteList = RegExp(r'^(?:[-*+]|\d+\.?)$');

String _sanitizeMindMapText(String raw) {
  final collapsed = raw.replaceAll(RegExp(r'\s+'), ' ').trim();
  if (collapsed.isEmpty) return '';
  return collapsed.length > mindMapMaxTextLength
      ? collapsed.substring(0, mindMapMaxTextLength)
      : collapsed;
}

String? _sanitizeMindMapNote(List<String> lines) {
  var start = 0;
  var end = lines.length;
  while (start < end && lines[start].trim().isEmpty) {
    start += 1;
  }
  while (end > start && lines[end - 1].trim().isEmpty) {
    end -= 1;
  }
  if (start >= end) return null;
  final joined = lines
      .sublist(start, end)
      .map((line) => line.replaceFirst(RegExp(r'[ \t]+$'), ''))
      .join('\n')
      .trim();
  if (joined.isEmpty) return null;
  return joined.length > mindMapMaxNoteLength
      ? joined.substring(0, mindMapMaxNoteLength)
      : joined;
}

int _measureIndent(String prefix) {
  var width = 0;
  for (var i = 0; i < prefix.length; i += 1) {
    width += prefix.codeUnitAt(i) == 9 ? 2 : 1;
  }
  return width;
}

bool _isIncompleteStreamingTail(String line) {
  final trimmed = line.trim();
  if (trimmed.isEmpty) return true;
  if (_mmIncompleteHeading.hasMatch(trimmed)) return true;
  if (_mmIncompleteList.hasMatch(trimmed)) return true;
  if (trimmed == '>') return true;
  return false;
}

ParsedRichBlock parseRichMindMapBlock(String source, {bool streaming = false}) {
  const language = 'dontskb-mindmap';
  if (utf8.encode(source).length > mindMapMaxBytes) {
    return const RichBlockParseFailure(language, '思维导图源码超过 64 KiB 上限，请精简内容');
  }

  final normalized = source.replaceAll('\r\n', '\n').replaceAll('\r', '\n');
  if (normalized.trim().isEmpty) {
    return RichBlockParseFailure(
      language,
      streaming ? '正在生成思维导图…' : '内容为空，请输入 Markdown 大纲',
      pending: streaming,
    );
  }

  final lines = normalized.split('\n');
  var startIndex = 0;
  var layout = RichMindMapLayout.right;

  if (lines.isNotEmpty && lines[0].trim() == '---') {
    var closeIndex = -1;
    for (var i = 1; i < lines.length; i += 1) {
      if (lines[i].trim() == '---') {
        closeIndex = i;
        break;
      }
    }
    if (closeIndex == -1) {
      if (streaming) {
        return const RichBlockParseFailure(
          language,
          '正在生成思维导图…',
          pending: true,
        );
      }
      return const RichBlockParseFailure(language, '头部配置缺少结束分隔线 ---');
    }
    for (var i = 1; i < closeIndex; i += 1) {
      final entry = lines[i].trim();
      if (entry.isEmpty || entry.startsWith('#')) continue;
      final colon = entry.indexOf(':');
      if (colon == -1) {
        return RichBlockParseFailure(
          language,
          '第 ${i + 1} 行头部配置无效，应为 key: value 格式',
        );
      }
      final key = entry.substring(0, colon).trim().toLowerCase();
      final value = entry.substring(colon + 1).trim().toLowerCase();
      if (key == 'layout') {
        layout =
            switch (value) {
              'right' => RichMindMapLayout.right,
              'left' => RichMindMapLayout.left,
              'both' => RichMindMapLayout.both,
              _ => null,
            } ??
            (throw FormatException(
              '第 ${i + 1} 行头部配置 layout 仅支持 right、left 或 both',
            ));
      }
    }
    startIndex = closeIndex + 1;
  }

  final virtualRoot = _RawMindMapNode('思维导图');
  final headingStack = <({int level, _RawMindMapNode node})>[];
  final listStack = <({int indent, _RawMindMapNode node})>[];
  _RawMindMapNode? lastNode;
  var noteBroken = true;

  for (var i = startIndex; i < lines.length; i += 1) {
    final rawLine = lines[i];
    final trimmed = rawLine.trim();
    final isLastLine = i == lines.length - 1;

    if (trimmed.isEmpty || _mmCommentPattern.hasMatch(trimmed)) {
      noteBroken = true;
      continue;
    }

    if (streaming && isLastLine && _isIncompleteStreamingTail(rawLine)) {
      continue;
    }

    final headingMatch = _mmHeadingPattern.firstMatch(rawLine);
    if (headingMatch != null) {
      final level = headingMatch.group(1)!.length;
      final text = _sanitizeMindMapText(headingMatch.group(2)!);
      if (text.isEmpty) {
        if (streaming && isLastLine) continue;
        return RichBlockParseFailure(language, '第 ${i + 1} 行标题内容为空');
      }
      listStack.clear();
      while (headingStack.isNotEmpty && headingStack.last.level >= level) {
        headingStack.removeLast();
      }
      final node = _RawMindMapNode(text, headingLevel: level);
      if (headingStack.isNotEmpty) {
        headingStack.last.node.children.add(node);
      } else if (level == 1 &&
          virtualRoot.children.length == 1 &&
          virtualRoot.children.first.headingLevel == 1) {
        virtualRoot.children.first.children.add(node);
      } else {
        virtualRoot.children.add(node);
      }
      headingStack.add((level: level, node: node));
      lastNode = node;
      noteBroken = false;
      continue;
    }

    final listMatch = _mmListPattern.firstMatch(rawLine);
    if (listMatch != null) {
      final indent = _measureIndent(listMatch.group(1)!);
      final text = _sanitizeMindMapText(listMatch.group(2)!);
      if (text.isEmpty) {
        if (streaming && isLastLine) continue;
        return RichBlockParseFailure(language, '第 ${i + 1} 行列表节点内容为空');
      }
      while (listStack.isNotEmpty && listStack.last.indent >= indent) {
        listStack.removeLast();
      }
      final parent = listStack.isNotEmpty
          ? listStack.last.node
          : headingStack.isNotEmpty
          ? headingStack.last.node
          : virtualRoot;
      final node = _RawMindMapNode(text);
      parent.children.add(node);
      listStack.add((indent: indent, node: node));
      lastNode = node;
      noteBroken = false;
      continue;
    }

    final noteMatch = _mmNotePattern.firstMatch(rawLine);
    if (noteMatch != null) {
      if (lastNode != null && !noteBroken) {
        lastNode.noteLines.add(noteMatch.group(1) ?? '');
      }
      continue;
    }

    if (streaming && isLastLine) {
      continue;
    }
    return RichBlockParseFailure(
      language,
      '第 ${i + 1} 行无法识别为节点或备注，请以 #、- 或 > 开头',
    );
  }

  if (virtualRoot.children.isEmpty) {
    return RichBlockParseFailure(
      language,
      streaming ? '正在生成思维导图…' : '未解析出有效节点，请至少包含一个 # 标题或 - 列表项',
      pending: streaming,
    );
  }

  final chosenRoot = virtualRoot.children.length == 1
      ? virtualRoot.children.first
      : virtualRoot;
  var nodeCount = 0;
  var maxDepth = 0;

  RichMindMapNode finalize(_RawMindMapNode raw, String id, int depth) {
    nodeCount += 1;
    if (depth > maxDepth) maxDepth = depth;
    final note = _sanitizeMindMapNote(raw.noteLines);
    final children = <RichMindMapNode>[];
    for (var idx = 0; idx < raw.children.length; idx += 1) {
      final childId = id == 'root' ? '$idx' : '$id-$idx';
      children.add(finalize(raw.children[idx], childId, depth + 1));
    }
    return RichMindMapNode(
      id: id,
      text: raw.text,
      note: note,
      children: children,
    );
  }

  final root = finalize(chosenRoot, 'root', 1);
  if (nodeCount > mindMapMaxNodes) {
    return const RichBlockParseFailure(
      language,
      '思维导图节点数超过上限（最多 $mindMapMaxNodes 个），请拆分导图',
    );
  }
  if (maxDepth > mindMapMaxDepth) {
    return const RichBlockParseFailure(
      language,
      '思维导图层级超过上限（最多 $mindMapMaxDepth 层），请精简层级',
    );
  }

  return RichBlockParsedMindMap(
    RichMindMapData(layout: layout, root: root, nodeCount: nodeCount),
  );
}
