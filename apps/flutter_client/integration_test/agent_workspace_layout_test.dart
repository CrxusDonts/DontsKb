import 'dart:convert';
import 'dart:io';
import 'dart:ui' as ui;

import 'package:dontskb_client/app/dontskb_app.dart';
import 'package:dontskb_client/data/session.dart';
import 'package:dontskb_client/features/agent/agent_composer_card.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';

import 'support/memory_session_store.dart';

/// Capture the real native workspace for the same isolated account used by Web.
void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();
  FlutterSecureStorage.setMockInitialValues({});

  testWidgets(
    'opens the saved conversation and its scheduled run from Agent home',
    (tester) async {
      tester.platformDispatcher.platformBrightnessTestValue =
          ui.Brightness.light;
      addTearDown(tester.platformDispatcher.clearPlatformBrightnessTestValue);
      if (Platform.isMacOS) {
        await tester.binding.setSurfaceSize(const Size(1440, 900));
        addTearDown(() => tester.binding.setSurfaceSize(null));
      }
      const path = String.fromEnvironment('DONTS_TEST_CONFIG');
      final fixture = File(path);
      final config =
          jsonDecode(await fixture.readAsString()) as Map<String, dynamic>;
      final origin = Uri.parse(config['origin'] as String);
      expect(origin.scheme, 'http');
      expect(origin.host, '127.0.0.1');
      final session = SessionController(
        origin: origin,
        store: MemorySessionStore(),
      );
      addTearDown(session.dispose);
      await tester.runAsync(
        () => session.signIn(
          config['username'] as String,
          config['password'] as String,
        ),
      );
      expect(session.account, isNotNull, reason: session.error);

      final frame = GlobalKey();
      await tester.pumpWidget(
        RepaintBoundary(
          key: frame,
          child: DontsKbApp(session: session),
        ),
      );
      final nav = find.byKey(
        ValueKey(Platform.isAndroid ? 'mobile-nav-agent' : 'nav-agent'),
      );
      Future<void> ready(Finder control) async {
        for (int attempt = 0; attempt < 100; attempt++) {
          await tester.pump(const Duration(milliseconds: 120));
          if (control.evaluate().isNotEmpty) return;
          await tester.runAsync(
            () => Future<void>.delayed(const Duration(milliseconds: 80)),
          );
        }
        expect(control, findsWidgets);
      }

      Future<void> open(Finder control) async {
        await ready(control);
        await tester.ensureVisible(control.first);
        await tester.tap(control.first);
        await tester.pump(const Duration(milliseconds: 400));
      }

      Future<void> screenshot(String name) async {
        await tester.pump(const Duration(milliseconds: 500));
        await tester.runAsync(() async {
          final surface =
              frame.currentContext!.findRenderObject()!
                  as RenderRepaintBoundary;
          final image = await surface.toImage(pixelRatio: 1.5);
          try {
            final bytes = await image.toByteData(
              format: ui.ImageByteFormat.png,
            );
            final file = File(
              '${fixture.parent.path}/${Platform.operatingSystem}-$name.png',
            );
            await file.writeAsBytes(bytes!.buffer.asUint8List(), flush: true);
          } finally {
            image.dispose();
          }
        });
      }

      const title = '发布评审跟进';
      await open(nav);
      await ready(find.text('Agent 首页'));
      final input = find.descendant(
        of: find.byType(AgentComposerCard),
        matching: find.byType(EditableText),
      );
      await ready(input);
      final homeInput = tester.widget<EditableText>(input);
      expect(homeInput.focusNode.hasFocus, Platform.isMacOS);
      await ready(find.text(title));
      await screenshot('home');
      await open(find.text(title).last);
      await ready(find.textContaining('原生定时检查已完成', findRichText: true));
      await ready(find.text('定时任务已触发'));
      expect(find.text('查看本次运行'), findsOneWidget);
      await screenshot('thread');
      await open(nav);
      await open(find.text('定时任务').last);
      await ready(find.text('执行原生定时检查'));
      await screenshot('schedules');
      await open(find.text('查看运行记录'));
      await ready(find.text('查看本次任务'));
      await screenshot('runs');
      await open(find.text('查看本次任务'));
      await ready(find.text('当前任务 · 查看完整对话'));
    },
  );
}
