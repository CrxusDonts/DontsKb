// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:dontskb_client/app/workspace_theme.dart';
import 'package:dontskb_client/features/documents/document_outline.dart';
import 'package:dontskb_client/features/documents/document_outline_panel.dart';
import 'package:dontskb_client/ui/core/ui_core.dart';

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

  testWidgets(
    'DocumentOutlinePanel renders Native transparent chrome with 0.5px hairline',
    (tester) async {
      String? jumped;
      await tester.pumpWidget(
        MaterialApp(
          theme: workspaceTheme(Brightness.light),
          home: Scaffold(
            body: SizedBox(
              width: 280,
              height: 600,
              child: DocumentOutlinePanel(
                content: const {
                  'type': 'doc',
                  'content': [
                    {
                      'type': 'heading',
                      'attrs': {'blockId': 'h1', 'level': 1},
                      'content': [
                        {'type': 'text', 'text': '轻透暖纸标题'},
                      ],
                    },
                  ],
                },
                onOpen: (id) => jumped = id,
                onClose: () {},
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      final header = tester.widget<Container>(
        find.byWidgetPredicate((widget) {
          if (widget is! Container) return false;
          final d = widget.decoration;
          return d is BoxDecoration &&
              d.border is Border &&
              (d.border! as Border).bottom.color == KbTokens.light.hairline &&
              (d.border! as Border).bottom.width == 0.5;
        }),
      );
      expect(header, isNotNull);
      expect(find.text('1'), findsOneWidget);
      await tester.tap(find.text('轻透暖纸标题'));
      expect(jumped, 'h1');
    },
  );
}
