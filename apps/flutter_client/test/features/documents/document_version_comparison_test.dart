import 'package:flutter_test/flutter_test.dart';
import 'package:dontskb_client/features/documents/document_version_comparison.dart';

Map<String, dynamic> block(String id, String value) => {
  'type': 'paragraph',
  'attrs': {'blockId': id},
  'content': [
    {'type': 'text', 'text': value},
  ],
};
void main() {
  test(
    'detects edits, removals and additions without treating shifts as moves',
    () {
      final result = compareDocumentBlocks(
        {
          'content': [block('a', 'old'), block('b', 'same')],
        },
        {
          'content': [block('b', 'same'), block('c', 'new')],
        },
      );
      expect(result.map((e) => e.kind), ['新增', '移除']);
      expect(result.where((e) => e.moved), isEmpty);
    },
  );
  test('compares attributes and records changed or reordered blocks', () {
    final result = compareDocumentBlocks(
      {
        'content': [block('a', 'old'), block('b', 'same')],
      },
      {
        'content': [block('b', 'same'), block('a', 'new')],
      },
    );
    expect(result.map((e) => e.kind), ['移动', '修改']);
    expect(result.where((e) => e.moved).length, 1);
    expect(versionBlockText(result.last.after), 'new');
  });
  test('legacy container matches retained descendant after insertion', () {
    final before = {
      'type': 'bulletList',
      'content': [block('retained', 'old')],
    };
    final after = {
      'type': 'bulletList',
      'content': [block('added', 'new'), block('retained', 'old')],
    };
    final result = compareDocumentBlocks(
      {
        'content': [before],
      },
      {
        'content': [after],
      },
    );
    expect(result.length, 1);
    expect(result.single.kind, '修改');
    expect(result.single.beforePosition, 1);
    expect(result.single.afterPosition, 1);
  });
  test(
    'reports attachment and diagram source changes without deleting assets',
    () {
      Map<String, dynamic> doc(String id) => {
        'type': 'doc',
        'content': [
          {
            'type': 'attachment',
            'attrs': {'blockId': 'block', 'assetId': id, 'filename': '文件.pdf'},
          },
        ],
      };
      final result = compareVersionAssets(doc('old'), doc('new'));
      expect(result.added.single.assetId, 'new');
      expect(result.removed.single.assetId, 'old');
      expect(result.added.single.label, '文件.pdf');
    },
  );
  test('legacy nodes without ids pair by type and compare structure', () {
    final result = compareDocumentBlocks(
      {
        'content': [
          {
            'type': 'paragraph',
            'content': [
              {'type': 'text', 'text': '旧'},
            ],
          },
        ],
      },
      {
        'content': [
          {
            'type': 'paragraph',
            'content': [
              {'type': 'text', 'text': '新'},
            ],
          },
        ],
      },
    );
    expect(result.single.kind, '修改');
  });
}
