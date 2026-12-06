import 'dart:convert';

import '../../ui/core/kb_formatters.dart';

const agentSkillsPath = '/api/v1/agent/skills';
const maxSkillFileBytes = 512 * 1024;
const maxSkillZipBytes = 6 * 1024 * 1024;
const maxSkillTotalBytes = 10 * 1024 * 1024;
const maxSkillFiles = 500;

String agentSkillPath(String id) =>
    '$agentSkillsPath/${Uri.encodeComponent(id)}';

String agentSkillFilesPath(String id) => '${agentSkillPath(id)}/files';

int skillUtf8ByteLength(String text) => utf8.encode(text).length;

String formatSkillBytes(int bytes) => kbFormatBinaryBytes(bytes);

typedef SkillFields = ({
  String name,
  String description,
  String body,
  String extra,
});

const skillTemplateBody = '# 使用说明\n\n描述执行步骤、注意事项与期望输出格式。\n';
final _frontmatter = RegExp(r'^---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n|$)');
final _field = RegExp(r'^(name|description)[ \t]*:[ \t]*(.*)$');
final _blockScalar = RegExp(r'^[|>][-+]?$');

String _normalizeLines(String text) => text.replaceAll(RegExp(r'\r\n?'), '\n');

String? _unquote(String value) {
  if (value.startsWith('"')) {
    final match = RegExp(r'^("(?:[^"\\]|\\.)*")(?:[ \t]+#.*)?$')
        .firstMatch(value);
    if (match == null) return null;
    try {
      final decoded = jsonDecode(match[1]!);
      return decoded is String ? decoded : null;
    } on FormatException {
      return null;
    }
  }
  if (value.startsWith("'")) {
    final match = RegExp(r"^('(?:[^']|'')*')(?:[ \t]+#.*)?$").firstMatch(value);
    final scalar = match?[1];
    return scalar?.substring(1, scalar.length - 1).replaceAll("''", "'");
  }
  // Values that need full YAML parsing remain editable as source.
  if (value.isEmpty || RegExp(r'^[&*!{\[|>]').hasMatch(value)) return null;
  return value.replaceFirst(RegExp(r'\s+#.*$'), '').trim();
}

SkillFields? parseSkillFields(String raw) {
  final text = _normalizeLines(raw);
  final frontmatter = _frontmatter.firstMatch(text);
  if (frontmatter == null) return null;
  final lines = frontmatter[1]!.split('\n');
  final extra = <String>[];
  final fields = <String, String>{};
  for (var index = 0; index < lines.length; index++) {
    final match = _field.firstMatch(lines[index]);
    if (match == null) {
      extra.add(lines[index]);
      continue;
    }
    final key = match[1]!;
    if (fields.containsKey(key)) return null;
    final value = match[2]!.trim();
    final blockStyle = value.replaceFirst(RegExp(r'[ \t]+#.*$'), '').trim();
    if (!_blockScalar.hasMatch(blockStyle)) {
      final scalar = _unquote(value);
      if (scalar == null) return null;
      fields[key] = scalar;
      continue;
    }
    final block = <String>[];
    int? indent;
    while (index + 1 < lines.length) {
      final next = lines[index + 1];
      if (next.trim().isEmpty) {
        block.add('');
        index++;
        continue;
      }
      final spaces = next.length - next.trimLeft().length;
      if (spaces == 0 || (indent != null && spaces < indent)) break;
      indent ??= spaces;
      block.add(next.substring(indent));
      index++;
    }
    fields[key] = blockStyle.startsWith('>')
        ? block.join(' ').replaceAll(RegExp(r'\s+'), ' ').trim()
        : block.join('\n').trim();
  }
  if (!fields.containsKey('name') || !fields.containsKey('description')) {
    return null;
  }
  return (
    name: fields['name']!,
    description: fields['description']!,
    body: text.substring(frontmatter.end).replaceFirst(RegExp(r'^\n+'), ''),
    extra: extra.join('\n').trimRight(),
  );
}

String composeSkillMd(SkillFields fields) => [
  '---',
  'name: ${jsonEncode(fields.name.trim())}',
  'description: ${jsonEncode(fields.description.trim())}',
  if (fields.extra.isNotEmpty) fields.extra,
  '---',
  '',
  _normalizeLines(fields.body),
].join('\n');

String? skillFieldError(SkillFields fields) {
  if (!RegExp(r'^[a-z0-9][a-z0-9_-]{0,63}$').hasMatch(fields.name.trim())) {
    return '技能名称须以小写字母或数字开头，最多 64 个字符，可包含连字符和下划线。';
  }
  final description = fields.description.trim();
  if (description.isEmpty || description.length > 2048) {
    return '请输入技能简介，最多 2048 个字符。';
  }
  return null;
}

const _textExtensions = {
  'md',
  'markdown',
  'txt',
  'py',
  'sh',
  'bash',
  'zsh',
  'js',
  'mjs',
  'cjs',
  'jsx',
  'ts',
  'tsx',
  'json',
  'jsonc',
  'yaml',
  'yml',
  'toml',
  'csv',
  'tsv',
  'sql',
  'css',
  'scss',
  'html',
  'htm',
  'svg',
  'xml',
  'cfg',
  'ini',
  'rb',
  'go',
  'rs',
  'java',
  'kt',
  'jinja',
  'j2',
  'hbs',
  'tmpl',
  'mmd',
  'mermaid',
  'puml',
  'drawio',
};

String? skillFilePathError(String path, Iterable<String> existing) {
  final segments = path.split('/');
  if (path.isEmpty ||
      path.length > 200 ||
      path.contains(r'\') ||
      RegExp(r'[\x00-\x1f\x7f]').hasMatch(path) ||
      segments.length > 7 ||
      segments.any((segment) => segment.isEmpty || segment.startsWith('.'))) {
    return '请输入相对文件路径，如 references/guide.md，最多六层目录。';
  }
  final lower = path.toLowerCase();
  if (lower == 'skill.md' ||
      existing.any((name) => name.toLowerCase() == lower)) {
    return '已存在同名文件。';
  }
  final filename = segments.last;
  final dot = filename.lastIndexOf('.');
  if (dot < 1 ||
      !_textExtensions.contains(filename.substring(dot + 1).toLowerCase())) {
    return '附带文件须为受支持的文本或脚本格式。';
  }
  return null;
}
