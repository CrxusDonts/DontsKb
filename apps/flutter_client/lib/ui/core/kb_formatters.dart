import 'dart:convert';

import 'package:flutter/widgets.dart';

const JsonEncoder _kbPrettyJsonEncoder = JsonEncoder.withIndent('  ');

/// Pads a two-digit calendar or clock integer with a leading zero.
String kbPad2(int value) => value.toString().padLeft(2, '0');

/// Returns the trimmed string when [raw] is a non-blank [String], else `null`.
String? kbNonEmptyString(Object? raw) {
  if (raw is! String) return null;
  final trimmed = raw.trim();
  return trimmed.isEmpty ? null : trimmed;
}

/// Formats an ISO-8601 timestamp into a local Chinese datetime string
/// (`2026年11月24日 14:30`). Returns `''` when blank and falls back to the raw
/// trimmed string if unparseable.
String kbFormatChineseDateTime(Object? raw) {
  if (raw == null) return '';
  final text = raw.toString().trim();
  if (text.isEmpty) return '';
  final parsed = DateTime.tryParse(text);
  if (parsed == null) return text;
  final local = parsed.toLocal();
  return '${local.year}年${local.month}月${local.day}日 '
      '${kbPad2(local.hour)}:${kbPad2(local.minute)}';
}

/// Nullable variant of [kbFormatChineseDateTime] returning `null` for blank input.
String? kbFormatChineseDateTimeOrNull(Object? raw) {
  final formatted = kbFormatChineseDateTime(raw);
  return formatted.isEmpty ? null : formatted;
}

/// Formats a [DateTime] as `YYYY-MM-DD`.
String kbFormatIsoDate(DateTime date) =>
    '${date.year}-${kbPad2(date.month)}-${kbPad2(date.day)}';

/// Formats a [DateTime] clock portion as `HH:mm`.
String kbFormatTimeHm(DateTime date) =>
    '${kbPad2(date.hour)}:${kbPad2(date.minute)}';

/// Parses an ISO-8601 timestamp string into epoch milliseconds.
int? kbParseEpochMs(Object? raw) {
  if (raw is! String || raw.isEmpty) return null;
  return DateTime.tryParse(raw)?.millisecondsSinceEpoch;
}

/// Truncates [raw] to at most [limit] grapheme clusters, appending `…` when cut.
String kbTruncateChars(
  String raw,
  int limit, {
  bool collapseWhitespace = false,
}) {
  final normalized = collapseWhitespace
      ? raw.trim().replaceAll(RegExp(r'\s+'), ' ')
      : raw.trim();
  final chars = Characters(normalized);
  if (chars.length <= limit) return normalized;
  return '${chars.take(limit)}…';
}

/// Pretty-prints a raw JSON string with 2-space indentation, falling back to
/// [raw] when parsing fails.
String kbFormatRawJson(String raw) {
  try {
    return _kbPrettyJsonEncoder.convert(jsonDecode(raw));
  } catch (_) {
    return raw;
  }
}

/// Pretty-prints an arbitrary JSON-encodable object with 2-space indentation.
String kbFormatPrettyJson(Object? value) => _kbPrettyJsonEncoder.convert(value);

String _trimSingleDecimalZero(double value) {
  final fixed = value.toStringAsFixed(1);
  return fixed.endsWith('.0') ? fixed.substring(0, fixed.length - 2) : fixed;
}

/// Formats a token count cleanly for compact UI badges (`420`, `12k`, `12.4k`, `1M`).
String kbFormatCompactTokens(int tokens) {
  if (tokens <= 0) return '0';
  if (tokens < 1000) return '$tokens';
  if (tokens < 1000000) {
    final k = tokens / 1000;
    if (tokens >= 100000) return '${k.round()}k';
    return '${_trimSingleDecimalZero(k)}k';
  }
  return '${_trimSingleDecimalZero(tokens / 1000000)}M';
}

/// Formats an exact context-window capacity (`128k`, `1M`, `8192`).
String kbFormatContextWindowTokens(int tokens) {
  if (tokens >= 1000000 && tokens % 1000000 == 0) {
    return '${tokens ~/ 1000000}M';
  }
  if (tokens >= 1000 && tokens % 1000 == 0) return '${tokens ~/ 1000}k';
  return '$tokens';
}

/// Formats active execution duration compactly (`420ms`, `42.3s`, `10m 5s`).
String kbFormatCompactDuration(int millis) {
  if (millis <= 0) return '';
  if (millis < 1000) return '${millis}ms';
  final seconds = millis / 1000.0;
  if (seconds < 600) return '${seconds.toStringAsFixed(1)}s';
  final totalSeconds = seconds.round();
  final minutes = totalSeconds ~/ 60;
  final rem = totalSeconds % 60;
  return rem == 0 ? '${minutes}m' : '${minutes}m ${rem}s';
}

/// Formats cumulative active execution time in Chinese (`0 秒`, `120ms`, `2 分 5 秒`).
String kbFormatChineseDuration(int millis) {
  if (millis <= 0) return '0 秒';
  if (millis < 1000) return '${millis}ms';
  final seconds = millis ~/ 1000;
  if (seconds < 60) return '$seconds 秒';
  final minutes = seconds ~/ 60;
  final rem = seconds % 60;
  return rem == 0 ? '$minutes 分' : '$minutes 分 $rem 秒';
}

/// Formats a single step duration (`45ms`, `1.3s`).
String kbFormatStepDuration(int millis) =>
    millis < 100 ? '${millis}ms' : '${(millis / 1000).toStringAsFixed(1)}s';

/// Formats a byte count using binary units (`B`, `KiB`, `MiB`).
String kbFormatBinaryBytes(int bytes) {
  final safe = bytes < 0 ? 0 : bytes;
  if (safe < 1024) return '$safe B';
  if (safe < 1024 * 1024) {
    final kib = safe / 1024;
    final formatted = kib >= 100
        ? '${kib.round()}'
        : _trimSingleDecimalZero(kib);
    return '$formatted KiB';
  }
  final mib = safe / (1024 * 1024);
  final formatted = mib >= 100 ? '${mib.round()}' : _trimSingleDecimalZero(mib);
  return '$formatted MiB';
}

/// Encodes raw bytes into lowercase hexadecimal.
String kbBytesToHex(List<int> bytes) =>
    bytes.map((b) => b.toRadixString(16).padLeft(2, '0')).join();
