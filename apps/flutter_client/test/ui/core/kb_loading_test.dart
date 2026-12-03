import 'dart:async';

import 'package:dontskb_client/features/agent/agent_conversation_title.dart';
import 'package:dontskb_client/ui/core/ui_core.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

void main() {
  testWidgets(
    'the ring rotates once a second and freezes with reduced motion',
    (tester) async {
      KbMotion.disableContinuousAnimations = false;
      Future<void> show(bool reduce) => tester.pumpWidget(
        MediaQuery(
          data: MediaQueryData(disableAnimations: reduce),
          child: const Directionality(
            textDirection: TextDirection.ltr,
            child: Center(child: KbSpinner(label: '正在读取')),
          ),
        ),
      );
      double turns() => tester
          .widget<RotationTransition>(find.byType(RotationTransition))
          .turns
          .value;
      await show(false);
      await tester.pump(const Duration(milliseconds: 250));
      expect(turns(), closeTo(.25, .005));
      expect(find.bySemanticsLabel('正在读取'), findsOneWidget);
      await show(true);
      await tester.pump(const Duration(milliseconds: 250));
      expect(turns(), 0);
      expect(tester.binding.hasScheduledFrame, false);
      expect(find.bySemanticsLabel('正在读取'), findsOneWidget);
      await show(false);
      await tester.pump(const Duration(milliseconds: 500));
      expect(turns(), closeTo(.5, .005));
    },
  );

  testWidgets(
    'renaming keeps the save footprint, draft and retry after failure',
    (tester) async {
      final calls = <Completer<void>>[];
      final titles = <String>[];
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: Builder(
              builder: (context) => TextButton(
                onPressed: () => showAgentConversationTitleDialog(
                  context,
                  title: '原对话',
                  save: (title) {
                    titles.add(title);
                    calls.add(Completer<void>());
                    return calls.last.future;
                  },
                ),
                child: const Text('重命名'),
              ),
            ),
          ),
        ),
      );
      await tester.tap(find.text('重命名'));
      await tester.pumpAndSettle();
      final input = find.byKey(
        const ValueKey('agent-conversation-title-input'),
      );
      await tester.enterText(input, '合成标题');
      final save = find.ancestor(
        of: find.byType(KbBusyLabel),
        matching: find.byType(ShadButton),
      );
      final before = tester.getRect(save);
      await tester.tap(save);
      await tester.pump();
      expect(tester.getRect(save), before);
      expect(tester.widget<ShadButton>(save).enabled, isFalse);
      expect(find.byType(KbSpinner), findsOneWidget);
      expect(find.bySemanticsLabel(RegExp('正在保存')), findsOneWidget);
      await tester.tap(save);
      expect(titles, ['合成标题']);
      calls.single.completeError(StateError('synthetic failure'));
      await tester.pumpAndSettle();
      expect(find.text('保存标题失败，请重试。'), findsOneWidget);
      expect(find.text('合成标题'), findsOneWidget);
      expect(tester.widget<ShadButton>(save).enabled, isTrue);
      expect(find.byType(KbSpinner), findsNothing);
      await tester.tap(save);
      await tester.pump();
      calls.last.complete();
      await tester.pumpAndSettle();
      expect(titles, ['合成标题', '合成标题']);
      expect(input, findsNothing);
    },
  );
}
