import 'package:flutter_test/flutter_test.dart';
import 'package:dontskb_client/features/captures/capture_tags.dart';

void main() {
  test('extracts non-destructively and skips URL anchors, colors and numbers', () {
    const text =
        '想法 #中文、#Flutter #flutter https://example.test/a#anchor #fff #123 #a1b2c3 #重要!';
    expect(extractInlineTags(text), ['中文', 'Flutter', '重要']);
    expect(text, contains('#中文'));
  });
  test('normalizes, dismisses and merges case-insensitively', () {
    expect(normalizeCaptureTag(' ##知识，'), '知识');
    expect(normalizeCaptureTag('有 空格'), isNull);
    expect(normalizeCaptureTag('字' * 51), isNull);
    expect(mergeCaptureTags(['Flutter', '中文'], ['FLUTTER'], ['手动', '中文']), [
      '手动',
      '中文',
    ]);
    expect(
      mergeCaptureTags(List.generate(25, (i) => '标签$i'), [], []).length,
      20,
    );
  });
}
