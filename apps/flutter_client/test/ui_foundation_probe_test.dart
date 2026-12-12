// Shares Flutter Material types with MaterialApp.router in app shell.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/gestures.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:gpt_markdown/gpt_markdown.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import 'package:dontskb_client/app/workspace_theme.dart';
import 'package:dontskb_client/ui/core/ui_core.dart';

class _OpenCommandPaletteIntent extends Intent {
  const _OpenCommandPaletteIntent();
}

void main() {
  tearDown(() {
    KbMotion.disableContinuousAnimations = false;
  });

  group('Phase 0 Probe: ShadApp.custom + MaterialApp.router coexistence', () {
    testWidgets(
      'coexists in light/dark themes with IME TextField, ShadInput, and Shortcuts',
      (tester) async {
        var shortcutTriggered = 0;
        final textController = TextEditingController();
        final shadInputController = TextEditingController();
        final router = GoRouter(
          initialLocation: '/',
          routes: <RouteBase>[
            GoRoute(
              path: '/',
              builder: (context, state) {
                final kb = context.kb;
                final shad = ShadTheme.of(context);
                return Shortcuts(
                  shortcuts: const <ShortcutActivator, Intent>{
                    SingleActivator(LogicalKeyboardKey.keyK, meta: true):
                        _OpenCommandPaletteIntent(),
                  },
                  child: Actions(
                    actions: <Type, Action<Intent>>{
                      _OpenCommandPaletteIntent:
                          CallbackAction<_OpenCommandPaletteIntent>(
                            onInvoke: (_) {
                              shortcutTriggered += 1;
                              return null;
                            },
                          ),
                    },
                    child: Focus(
                      autofocus: true,
                      child: Scaffold(
                        backgroundColor: kb.paper,
                        body: Padding(
                          padding: const EdgeInsets.all(16),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: <Widget>[
                              Text(
                                'Theme Probe',
                                key: const Key('probe_title'),
                                style: shad.textTheme.h3,
                              ),
                              const SizedBox(height: 8),
                              TextField(
                                key: const Key('ime_text_field'),
                                controller: textController,
                              ),
                              const SizedBox(height: 8),
                              ShadInput(
                                key: const Key('shad_input'),
                                controller: shadInputController,
                                placeholder: const Text('搜索知识库'),
                              ),
                              const SizedBox(height: 8),
                              ShadButton(
                                key: const Key('shad_btn'),
                                onPressed: () {
                                  ShadSonner.of(
                                    context,
                                  ).show(const ShadToast(title: Text('已保存草稿')));
                                },
                                child: const Text('保存'),
                              ),
                            ],
                          ),
                        ),
                      ),
                    ),
                  ),
                );
              },
            ),
          ],
        );
        addTearDown(router.dispose);
        addTearDown(textController.dispose);
        addTearDown(shadInputController.dispose);

        await tester.pumpWidget(
          buildWorkspaceShadApp(
            themeMode: ThemeMode.light,
            appBuilder: (context) => MaterialApp.router(
              theme: workspaceTheme(Brightness.light),
              darkTheme: workspaceTheme(Brightness.dark),
              themeMode: ThemeMode.light,
              routerConfig: router,
              builder: (context, child) => ShadAppBuilder(child: child),
            ),
          ),
        );
        await tester.pumpAndSettle();

        final ctx = tester.element(find.byKey(const Key('probe_title')));
        final kb = ctx.kb;
        final shad = ShadTheme.of(ctx);
        final mat = Theme.of(ctx);
        expect(kb.canvas, const Color(0xFFF6F6F4));
        expect(kb.paper, const Color(0xFFF6F6F4));
        expect(kb.primary, const Color(0xFF111113));
        expect(kb.amber, const Color(0xFFB4791F));
        expect(kb.accent, const Color(0xFFB4791F));
        expect(kb.glow, const Color(0xFFF2C97A));
        expect(kb.onGlow, const Color(0xFF111113));
        expect(shad.colorScheme.background, kb.canvas);
        expect(shad.colorScheme.primary, kb.primary);
        expect(shad.primaryButtonTheme.backgroundColor, kb.glow);
        expect(shad.primaryButtonTheme.foregroundColor, kb.onGlow);
        expect(mat.splashFactory, NoSplash.splashFactory);

        // Verify global shortcut triggers cleanly.
        await tester.sendKeyDownEvent(LogicalKeyboardKey.metaLeft);
        await tester.sendKeyDownEvent(LogicalKeyboardKey.keyK);
        await tester.sendKeyUpEvent(LogicalKeyboardKey.keyK);
        await tester.sendKeyUpEvent(LogicalKeyboardKey.metaLeft);
        await tester.pump();
        expect(shortcutTriggered, 1);

        // Verify IME composing state in Material TextField.
        await tester.tap(find.byKey(const Key('ime_text_field')));
        await tester.pump();
        tester.testTextInput.updateEditingValue(
          const TextEditingValue(
            text: '温润zhishi',
            selection: TextSelection.collapsed(offset: 8),
            composing: TextRange(start: 2, end: 8),
          ),
        );
        await tester.pump();
        expect(
          textController.value.composing,
          const TextRange(start: 2, end: 8),
        );
        expect(textController.text, '温润zhishi');

        // Commit IME composition.
        tester.testTextInput.updateEditingValue(
          const TextEditingValue(
            text: '温润知识库',
            selection: TextSelection.collapsed(offset: 5),
            composing: TextRange.empty,
          ),
        );
        await tester.pump();
        expect(textController.value.composing, TextRange.empty);
        expect(textController.text, '温润知识库');

        // Verify ShadInput accepts Chinese text.
        await tester.enterText(find.byKey(const Key('shad_input')), '赤陶墨');
        await tester.pump();
        expect(shadInputController.text, '赤陶墨');

        // Verify ShadSonner toast renders cleanly inside MaterialApp.router.
        await tester.tap(find.byKey(const Key('shad_btn')));
        await tester.pump(const Duration(milliseconds: 200));
        expect(find.text('已保存草稿'), findsOneWidget);
        await tester.pump(const Duration(seconds: 5));
        await tester.pumpAndSettle();
      },
    );

    testWidgets('applies dark Native tokens across ShadTheme and Theme', (
      tester,
    ) async {
      final router = GoRouter(
        initialLocation: '/',
        routes: <RouteBase>[
          GoRoute(
            path: '/',
            builder: (context, state) => const Scaffold(
              body: Text('Dark Probe', key: Key('dark_probe_title')),
            ),
          ),
        ],
      );
      addTearDown(router.dispose);

      await tester.pumpWidget(
        buildWorkspaceShadApp(
          themeMode: ThemeMode.dark,
          appBuilder: (context) => MaterialApp.router(
            theme: workspaceTheme(Brightness.light),
            darkTheme: workspaceTheme(Brightness.dark),
            themeMode: ThemeMode.dark,
            routerConfig: router,
            builder: (context, child) => ShadAppBuilder(child: child),
          ),
        ),
      );
      await tester.pumpAndSettle();

      final ctx = tester.element(find.byKey(const Key('dark_probe_title')));
      expect(ctx.kb.canvas, const Color(0xFF141A22));
      expect(ctx.kb.paper, const Color(0xFF141A22));
      expect(ctx.kb.primary, const Color(0xFFEEF1F4));
      expect(ctx.kb.amber, const Color(0xFFE9B45C));
      expect(ctx.kb.accent, const Color(0xFFE9B45C));
      expect(ctx.kb.glow, const Color(0xFFF3CB84));
      expect(ctx.kb.onGlow, const Color(0xFF111113));
      expect(ShadTheme.of(ctx).brightness, Brightness.dark);
      expect(ShadTheme.of(ctx).colorScheme.background, const Color(0xFF141A22));
      expect(ShadTheme.of(ctx).colorScheme.primary, const Color(0xFFEEF1F4));
      expect(
        ShadTheme.of(ctx).primaryButtonTheme.backgroundColor,
        const Color(0xFFF3CB84),
      );
      expect(
        ShadTheme.of(ctx).primaryButtonTheme.foregroundColor,
        const Color(0xFF111113),
      );
    });
  });

  group('Phase 0 Probe: gpt_markdown streaming, SelectionArea & codeBuilder', () {
    testWidgets(
      'streams Chinese text, custom dark-header code block, GFM table, LaTeX, and nested lists inside SelectionArea',
      (tester) async {
        const fullSample = '''
# 温润纸感与知识整理

这是一段包含中文与行内公式 \$E = mc^2\$ 以及行内代码 `KbTokens.light` 的正文说明。

```dart
Future<void> syncDraft(String id) async {
  print('同步草稿: \$id');
}
```

| 模块 | 状态 | 说明 |
| --- | --- | --- |
| 知识库 | 已完成 | 支持正文与目录 |
| 收集箱 | 进行中 | 支持快速分拣 |

\$\$
\\sum_{i=1}^{n} x_i = S_n
\$\$

- 一级列表项：先持久化本地草稿
  - 二级嵌套项：确认后再清理对应草稿
    1. 三级编号项：保留未来版本草稿
''';

        final chunks = <String>[
          fullSample.substring(0, 48),
          fullSample.substring(0, 95), // inside unclosed dart code fence
          fullSample.substring(0, 175), // after code fence closed
          fullSample.substring(0, 260), // mid table & math
          fullSample,
        ];

        final closedFlags = <bool>[];
        String? copiedCode;
        SelectedContent? selectedContent;
        final textNotifier = ValueNotifier<String>(chunks.first);
        final streamingNotifier = ValueNotifier<bool>(true);
        addTearDown(textNotifier.dispose);
        addTearDown(streamingNotifier.dispose);

        await tester.pumpWidget(
          MaterialApp(
            theme: workspaceTheme(Brightness.light),
            home: Scaffold(
              body: SizedBox(
                width: 720,
                height: 900,
                child: SingleChildScrollView(
                  padding: const EdgeInsets.all(20),
                  child: SelectionArea(
                    onSelectionChanged: (content) {
                      selectedContent = content;
                    },
                    child: ValueListenableBuilder<String>(
                      valueListenable: textNotifier,
                      builder: (context, markdown, _) {
                        return ValueListenableBuilder<bool>(
                          valueListenable: streamingNotifier,
                          builder: (context, streaming, _) {
                            final kb = context.kb;
                            return GptMarkdown(
                              markdown,
                              isStreaming: streaming,
                              useDollarSignsForLatex: true,
                              style: kb.uiTextStyle(fontSize: 15, height: 1.75),
                              codeBuilder: (context, name, code, closed) {
                                closedFlags.add(closed);
                                return Container(
                                  key: const Key('custom_code_block'),
                                  margin: const EdgeInsets.symmetric(
                                    vertical: 8,
                                  ),
                                  decoration: BoxDecoration(
                                    color: kb.codeBg,
                                    borderRadius: kb.borderRadiusPanel,
                                    border: Border.all(color: kb.codeHead),
                                  ),
                                  clipBehavior: Clip.antiAlias,
                                  child: Column(
                                    crossAxisAlignment:
                                        CrossAxisAlignment.stretch,
                                    children: <Widget>[
                                      Container(
                                        key: const Key('custom_code_header'),
                                        color: kb.codeHead,
                                        padding: const EdgeInsets.symmetric(
                                          horizontal: 12,
                                          vertical: 6,
                                        ),
                                        child: Row(
                                          children: <Widget>[
                                            Text(
                                              name.isEmpty ? 'text' : name,
                                              style: kb.monoTextStyle(
                                                fontSize: 11.5,
                                                color: kb.codeMuted,
                                              ),
                                            ),
                                            const Spacer(),
                                            GestureDetector(
                                              key: const Key('code_copy_btn'),
                                              onTap: () => copiedCode = code,
                                              child: Text(
                                                '复制',
                                                style: kb.uiTextStyle(
                                                  fontSize: 11.5,
                                                  color: kb.codeMuted,
                                                ),
                                              ),
                                            ),
                                          ],
                                        ),
                                      ),
                                      Padding(
                                        padding: const EdgeInsets.all(12),
                                        child: Text(
                                          code,
                                          style: kb.monoTextStyle(
                                            fontSize: 12.5,
                                            height: 1.55,
                                            color: kb.codeFg,
                                          ),
                                        ),
                                      ),
                                    ],
                                  ),
                                );
                              },
                            );
                          },
                        );
                      },
                    ),
                  ),
                ),
              ),
            ),
          ),
        );
        await tester.pump();

        // Stream chunks progressively.
        for (var i = 1; i < chunks.length; i++) {
          textNotifier.value = chunks[i];
          await tester.pump(const Duration(milliseconds: 50));
        }
        streamingNotifier.value = false;
        await tester.pumpAndSettle();

        expect(tester.takeException(), isNull);

        // Verify custom dark-header code block rendered and handled unclosed -> closed.
        expect(find.byKey(const Key('custom_code_block')), findsOneWidget);
        expect(find.byKey(const Key('custom_code_header')), findsOneWidget);
        expect(find.text('dart'), findsOneWidget);
        expect(closedFlags, contains(false));
        expect(closedFlags.last, isTrue);

        // Verify copy action on custom code header works.
        await tester.tap(find.byKey(const Key('code_copy_btn')));
        await tester.pump();
        expect(copiedCode, contains('syncDraft'));

        // Verify GFM table and nested list items rendered cleanly.
        expect(find.textContaining('知识库'), findsWidgets);
        expect(find.textContaining('收集箱'), findsWidgets);
        expect(find.textContaining('一级列表项'), findsWidgets);
        expect(find.textContaining('二级嵌套项'), findsWidgets);
        expect(find.textContaining('三级编号项'), findsWidgets);

        // Verify SelectionArea can select content across blocks via mouse drag.
        final headingRect = tester.getRect(find.textContaining('温润纸感与知识整理'));
        final listRect = tester.getRect(find.textContaining('一级列表项'));
        final gesture = await tester.startGesture(
          Offset(headingRect.left + 4, headingRect.center.dy),
          kind: PointerDeviceKind.mouse,
        );
        await tester.pump();
        await gesture.moveTo(Offset(listRect.right - 4, listRect.center.dy));
        await tester.pump();
        await gesture.up();
        await tester.pumpAndSettle();

        expect(selectedContent, isNotNull);
        expect(selectedContent!.plainText, contains('温润纸感'));
        expect(selectedContent!.plainText, contains('syncDraft'));
        expect(selectedContent!.plainText, contains('知识库'));
      },
    );
  });

  group('KbTokens, KbMotion & lib/ui/core widgets', () {
    test('KbTokens provides exact Native light/dark tokens and lerp', () {
      expect(KbTokens.light.canvas, const Color(0xFFF6F6F4));
      expect(KbTokens.light.paper, const Color(0xFFF6F6F4));
      expect(KbTokens.light.well, const Color(0xFFECECE9));
      expect(KbTokens.light.hairline, const Color(0xFFDCDCD8));
      expect(KbTokens.light.ink, const Color(0xFF111113));
      expect(KbTokens.light.ink2, const Color(0xFF6E6E73));
      expect(KbTokens.light.ink3, const Color(0xFFB4B4B9));
      expect(KbTokens.light.sidebar, const Color.fromRGBO(255, 255, 255, 0.72));
      expect(KbTokens.light.panel, const Color.fromRGBO(255, 255, 255, 0.72));
      expect(KbTokens.light.readingSurfaceSolid, const Color(0xFFFBFBFA));
      expect(KbTokens.light.primary, const Color(0xFF111113));
      expect(KbTokens.light.amber, const Color(0xFFB4791F));
      expect(KbTokens.light.accent, const Color(0xFFB4791F));
      expect(KbTokens.light.glow, const Color(0xFFF2C97A));
      expect(KbTokens.light.onGlow, const Color(0xFF111113));
      expect(KbTokens.light.mist, const Color(0xFFDCE5EB));
      expect(KbTokens.light.accentFg, const Color(0xFF8C5C14));
      expect(KbTokens.light.codeBg, const Color(0xFFF3F3F0));
      expect(KbTokens.light.codeFg, const Color(0xFF18181B));
      expect(KbTokens.light.codeHead, const Color(0xFFECECE8));
      expect(KbTokens.light.codeMuted, const Color(0xFF6E6E73));
      expect(KbTokens.light.codeKeyword, const Color(0xFF793FA0));
      expect(KbTokens.light.codeString, const Color(0xFF2B6B46));
      expect(KbTokens.light.codeNumber, const Color(0xFF9A5D10));
      expect(KbTokens.light.codeFunction, const Color(0xFF215896));
      expect(KbTokens.light.codeType, const Color(0xFF6B3FA0));
      expect(KbTokens.light.codeProperty, const Color(0xFFA13426));
      expect(KbTokens.light.success, const Color(0xFF3F7D58));
      expect(KbTokens.light.warning, const Color(0xFFB4791F));
      expect(KbTokens.light.danger, const Color(0xFFC2452D));
      expect(KbTokens.light.dangerSolid, const Color(0xFFC2452D));
      expect(KbTokens.light.onDanger, const Color(0xFFFFFFFF));
      expect(KbTokens.light.radiusTrack, 4);
      expect(KbTokens.light.radiusRibbon, 8);
      expect(KbTokens.light.radiusTile, 24);
      expect(KbTokens.light.radiusPanel, 26);
      expect(KbTokens.light.radiusHeroPanel, 28);
      expect(KbTokens.light.radiusFull, 9999);
      expect(KbTokens.light.shadowGlass, isNotEmpty);
      expect(KbTokens.light.shadowSegment, isNotEmpty);

      expect(KbTokens.dark.canvas, const Color(0xFF141A22));
      expect(KbTokens.dark.paper, const Color(0xFF141A22));
      expect(KbTokens.dark.well, const Color(0xFF394453));
      expect(KbTokens.dark.hairline, const Color(0xFF424C58));
      expect(KbTokens.dark.ink, const Color(0xFFEEF1F4));
      expect(KbTokens.dark.ink2, const Color(0xFFBDC6D1));
      expect(KbTokens.dark.ink3, const Color(0xFFA4B3C3));
      expect(KbTokens.dark.sidebar, const Color.fromRGBO(49, 55, 65, 0.68));
      expect(KbTokens.dark.panel, const Color.fromRGBO(49, 55, 65, 0.68));
      expect(KbTokens.dark.readingSurfaceSolid, const Color(0xFF20252D));
      expect(KbTokens.dark.primary, const Color(0xFFEEF1F4));
      expect(KbTokens.dark.amber, const Color(0xFFE9B45C));
      expect(KbTokens.dark.accent, const Color(0xFFE9B45C));
      expect(KbTokens.dark.glow, const Color(0xFFF3CB84));
      expect(KbTokens.dark.onGlow, const Color(0xFF111113));
      expect(KbTokens.dark.mist, const Color(0xFF34465C));
      expect(KbTokens.dark.accentFg, const Color(0xFFF3CB84));
      expect(KbTokens.dark.codeBg, const Color(0xFF171E27));
      expect(KbTokens.dark.codeFg, const Color(0xFFE2EAF4));
      expect(KbTokens.dark.codeHead, const Color(0xFF2A333F));
      expect(KbTokens.dark.codeMuted, const Color(0xFFBDC6D1));
      expect(KbTokens.dark.codeKeyword, const Color(0xFFC8A4ED));
      expect(KbTokens.dark.codeString, const Color(0xFF7CC4A0));
      expect(KbTokens.dark.codeNumber, const Color(0xFFF3CB84));
      expect(KbTokens.dark.codeFunction, const Color(0xFF91BCF5));
      expect(KbTokens.dark.codeType, const Color(0xFFD6C5F5));
      expect(KbTokens.dark.codeProperty, const Color(0xFFF28B82));
      expect(KbTokens.dark.dangerSolid, const Color(0xFFB83B24));
      expect(KbTokens.dark.onDanger, const Color(0xFFFFFFFF));
      expect(KbTokens.dark.shadowGlass, isNotEmpty);
      expect(KbTokens.dark.shadowSegment, isNotEmpty);

      final mid = KbTokens.light.lerp(KbTokens.dark, 0.5);
      expect(
        mid.canvas,
        Color.lerp(KbTokens.light.canvas, KbTokens.dark.canvas, 0.5),
      );
      expect(
        mid.amber,
        Color.lerp(KbTokens.light.amber, KbTokens.dark.amber, 0.5),
      );
      expect(
        mid.glow,
        Color.lerp(KbTokens.light.glow, KbTokens.dark.glow, 0.5),
      );
      expect(mid.copyWith(radiusHeroPanel: 30).radiusHeroPanel, 30);
    });

    testWidgets(
      'KbMotion, KbStatusPill, KbSkeleton, SettingsGroup, KbKbd, and KbEmptyState respect reduced motion and settle cleanly',
      (tester) async {
        KbMotion.disableContinuousAnimations = true;
        var rowTapped = false;

        await tester.pumpWidget(
          MediaQuery(
            data: const MediaQueryData(disableAnimations: true),
            child: MaterialApp(
              theme: workspaceTheme(Brightness.light),
              home: Scaffold(
                body: SingleChildScrollView(
                  padding: const EdgeInsets.all(16),
                  child: Builder(
                    builder: (context) {
                      expect(KbMotion.isReduced(context), isTrue);
                      expect(KbMotion.fastOf(context), Duration.zero);
                      expect(KbMotion.panelOf(context), Duration.zero);
                      expect(KbMotion.shouldAnimateAmbient(context), isFalse);
                      expect(KbMotion.overlayInEffects(context), isEmpty);

                      return Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: <Widget>[
                          SettingsGroup(
                            title: '通用设置',
                            footer: '仅应用于当前设备',
                            children: <Widget>[
                              SettingsRow(
                                title: '快捷键',
                                description: '全局唤起命令面板',
                                trailing: const KbKbd.combo(<String>['⌘', 'K']),
                                onTap: () => rowTapped = true,
                              ),
                              const SettingsRow(
                                title: '运行状态',
                                trailing: KbStatusPill(
                                  label: '运行中',
                                  tone: KbStatusTone.success,
                                  breathing: true,
                                ),
                                expandedChild: Text('展开详情表单'),
                              ),
                            ],
                          ),
                          const KbSkeleton(
                            enabled: true,
                            child: SizedBox(
                              height: 36,
                              child: Text('加载中的文档标题'),
                            ),
                          ),
                          const KbEmptyState(
                            icon: LucideIcons.fileText,
                            title: '暂无文档',
                            description: '点击右上角按钮开始写作',
                          ),
                        ],
                      );
                    },
                  ),
                ),
              ),
            ),
          ),
        );

        // Must settle without timing out because ambient animations are disabled.
        await tester.pumpAndSettle();

        expect(find.text('通用设置'), findsOneWidget);
        expect(find.text('仅应用于当前设备'), findsOneWidget);
        expect(find.text('⌘'), findsOneWidget);
        expect(find.text('K'), findsOneWidget);
        expect(find.text('运行中'), findsOneWidget);
        expect(find.text('展开详情表单'), findsOneWidget);
        expect(find.text('暂无文档'), findsOneWidget);

        await tester.tap(find.text('快捷键'));
        await tester.pump();
        expect(rowTapped, isTrue);
      },
    );

    testWidgets(
      'KbBreathingDot toggles breathing true -> false -> true with ambient animations enabled without ticker errors',
      (tester) async {
        KbMotion.disableContinuousAnimations = false;
        final breathing = ValueNotifier<bool>(true);
        addTearDown(breathing.dispose);

        await tester.pumpWidget(
          MaterialApp(
            theme: workspaceTheme(Brightness.light),
            home: Scaffold(
              body: ValueListenableBuilder<bool>(
                valueListenable: breathing,
                builder: (context, isBreathing, _) {
                  return KbStatusPill(
                    label: isBreathing ? '运行中' : '已完成',
                    tone: KbStatusTone.success,
                    showDot: true,
                    breathing: isBreathing,
                  );
                },
              ),
            ),
          ),
        );

        await tester.pump(const Duration(milliseconds: 200));
        expect(find.text('运行中'), findsOneWidget);
        expect(tester.takeException(), isNull);

        // Stop breathing -> must settle with zero running tickers.
        breathing.value = false;
        await tester.pumpAndSettle();
        expect(find.text('已完成'), findsOneWidget);
        expect(tester.takeException(), isNull);

        // Restart breathing -> must NOT throw multiple-tickers assertion.
        breathing.value = true;
        await tester.pump(const Duration(milliseconds: 200));
        expect(find.text('运行中'), findsOneWidget);
        expect(tester.takeException(), isNull);

        // Stop breathing again and verify clean settle + disposal.
        breathing.value = false;
        await tester.pumpAndSettle();
        expect(tester.takeException(), isNull);
      },
    );
  });
}
