import 'package:dontskb_client/app/workspace_shell.dart';
import 'package:dontskb_client/app/workspace_theme.dart';
import 'package:dontskb_client/platform/window_chrome.dart';
import 'package:dontskb_client/ui/core/ui_core.dart';
import 'package:flutter/gestures.dart';
// Shares Flutter Material types with MaterialApp.router in app shell.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

void main() {
  const testChannel = MethodChannel('dontskb/window_test');

  late List<String> invokedMethods;
  late WindowChromeController controller;

  setUp(() {
    invokedMethods = <String>[];
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
        .setMockMethodCallHandler(testChannel, (call) async {
          invokedMethods.add(call.method);
          if (call.method == 'isFullScreen') {
            return false;
          }
          return null;
        });
    controller = WindowChromeController(channel: testChannel, isMacOS: true);
  });

  tearDown(() {
    controller.dispose();
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
        .setMockMethodCallHandler(testChannel, null);
  });

  Widget buildTopbar({
    required VoidCallback onButtonTap,
    DateTime Function()? now,
  }) {
    return MaterialApp(
      home: Scaffold(
        body: Align(
          alignment: Alignment.topLeft,
          child: WindowDragArea(
            controller: controller,
            now: now,
            child: Container(
              width: 400,
              height: kMacTitlebarHeight,
              decoration: BoxDecoration(color: KbTokens.light.canvas),
              child: Row(
                children: <Widget>[
                  IconButton(
                    tooltip: '更多操作',
                    onPressed: onButtonTap,
                    icon: const Icon(Icons.more_horiz),
                  ),
                  PopupMenuButton<String>(
                    tooltip: '文档菜单',
                    itemBuilder: (_) => const <PopupMenuEntry<String>>[
                      PopupMenuItem<String>(
                        value: 'shortcuts',
                        child: Text('键盘快捷键'),
                      ),
                    ],
                  ),
                  const Expanded(
                    child: SizedBox(
                      key: ValueKey('empty-titlebar-space'),
                      height: kMacTitlebarHeight,
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }

  testWidgets('tapping child button fires immediately on a single pump', (
    tester,
  ) async {
    var tapCount = 0;
    await tester.pumpWidget(buildTopbar(onButtonTap: () => tapCount++));

    await tester.tap(find.byTooltip('更多操作'));
    await tester.pump();

    expect(tapCount, 1);
    expect(invokedMethods, isEmpty);
  });

  testWidgets(
    'tapping PopupMenuButton opens menu immediately on pumpAndSettle',
    (tester) async {
      await tester.pumpWidget(buildTopbar(onButtonTap: () {}));

      await tester.tap(find.byTooltip('文档菜单'));
      await tester.pumpAndSettle();

      expect(find.text('键盘快捷键'), findsOneWidget);
      expect(invokedMethods, isEmpty);
    },
  );

  testWidgets(
    'double-tapping child button invokes button twice without toggleZoom',
    (tester) async {
      var tapCount = 0;
      await tester.pumpWidget(buildTopbar(onButtonTap: () => tapCount++));

      final buttonCenter = tester.getCenter(find.byTooltip('更多操作'));
      await tester.tapAt(buttonCenter);
      await tester.pump(const Duration(milliseconds: 50));
      await tester.tapAt(buttonCenter);
      await tester.pump();

      expect(tapCount, 2);
      expect(invokedMethods, isNot(contains('toggleZoom')));
      expect(invokedMethods, isNot(contains('startDrag')));
    },
  );

  testWidgets(
    'dragging and double-tapping empty titlebar area trigger chrome',
    (tester) async {
      var tapCount = 0;
      var currentTime = DateTime(2026, 11, 24, 3, 0, 0);
      await tester.pumpWidget(
        buildTopbar(onButtonTap: () => tapCount++, now: () => currentTime),
      );

      final emptyRect = tester.getRect(
        find.byKey(const ValueKey('empty-titlebar-space')),
      );
      final emptyCenter = emptyRect.center;

      // Primary-button drag on empty topbar space triggers startDrag.
      final gesture = await tester.startGesture(
        emptyCenter,
        kind: PointerDeviceKind.mouse,
        buttons: kPrimaryMouseButton,
      );
      await gesture.moveBy(const Offset(24, 0));
      await tester.pump();
      await gesture.up();
      await tester.pump();

      expect(invokedMethods, contains('startDrag'));
      invokedMethods.clear();

      // Two slow taps (> kDoubleTapTimeout) do not trigger toggleZoom.
      await tester.tapAt(emptyCenter);
      await tester.pump();
      currentTime = currentTime.add(
        kDoubleTapTimeout + const Duration(milliseconds: 50),
      );
      await tester.tapAt(emptyCenter);
      await tester.pump();

      expect(invokedMethods, isNot(contains('toggleZoom')));

      // Two taps within kDoubleTapTimeout & kDoubleTapSlop trigger toggleZoom.
      currentTime = currentTime.add(const Duration(milliseconds: 100));
      await tester.tapAt(emptyCenter);
      await tester.pump();

      expect(invokedMethods, contains('toggleZoom'));
      expect(tapCount, 0);
    },
  );

  testWidgets('MacTrafficLightSpacer collapses in full-screen mode', (
    tester,
  ) async {
    await tester.pumpWidget(
      Directionality(
        textDirection: TextDirection.ltr,
        child: Align(
          alignment: Alignment.topLeft,
          child: MacTrafficLightSpacer(controller: controller),
        ),
      ),
    );
    await tester.pump();

    expect(tester.getSize(find.byType(MacTrafficLightSpacer)).width, 76.0);

    controller.setFullScreenForTesting(true);
    await tester.pump();

    expect(tester.getSize(find.byType(MacTrafficLightSpacer)).width, 0.0);
  });

  testWidgets(
    'WorkspaceFloatingSidebarShell reserves 36px macOS top clearance with drag strip and collapses in full-screen or non-macOS',
    (tester) async {
      expect(controller.trafficLightTopClearance, kMacTrafficLightTopClearance);

      await tester.pumpWidget(
        buildWorkspaceShadApp(
          themeMode: ThemeMode.light,
          appBuilder: (context) => MaterialApp(
            theme: workspaceTheme(Brightness.light),
            builder: (context, child) => ShadAppBuilder(child: child),
            home: Scaffold(
              body: SizedBox(
                width: 300,
                height: 600,
                child: WorkspaceFloatingSidebarShell(
                  chromeController: controller,
                  child: const SizedBox.expand(),
                ),
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      // Initializing chrome controller on mount queries macOS full-screen state.
      expect(invokedMethods, contains('isFullScreen'));
      invokedMethods.clear();

      // Windowed macOS: floating panel sits at y = 36px below traffic lights.
      final panelFinder = find.byKey(const ValueKey('workspace-sidebar-panel'));
      expect(
        tester.getTopLeft(panelFinder).dy,
        equals(kMacTrafficLightTopClearance),
      );
      expect(
        tester.getTopLeft(panelFinder).dx,
        equals(kWorkspaceFloatingMargin),
      );

      // Dragging the 36px strip above the sidebar initiates native window drag.
      final stripFinder = find.byKey(
        const ValueKey('sidebar-mac-titlebar-drag-strip'),
      );
      expect(stripFinder, findsOneWidget);
      final stripRect = tester.getRect(stripFinder);
      expect(stripRect.top, equals(0.0));
      expect(stripRect.height, equals(kMacTrafficLightTopClearance));

      final gesture = await tester.startGesture(
        stripRect.center,
        kind: PointerDeviceKind.mouse,
        buttons: kPrimaryMouseButton,
      );
      await gesture.moveBy(const Offset(24, 0));
      await tester.pump();
      await gesture.up();
      await tester.pump();
      expect(invokedMethods, contains('startDrag'));

      // Full-screen macOS: top clearance collapses cleanly back to 12px.
      controller.setFullScreenForTesting(true);
      expect(controller.trafficLightTopClearance, 0.0);
      await tester.pumpAndSettle();
      expect(
        tester.getTopLeft(panelFinder).dy,
        equals(kWorkspaceFloatingMargin),
      );
      expect(stripFinder, findsNothing);

      // Non-macOS targets keep standard 12px floating margin.
      final nonMacChrome = WindowChromeController(isMacOS: false);
      addTearDown(nonMacChrome.dispose);
      expect(nonMacChrome.trafficLightTopClearance, 0.0);
      await tester.pumpWidget(
        buildWorkspaceShadApp(
          themeMode: ThemeMode.light,
          appBuilder: (context) => MaterialApp(
            theme: workspaceTheme(Brightness.light),
            builder: (context, child) => ShadAppBuilder(child: child),
            home: Scaffold(
              body: SizedBox(
                width: 300,
                height: 600,
                child: WorkspaceFloatingSidebarShell(
                  chromeController: nonMacChrome,
                  child: const SizedBox.expand(),
                ),
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(
        tester.getTopLeft(panelFinder).dy,
        equals(kWorkspaceFloatingMargin),
      );
      expect(stripFinder, findsNothing);
    },
  );
}
