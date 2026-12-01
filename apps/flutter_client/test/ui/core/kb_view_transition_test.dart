// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:dontskb_client/ui/core/kb_motion.dart';

void main() {
  testWidgets(
    'rapid destinations keep the input, selection and composing range live',
    (tester) async {
      const input = ValueKey('input');
      final controller = TextEditingController();
      addTearDown(controller.dispose);
      final focus = FocusNode();
      addTearDown(focus.dispose);
      Widget frame(String destination, {bool reduced = false}) => MaterialApp(
        home: MediaQuery(
          data: MediaQueryData(disableAnimations: reduced),
          child: Scaffold(
            body: KbViewTransition(
              destination: destination,
              child: TextField(
                key: input,
                controller: controller,
                focusNode: focus,
              ),
            ),
          ),
        ),
      );

      final field = find.byKey(input);
      await tester.pumpWidget(frame('a'));
      final origin = tester.getTopLeft(field);
      final element = tester.element(field);
      await tester.showKeyboard(field);
      const draft = TextEditingValue(
        text: '正在编辑',
        selection: TextSelection(baseOffset: 1, extentOffset: 3),
        composing: TextRange(start: 0, end: 4),
      );
      tester.testTextInput.updateEditingValue(draft);
      await tester.pumpWidget(frame('b'));
      final first = tester.getTopLeft(field);
      await tester.pump(const Duration(milliseconds: 40));
      final middle = tester.getTopLeft(field);
      expect(middle.dy, inExclusiveRange(origin.dy, first.dy));
      await tester.pumpWidget(frame('c'));
      expect(tester.getTopLeft(field), first);
      await tester.pump(const Duration(milliseconds: 30));
      await tester.pumpWidget(frame('c', reduced: true));
      expect(tester.getTopLeft(field), origin);
      await tester.pumpWidget(frame('d', reduced: true));
      expect(tester.getTopLeft(field), origin);
      expect(tester.element(field), same(element));
      expect(focus.hasFocus, isTrue);
      expect(controller.value, draft);
      await tester.pumpWidget(frame('d'));
      await tester.enterText(field, '继续编辑');
      await tester.pump();
      expect(tester.getTopLeft(field), origin);
    },
  );
}
