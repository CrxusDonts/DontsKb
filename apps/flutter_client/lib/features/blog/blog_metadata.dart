import 'dart:convert';
import 'dart:math' show min;

import 'package:unorm_dart/unorm_dart.dart' show nfkc, nfkd;
import 'package:uuid/uuid.dart';

const blogMetadataTextLimit = 16000;

String _sliceText(String text, int start, int end) {
  end = min(end, text.length);
  if (start > 0 &&
      start < text.length &&
      _isLowSurrogate(text.codeUnitAt(start))) {
    start++;
  }
  if (end < text.length && end > 0 && _isLowSurrogate(text.codeUnitAt(end))) {
    end--;
  }
  return text.substring(start, end);
}

bool _isLowSurrogate(int unit) => unit >= 0xdc00 && unit <= 0xdfff;

String blogTitle(String value) => _sliceText(value.trim(), 0, 200);

String blogSummary(String text) =>
    _sliceText(text.replaceAll(RegExp(r'\s+'), ' ').trim(), 0, 180);

String blogModelText(String text) {
  if (text.length <= blogMetadataTextLimit) return text;
  const section = 5000;
  final middle = (text.length - section) ~/ 2;
  return [
    _sliceText(text, 0, section),
    _sliceText(text, middle, middle + section),
    _sliceText(text, text.length - section, text.length),
  ].join('\n[…]\n');
}

String blogDocumentText(Object? node) {
  if (node is! Map) return '';
  final attrs = node['attrs'] is Map ? node['attrs'] as Map : const {};
  switch (node['type']) {
    case 'text':
      return node['text'] as String? ?? '';
    case 'hardBreak':
      return '\n';
    case 'internalLink':
      return attrs['label'] as String? ?? '';
    case 'assetImage':
      return (attrs['alt'] ?? attrs['filename']) as String? ?? '';
    case 'attachment':
      return attrs['filename'] as String? ?? '';
    case 'diagram':
      return attrs['title'] as String? ?? '';
    case 'htmlEmbed':
      return [
        attrs['title'],
        attrs['caption'],
        attrs['filename'],
      ].whereType<String>().where((text) => text.isNotEmpty).join('\n');
  }
  final children = node['content'];
  if (children is! List) return '';
  final separator = switch (node['type']) {
    'paragraph' || 'heading' || 'codeBlock' || 'detailsSummary' => '',
    'tableRow' => '\t',
    _ => '\n',
  };
  return children.map(blogDocumentText).join(separator);
}

String _slugWords(String name) =>
    nfkd(name)
        .toLowerCase()
        .replaceAll(RegExp(r'\p{M}', unicode: true), '')
        .replaceAll(RegExp('[^a-z0-9]+'), '-')
        .replaceAll(RegExp(r'^-+|-+$'), '');

String automaticBlogSlug(String title, [String? previous]) {
  final words = _sliceText(
    _slugWords(title),
    0,
    60,
  ).replaceFirst(RegExp(r'-$'), '');
  final suffix =
      RegExp(r'-([0-9a-f]{32})$').firstMatch(previous ?? '')?.group(1) ??
      const Uuid().v4().replaceAll('-', '');
  return '${words.isEmpty ? 'article' : words}-$suffix';
}

String _tagSlug(String name) {
  final words = _slugWords(name);
  final decomposed = nfkd(name).replaceAll(RegExp(r'\p{M}', unicode: true), '');
  if (words.isNotEmpty &&
      !RegExp(r'[^a-z0-9\s-]', caseSensitive: false).hasMatch(decomposed)) {
    return _sliceText(words, 0, 100).replaceFirst(RegExp(r'-$'), '');
  }
  // Match the Web client's stable public tag addresses for non-Latin names.
  var hash = 2166136261;
  for (final code in nfkc(name).toLowerCase().runes) {
    hash = ((hash ^ code) * 16777619) & 0xffffffff;
  }
  final prefix = _sliceText(words, 0, 90).replaceFirst(RegExp(r'-$'), '');
  return '${prefix.isEmpty ? 'tag' : prefix}-${hash.toRadixString(16)}';
}

typedef BlogMetadataFields = ({
  String title,
  String slug,
  String summary,
  List<Map<String, dynamic>> tags,
});

final _invalidSuggestionCharacters = RegExp(r'[\x00\p{Cs}]', unicode: true);

bool _validSuggestionText(String value, int maxLength) =>
    value.trim().isNotEmpty &&
    value.length <= maxLength &&
    !_invalidSuggestionCharacters.hasMatch(value);

class BlogMetadataSuggestion {
  const BlogMetadataSuggestion(this.title, this.summary, this.slug, this.tags);
  final String title, summary, slug;
  final List<String> tags;

  factory BlogMetadataSuggestion.fromJson(Object? json) {
    if (json
        case {
          'title': final String title,
          'summary': final String summary,
          'slug': final String slug,
          'tags': final List tags,
        }
        when json.length == 4 &&
            _validSuggestionText(title, 200) &&
            _validSuggestionText(summary, 1000) &&
            validBlogSlug(slug) &&
            tags.length <= 5 &&
            tags.every((t) => t is String && _validSuggestionText(t, 50))) {
      final names = tags.cast<String>().map((tag) => tag.trim()).toList();
      if (names.toSet().length == names.length) {
        return BlogMetadataSuggestion(
          title.trim(),
          summary.trim(),
          slug,
          names,
        );
      }
    }
    throw const FormatException('AI 返回的发布信息不完整，可重新整理或手动填写。');
  }

  List<Map<String, dynamic>> resolveTags(Iterable<Map> knownTags) {
    final byName = <String, Map<String, String>>{};
    final bySlug = <String, Map<String, String>>{};
    String normalize(String value) => nfkc(value.trim()).toLowerCase();
    for (final item in knownTags) {
      if (item case {'name': final String name, 'slug': final String slug}
          when validBlogSlug(slug)) {
        final tag = {'name': name, 'slug': slug};
        bySlug.putIfAbsent(slug, () => tag);
        byName.putIfAbsent(normalize(name), () => tag);
        if (item['names'] case final List aliases) {
          for (final alias in aliases.whereType<String>()) {
            byName.putIfAbsent(normalize(alias), () => tag);
          }
        }
      }
    }
    final unique = <String, Map<String, String>>{};
    for (final value in tags) {
      final name = value.trim();
      final slug = _tagSlug(name);
      final tag =
          byName[normalize(name)] ??
          bySlug[slug] ??
          {'name': name, 'slug': slug};
      unique.putIfAbsent(tag['slug']!, () => tag);
    }
    return unique.values.toList();
  }
}

bool validBlogSlug(String value) =>
    value.length <= 100 &&
    RegExp(r'^[a-z0-9]+(?:-[a-z0-9]+)*$').hasMatch(value);

List<Map<String, String>> collectPublishableAttachments(Object? editor) {
  final result = <String, Map<String, String>>{};
  void visit(Object? node) {
    if (node is! Map) return;
    final attrs = node['attrs'];
    if (node['type'] == 'attachment' &&
        attrs is Map &&
        attrs['assetId'] is String &&
        attrs['filename'] is String) {
      final id = attrs['assetId'] as String;
      result.putIfAbsent(
        id,
        () => {'id': id, 'filename': attrs['filename'] as String},
      );
    }
    final children = node['content'];
    if (children is List) {
      for (final child in children) {
        visit(child);
      }
    }
  }

  visit(editor);
  return result.values.toList();
}

Object? _canonical(Object? value) {
  if (value is Map) {
    final keys = value.keys.whereType<String>().toList()..sort();
    return {for (final key in keys) key: _canonical(value[key])};
  }
  if (value is List) return value.map(_canonical).toList();
  return value;
}

bool blogValuesEqual(Object? a, Object? b) =>
    jsonEncode(_canonical(a)) == jsonEncode(_canonical(b));

enum DraftReconciliation { confirmed, retry, conflict }

DraftReconciliation reconcileBlogDraft({
  required int baseRevision,
  required int remoteRevision,
  required Object? submitted,
  required Object? remoteValue,
}) {
  if (remoteRevision == baseRevision + 1 &&
      blogValuesEqual(submitted, remoteValue)) {
    return DraftReconciliation.confirmed;
  }
  if (remoteRevision == baseRevision) return DraftReconciliation.retry;
  return DraftReconciliation.conflict;
}
