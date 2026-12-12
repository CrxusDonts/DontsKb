import 'package:dontskb_client/app/workspace_floating_sidebar_shell.dart';
import 'package:dontskb_client/app/workspace_shell.dart';
import 'package:dontskb_client/app/workspace_theme.dart';
import 'package:dontskb_client/ui/core/ui_core.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  for (final release in ['dismiss', 'return', 'cancel']) {
    testWidgets('sheet continues at finger position on $release', (
      tester,
    ) async {
      tester.view.devicePixelRatio = 1;
      tester.view.physicalSize = const Size(424, 622);
      addTearDown(tester.view.reset);
      var open = true;
      await tester.pumpWidget(
        MaterialApp(
          theme: workspaceTheme(Brightness.light),
          home: StatefulBuilder(
            builder: (context, setState) => WorkspaceContextPanelHost(
              open: open,
              content: const Text('canvas'),
              panel: open ? const Text('panel') : null,
              onDismiss: () => setState(() => open = false),
            ),
          ),
        ),
      );
      final sheet = find.byKey(const ValueKey('context-panel-bottom-sheet'));
      final grabber = find.byKey(const ValueKey('context-panel-sheet-grabber'));
      final barrier = find.byKey(const ValueKey('context-panel-scrim'));
      double top() => tester.getTopLeft(sheet).dy;
      double alpha() => tester.widget<ModalBarrier>(barrier).color!.a;
      final start = top();
      final initialAlpha = alpha();
      final drag = await tester.startGesture(tester.getCenter(grabber));
      await drag.moveBy(const Offset(0, 24));
      await tester.pump();
      final offset = release == 'return' ? 64.0 : 172.0;
      await drag.moveBy(Offset(0, offset - 24));
      await tester.pump();
      final dragged = top();
      final draggedAlpha = alpha();
      expect(dragged, closeTo(start + offset, 0.1));
      expect(draggedAlpha, lessThan(initialAlpha));
      if (release == 'cancel') {
        await drag.cancel();
      } else {
        await drag.up();
      }
      await tester.pump();
      expect(top(), closeTo(dragged, 0.1));
      expect(alpha(), closeTo(draggedAlpha, 0.001));
      await tester.pump(const Duration(milliseconds: 16));
      if (release == 'dismiss') {
        expect(top(), greaterThan(dragged));
        expect(alpha(), lessThan(draggedAlpha));
        await tester.pumpAndSettle();
        expect(sheet, findsNothing);
      } else {
        expect(top(), inExclusiveRange(start, dragged));
        expect(alpha(), inExclusiveRange(draggedAlpha, initialAlpha));
        await tester.pumpAndSettle();
        expect(top(), closeTo(start, 0.1));
      }
    });
  }

  testWidgets('drawer resumes the same slide after a left swipe', (
    tester,
  ) async {
    var open = true;
    await tester.pumpWidget(
      MaterialApp(
        theme: workspaceTheme(Brightness.light),
        home: StatefulBuilder(
          builder: (context, setState) => WorkspaceMobileSidebarDrawerOverlay(
            open: open,
            drawerWidth: 320,
            content: const Text('canvas'),
            sidebar: const Text('sidebar'),
            onClose: () => setState(() => open = false),
          ),
        ),
      ),
    );
    final drawer = find.byKey(const ValueKey('mobile-sidebar-drawer'));
    double left() => tester.getTopLeft(drawer).dx;
    final drag = await tester.startGesture(tester.getCenter(drawer));
    await drag.moveBy(const Offset(-24, 0));
    await drag.moveBy(const Offset(-105, 0));
    await tester.pump();
    final dragged = left();
    expect(dragged, lessThan(-95));
    await drag.up();
    await tester.pump();
    expect(left(), closeTo(dragged, 0.1));
    await tester.pump(const Duration(milliseconds: 16));
    expect(left(), lessThan(dragged));
    await tester.pumpAndSettle();
    expect(drawer, findsNothing);
  });

  testWidgets(
    'panel reversal takes remaining time and reduced motion settles once',
    (tester) async {
      var value = 0.0;
      var hides = 0;
      Widget frame(bool open, {bool reduced = false}) => MediaQuery(
        data: MediaQueryData(disableAnimations: reduced),
        child: KbPanelTransition(
          open: open,
          onHidden: () => hides++,
          builder: (_, progress, _) {
            value = progress;
            return const SizedBox.shrink();
          },
        ),
      );
      await tester.pumpWidget(frame(false));
      await tester.pumpWidget(frame(true));
      await tester.pump(const Duration(milliseconds: 20));
      final partial = value;
      expect(partial, inExclusiveRange(0, 0.5));
      await tester.pumpWidget(frame(false));
      expect(value, partial);
      await tester.pump(
        KbMotion.panel * partial + const Duration(milliseconds: 1),
      );
      expect(value, 0);
      expect(hides, 1);
      await tester.pumpWidget(frame(true));
      await tester.pump(const Duration(milliseconds: 60));
      await tester.pumpWidget(frame(false));
      await tester.pumpWidget(frame(false, reduced: true));
      expect(value, 0);
      expect(hides, 2);
      await tester.pumpWidget(frame(true, reduced: true));
      expect(value, 1);
      await tester.pumpWidget(frame(false, reduced: true));
      expect(value, 0);
      await tester.pumpAndSettle();
      expect(hides, 3);
    },
  );
}
