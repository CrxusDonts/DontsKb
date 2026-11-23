import 'package:flutter_test/flutter_test.dart';
import 'package:dontskb_client/features/documents/document_outline.dart';

void main() {
  test('extracts nested headings, keeps block ids and ignores empty or invalid headings', () {
    final entries = deriveDocumentOutline({
      'type': 'doc',
      'content': [
        {
          'type': 'heading',
          'attrs': {'blockId': 'one', 'level': 1},
          'content': [
            {'type': 'text', 'text': ' 第一章 '},
          ],
        },
        {
          'type': 'blockquote',
          'content': [
            {
              'type': 'heading',
              'attrs': {'blockId': 'two', 'level': 3},
              'content': [
                {'type': 'text', 'text': '小节'},
              ],
            },
          ],
        },
        {
          'type': 'heading',
          'attrs': {'blockId': '', 'level': 2},
          'content': [
            {'type': 'text', 'text': '无效'},
          ],
        },
        {
          'type': 'heading',
          'attrs': {'blockId': 'empty', 'level': 2},
        },
      ],
    });
    expect(entries.map((e) => (e.blockId, e.title, e.level)), [
      ('one', '第一章', 1),
      ('two', '小节', 3),
    ]);
  });
}
