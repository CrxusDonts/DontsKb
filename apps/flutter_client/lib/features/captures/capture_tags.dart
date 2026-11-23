final _trailing = RegExp(
  r'''[.,;:!?，。；：！？()（）\[\]【】"'`~<>《》、]+$''',
  unicode: true,
);
final _inline = RegExp(
  r'''(?:^|[\s、，。；：！？,;!()（）\[\]【】])#([^\s#\\/.,;:!?，。；：！？()（）\[\]【】"'`~<>《》、]{1,64})''',
  unicode: true,
);
final _hex = RegExp(
  r'^(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$',
);
final _digits = RegExp(r'^\d+$');
String? normalizeCaptureTag(String raw) {
  final value = raw
      .trim()
      .replaceFirst(RegExp(r'^#+'), '')
      .replaceFirst(_trailing, '')
      .trim();
  if (value.isEmpty ||
      value.runes.length > 50 ||
      RegExp(r'[\s\x00-\x1f\x7f-\x9f]').hasMatch(value)) {
    return null;
  }
  return value;
}

List<String> extractInlineTags(String rawText) {
  final result = <String, String>{};
  for (final match in _inline.allMatches(rawText)) {
    final value = normalizeCaptureTag(match.group(1)!);
    if (value == null || _hex.hasMatch(value) || _digits.hasMatch(value)) {
      continue;
    }
    result.putIfAbsent(value.toLowerCase(), () => value);
    if (result.length >= 20) break;
  }
  return result.values.toList();
}

List<String> mergeCaptureTags(
  List<String> inline,
  Iterable<String> dismissed,
  Iterable<String> manual,
) {
  final ignored = dismissed.map((value) => value.toLowerCase()).toSet();
  final result = <String, String>{};
  void add(String raw, {required bool fromInline}) {
    final value = normalizeCaptureTag(raw);
    if (value == null || result.length >= 20) return;
    final key = value.toLowerCase();
    if (fromInline && ignored.contains(key)) return;
    result.putIfAbsent(key, () => value);
  }

  for (final value in manual) {
    add(value, fromInline: false);
  }
  for (final value in inline) {
    add(value, fromInline: true);
  }
  return result.values.toList();
}
