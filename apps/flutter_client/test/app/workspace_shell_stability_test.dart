// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'package:dontskb_client/app/workspace_shell.dart';
import 'package:dontskb_client/app/workspace_theme.dart';
import 'package:dontskb_client/ui/core/ui_core.dart';

class _StatefulProbePanel extends StatefulWidget {
  const _StatefulProbePanel({required this.onInit});

  final VoidCallback onInit;

  @override
  State<_StatefulProbePanel> createState() => _StatefulProbePanelState();
}

class _StatefulProbePanelState extends State<_StatefulProbePanel> {
  int _count = 0;

  @override
  void initState() {
    super.initState();
    widget.onInit();
  }

  @override
  Widget build(BuildContext context) {
    return Center(
      child: TextButton(
        key: const ValueKey('probe-increment'),
        onPressed: () => setState(() => _count++),
        child: Text('panel-count:$_count'),
      ),
    );
  }
}

void main() {
  setUp(() => KbMotion.disableContinuousAnimations = true);
  tearDown(() => KbMotion.disableContinuousAnimations = false);

  testWidgets(
    'WorkspaceContextPanelHost preserves open panel state across narrow and wide breakpoints',
    (tester) async {
      tester.view.devicePixelRatio = 1;
      tester.view.physicalSize = const Size(1280, 840);
      addTearDown(tester.view.reset);

      var initCount = 0;
      Widget buildApp() => MaterialApp(
        theme: workspaceTheme(Brightness.light),
        home: Scaffold(
          body: WorkspaceContextPanelHost(
            open: true,
            narrowBreakpoint: 960,
            onDismiss: () {},
            content: const Center(child: Text('main-content')),
            panel: _StatefulProbePanel(onInit: () => initCount++),
          ),
        ),
      );

      await tester.pumpWidget(buildApp());
      await tester.pumpAndSettle();
      expect(initCount, 1);
      expect(find.text('panel-count:0'), findsOneWidget);
      expect(find.byKey(const ValueKey('context-panel-drawer')), findsNothing);

      await tester.tap(find.byKey(const ValueKey('probe-increment')));
      await tester.pumpAndSettle();
      expect(find.text('panel-count:1'), findsOneWidget);

      // Resize below narrowBreakpoint -> switches from docked to drawer without remounting.
      tester.view.physicalSize = const Size(800, 840);
      await tester.pumpAndSettle();
      expect(
        find.byKey(const ValueKey('context-panel-drawer')),
        findsOneWidget,
      );
      expect(find.text('panel-count:1'), findsOneWidget);
      expect(initCount, 1);

      // Resize back above narrowBreakpoint -> returns to docked without remounting.
      tester.view.physicalSize = const Size(1280, 840);
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('context-panel-drawer')), findsNothing);
      expect(find.text('panel-count:1'), findsOneWidget);
      expect(initCount, 1);
    },
  );
}
