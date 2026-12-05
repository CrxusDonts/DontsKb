import 'package:dontskb_client/ui/core/kb_formatters.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test(
    'kbNonEmptyString trims non-blank strings and returns null otherwise',
    () {
      expect(kbNonEmptyString('  hello  '), 'hello');
      expect(kbNonEmptyString('   '), isNull);
      expect(kbNonEmptyString(null), isNull);
      expect(kbNonEmptyString(42), isNull);
    },
  );

  test(
    'kbFormatIsoDate and kbFormatTimeHm zero-pad calendar and clock parts',
    () {
      final dt = DateTime(2026, 3, 5, 8, 7);
      expect(kbFormatIsoDate(dt), '2026-03-05');
      expect(kbFormatTimeHm(dt), '08:07');
    },
  );

  test(
    'kbTruncateChars preserves grapheme clusters and collapses whitespace',
    () {
      expect(
        kbTruncateChars('  你好   世界测试  ', 4, collapseWhitespace: true),
        '你好 世…',
      );
      expect(kbTruncateChars('short', 10), 'short');
    },
  );

  test(
    'kbFormatRawJson pretty-prints valid JSON and preserves invalid input',
    () {
      expect(kbFormatRawJson('{"a":1}'), '{\n  "a": 1\n}');
      expect(kbFormatRawJson('plain text'), 'plain text');
    },
  );

  test('token and duration formatters keep exact contract', () {
    expect(kbFormatCompactTokens(420), '420');
    expect(kbFormatCompactTokens(12400), '12.4k');
    expect(kbFormatCompactTokens(128000), '128k');
    expect(kbFormatCompactTokens(1000000), '1M');
    expect(kbFormatContextWindowTokens(128000), '128k');
    expect(kbFormatContextWindowTokens(1000000), '1M');
    expect(kbFormatCompactDuration(0), '');
    expect(kbFormatCompactDuration(605000), '10m 5s');
    expect(kbFormatChineseDuration(125000), '2 分 5 秒');
    expect(kbFormatStepDuration(42), '42ms');
    expect(kbFormatStepDuration(1250), '1.3s');
  });
}
