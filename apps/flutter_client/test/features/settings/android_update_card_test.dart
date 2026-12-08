import 'package:dontskb_client/app/workspace_theme.dart';
import 'package:dontskb_client/features/settings/android_update_card.dart';
import 'package:dontskb_client/platform/android_updater_bridge.dart';
import 'package:dontskb_client/ui/core/ui_core.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:gpt_markdown/gpt_markdown.dart';

class _FakeUpdaterBridge implements AndroidUpdaterBridge {
  AndroidUpdateStatus currentStatus = const AndroidUpdateStatus(
    installedVersion: '0.2.10',
    installedCode: 2010,
    phase: 'idle',
    received: 0,
    total: 0,
  );
  String installOutcome = 'installer';

  @override
  bool get supported => true;

  @override
  bool get automaticChecksSupported => false;

  @override
  Future<AndroidUpdateStatus?> automaticCheck() async => null;

  @override
  Future<AndroidUpdateStatus> status() async => currentStatus;

  @override
  Future<AndroidUpdateStatus> check() async {
    currentStatus = const AndroidUpdateStatus(
      installedVersion: '0.2.10',
      installedCode: 2010,
      phase: 'available',
      received: 0,
      total: 10485760,
      available: AndroidAvailableUpdate(
        version: '0.2.11',
        notes: '修复折叠屏适配',
        size: 10485760,
      ),
    );
    return currentStatus;
  }

  @override
  Future<AndroidUpdateStatus> download() async {
    currentStatus = const AndroidUpdateStatus(
      installedVersion: '0.2.10',
      installedCode: 2010,
      phase: 'ready',
      received: 10485760,
      total: 10485760,
      available: AndroidAvailableUpdate(
        version: '0.2.11',
        notes: '修复折叠屏适配',
        size: 10485760,
      ),
    );
    return currentStatus;
  }

  @override
  Future<AndroidUpdateStatus> cancel() async => currentStatus;

  @override
  Future<String> install() async => installOutcome;
}

void main() {
  testWidgets('downloads show percentages only with a known byte total', (
    tester,
  ) async {
    final bridge = _FakeUpdaterBridge();
    Future<void> show(int total) async {
      bridge.currentStatus = AndroidUpdateStatus(
        installedVersion: '0.2.10',
        installedCode: 2010,
        phase: 'downloading',
        received: 25,
        total: total,
      );
      await tester.pumpWidget(
        buildWorkspaceShadApp(
          themeMode: ThemeMode.light,
          appBuilder: (_) => MaterialApp(
            home: Scaffold(
              body: AndroidUpdateCard(key: ValueKey(total), bridge: bridge),
            ),
          ),
        ),
      );
      await tester.pump();
    }

    await show(0);
    expect(find.text('正在下载…'), findsOneWidget);
    expect(find.byType(KbSpinner), findsOneWidget);
    expect(find.byType(LinearProgressIndicator), findsNothing);
    await show(100);
    expect(
      tester
          .widget<LinearProgressIndicator>(find.byType(LinearProgressIndicator))
          .value,
      .25,
    );
    expect(find.text('正在下载… 25%'), findsOneWidget);
    await tester.pumpWidget(const SizedBox.shrink());
  });

  testWidgets(
    'checks, downloads, and triggers Android APK installer states cleanly',
    (tester) async {
      final bridge = _FakeUpdaterBridge();

      await tester.pumpWidget(
        buildWorkspaceShadApp(
          themeMode: ThemeMode.light,
          appBuilder: (_) => MaterialApp(
            home: Scaffold(
              body: SingleChildScrollView(
                child: AndroidUpdateCard(bridge: bridge),
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('当前版本 0.2.10'), findsOneWidget);
      expect(find.text('检查更新'), findsOneWidget);

      await tester.tap(find.text('检查更新'));
      await tester.pumpAndSettle();

      expect(find.text('发现新版本 0.2.11'), findsOneWidget);
      expect(find.text('安装包 10.0 MB'), findsOneWidget);
      expect(find.byType(GptMarkdown), findsOneWidget);
      expect(find.text('修复折叠屏适配', findRichText: true), findsOneWidget);
      expect(find.text('下载更新'), findsOneWidget);

      await tester.tap(find.text('下载更新'));
      await tester.pumpAndSettle();

      expect(find.text('更新已下载并通过校验，可以安装。'), findsOneWidget);
      expect(find.text('安装更新'), findsOneWidget);

      await tester.tap(find.text('安装更新'));
      await tester.pumpAndSettle();

      expect(find.text('已打开系统安装器，请在那里确认安装。取消后可再次安装。'), findsOneWidget);
    },
  );

  testWidgets('renders markdown release notes instead of raw markdown syntax', (
    tester,
  ) async {
    final bridge = _FakeUpdaterBridge()
      ..currentStatus = const AndroidUpdateStatus(
        installedVersion: '0.2.53',
        installedCode: 2053,
        phase: 'available',
        received: 0,
        total: 10485760,
        available: AndroidAvailableUpdate(
          version: '0.2.54',
          notes: '## 更新内容\n\n- **界面**：新增宽屏悬浮概览卡片\n- 修复 `dontskb-metrics` 排版',
          size: 10485760,
        ),
      );

    await tester.pumpWidget(
      buildWorkspaceShadApp(
        themeMode: ThemeMode.light,
        appBuilder: (_) => MaterialApp(
          theme: workspaceTheme(Brightness.light),
          home: Scaffold(
            body: SingleChildScrollView(
              child: AndroidUpdateCard(bridge: bridge),
            ),
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(
      find.byKey(const ValueKey('android-update-release-notes')),
      findsOneWidget,
    );
    expect(find.byType(GptMarkdown), findsOneWidget);
    expect(find.textContaining('## 更新内容', findRichText: true), findsNothing);
    expect(find.textContaining('更新内容', findRichText: true), findsOneWidget);
    expect(find.textContaining('新增宽屏悬浮概览卡片', findRichText: true), findsOneWidget);
    expect(find.textContaining('dontskb-metrics', findRichText: true), findsOneWidget);
  });
}
