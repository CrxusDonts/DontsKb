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
      final arrival = find.descendant(
        of: find.byType(KbViewTransition),
        matching: find.byType(FadeTransition),
      );
      double opacity() => tester.widget<FadeTransition>(arrival).opacity.value;
      expect(first, origin);
      expect(opacity(), 0.9);
      await tester.pump(const Duration(milliseconds: 40));
      final middle = tester.getTopLeft(field);
      expect(middle, origin);
      expect(opacity(), inExclusiveRange(0.9, 1));
      final visible = opacity();
      await tester.pumpWidget(frame('c'));
      expect(tester.getTopLeft(field), middle);
      expect(opacity(), visible);
      await tester.pump(const Duration(milliseconds: 100));
      expect(opacity(), 1);
      await tester.pump(const Duration(milliseconds: 1));
      expect(arrival, findsNothing);
      await tester.pumpWidget(frame('d'));
      await tester.pump(const Duration(milliseconds: 30));
      await tester.pumpWidget(frame('d', reduced: true));
      expect(arrival, findsNothing);
      expect(tester.getTopLeft(field), origin);
      await tester.pumpWidget(frame('e', reduced: true));
      expect(tester.getTopLeft(field), origin);
      expect(tester.element(field), same(element));
      expect(focus.hasFocus, isTrue);
      expect(controller.value, draft);
      await tester.pumpWidget(frame('e'));
      await tester.enterText(field, '继续编辑');
      await tester.pump();
      expect(tester.getTopLeft(field), origin);
    },
  );

  for (final sizeToActive in [false, true]) {
    testWidgets(
      'inactive tabs pause tickers and rapid changes stay visible (sizeToActive=$sizeToActive)',
      (tester) async {
        Widget frame(int index) => MaterialApp(
          home: KbAnimatedIndexedStack(
            index: index,
            sizeToActive: sizeToActive,
            unanimatedIndices: const {2},
            children: const [Text('a'), Text('b'), Text('native')],
          ),
        );
        Finder tab(String label) => find.text(label, skipOffstage: false);
        bool ticking(String label) =>
            TickerMode.valuesOf(tester.element(tab(label))).enabled;
        await tester.pumpWidget(frame(0));
        final a = tester.element(tab('a'));
        expect(ticking('a'), isTrue);
        expect(ticking('b'), isFalse);
        expect(ticking('native'), isFalse);
        final origin = tester.getTopLeft(tab('a'));
        await tester.pumpWidget(frame(1));
        expect(ticking('a'), isFalse);
        expect(ticking('b'), isTrue);
        await tester.pump(const Duration(milliseconds: 40));
        final middle = tester.getTopLeft(tab('b'));
        expect(middle, origin);
        double opacity(String label) => tester
            .widget<FadeTransition>(
              find
                  .ancestor(
                    of: tab(label),
                    matching: find.byType(FadeTransition),
                  )
                  .first,
            )
            .opacity
            .value;
        final partial = opacity('b');
        expect(partial, inExclusiveRange(0.9, 1));
        await tester.pumpWidget(frame(0));
        expect(tester.element(tab('a')), same(a));
        expect(tester.getTopLeft(tab('a')), middle);
        expect(opacity('a'), partial);
        await tester.pumpWidget(frame(2));
        expect(ticking('native'), isTrue);
        expect(tester.getTopLeft(tab('native')), origin);
      },
    );
  }
}
