import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:dontskb_client/app/login_screen.dart';
import 'package:dontskb_client/app/workspace_navigation.dart';
import 'package:dontskb_client/app/workspace_shell.dart';
import 'package:dontskb_client/app/workspace_theme.dart';
import 'package:dontskb_client/data/session.dart';
import 'package:dontskb_client/features/agent/rich_blocks/agent_rich_code_block.dart';
import 'package:dontskb_client/features/captures/capture_detail_pane.dart';
import 'package:dontskb_client/features/captures/capture_repository.dart';
import 'package:dontskb_client/ui/core/ui_core.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:gpt_markdown/gpt_markdown.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

class _MemorySessionStore implements SessionStore {
  String? _token;

  @override
  Future<void> delete(String origin) async => _token = null;

  @override
  Future<String?> read(String origin) async => _token;

  @override
  Future<void> write(String origin, String token) async => _token = token;
}

Widget _testApp(Widget home) => buildWorkspaceShadApp(
  themeMode: ThemeMode.light,
  appBuilder: (_) =>
      MaterialApp(theme: workspaceTheme(Brightness.light), home: home),
);

void main() {
  test('KbTokens.dark distinguishes subtle from surface', () {
    expect(KbTokens.dark.subtle, isNot(equals(KbTokens.dark.surface)));
  });

  test('workspaceShadTheme outline hoverBackgroundColor is opaque', () {
    for (final brightness in Brightness.values) {
      final theme = workspaceShadTheme(brightness);
      final hover = theme.outlineButtonTheme.hoverBackgroundColor;
      expect(hover, isNotNull);
      expect(hover!.a, closeTo(1.0, 1e-6), reason: '$brightness');
    }
  });

  testWidgets('LoginScreen shows inline validation error on empty submit', (
    tester,
  ) async {
    final session = SessionController(
      origin: Uri.parse('https://test.invalid'),
      store: _MemorySessionStore(),
      dio: Dio(),
    )..restoring = false;
    addTearDown(session.dispose);

    await tester.pumpWidget(_testApp(LoginScreen(session: session)));
    await tester.pumpAndSettle();

    await tester.tap(find.text('登录'));
    await tester.pump();

    expect(find.text('请输入用户名和密码'), findsOneWidget);
  });

  testWidgets(
    'WorkspaceNavItem selected state uses borderless subtle fill and fg ink',
    (tester) async {
      await tester.pumpWidget(
        _testApp(
          Scaffold(
            body: SizedBox(
              width: 240,
              child: WorkspaceNavItem(
                label: '知识库',
                icon: LucideIcons.bookOpen,
                selected: true,
                onTap: () {},
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      final pillFinder = find.byWidgetPredicate((widget) {
        if (widget is! AnimatedContainer) return false;
        final decoration = widget.decoration;
        return decoration is BoxDecoration &&
            decoration.color == KbTokens.light.subtle &&
            decoration.border == null;
      });
      expect(pillFinder, findsOneWidget);

      final label = tester.widget<Text>(find.text('知识库'));
      expect(label.style?.color, KbTokens.light.fg);
    },
  );

  testWidgets(
    'CaptureDetailPane applies GptMarkdownTheme and localizes backend status',
    (tester) async {
      final titleController = TextEditingController(text: '示例文章');
      final tagController = TextEditingController();
      final entryController = TextEditingController();
      final titleFocus = FocusNode();
      final tagFocus = FocusNode();
      addTearDown(() {
        titleController.dispose();
        tagController.dispose();
        entryController.dispose();
        titleFocus.dispose();
        tagFocus.dispose();
      });

      await tester.pumpWidget(
        _testApp(
          Scaffold(
            body: SizedBox(
              width: 800,
              height: 700,
              child: CaptureDetailPane(
                card: <String, dynamic>{
                  'id': 'cap-1',
                  'captureType': 'link',
                  'displayTitle': '示例文章',
                  'sourceUrl': 'https://example.com/post',
                  'body': '摘录正文',
                  'tags': const <String>[],
                  'entries': const <Map<String, dynamic>>[],
                  'assets': const <Map<String, dynamic>>[],
                  'snapshot': const <String, dynamic>{
                    'status': 'ready',
                    'hasReadableContent': true,
                    'readableMarkdown': '# 标题\n\n正文段落',
                  },
                  'enrichment': const <String, dynamic>{'status': 'pending'},
                },
                busy: false,
                entrySaving: false,
                linkReader: true,
                activeImageId: null,
                titleController: titleController,
                titleFocus: titleFocus,
                titleDirty: false,
                titleProblem: null,
                titleConflict: false,
                titleSaved: false,
                titleSaving: false,
                tagController: tagController,
                tagFocus: tagFocus,
                tagSuggestions: const <CaptureTagSummary>[],
                entryController: entryController,
                loadAsset: (_) async => Uint8List(0),
                onRetryAsset: (_) {},
                onSelectImage: (_) {},
                onToggleLinkReader: (_) {},
                onTitleChanged: () {},
                onCommitTitle: () {},
                onCancelTitleEdit: () {},
                onSaveTitle: () {},
                onReadLatestTitle: () {},
                onOpenLink: (_) {},
                onOpenAgent: () {},
                onPromote: () {},
                onCardAction: (_) {},
                onRefreshSnapshot: () {},
                onReEnrich: () {},
                onAddTag: (_) {},
                onRemoveTag: (_) {},
                onAddEntry: () {},
                onEditEntry: (_) {},
                onDeleteEntry: (_) {},
                onCopyCodeBlock: (_) {},
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.byType(GptMarkdownTheme), findsOneWidget);
      expect(find.byType(GptMarkdown), findsWidgets);
      expect(find.text('网页快照：已就绪'), findsOneWidget);
      expect(find.text('AI 摘要：处理中'), findsOneWidget);
    },
  );

  test('workspaceShadTheme and workspaceTheme enforce Native Glow primary CTA and white-on-danger contrast', () {
    for (final brightness in Brightness.values) {
      final kb = KbTokens.forBrightness(brightness);
      final shad = workspaceShadTheme(brightness);
      final mat = workspaceTheme(brightness);

      expect(shad.primaryButtonTheme.backgroundColor, kb.glow);
      expect(shad.primaryButtonTheme.foregroundColor, const Color(0xFF111113));
      expect(shad.colorScheme.primary, kb.ink);
      expect(shad.colorScheme.destructive, kb.dangerSolid);
      expect(shad.colorScheme.destructiveForeground, const Color(0xFFFFFFFF));
      expect(shad.textTheme.h1Large.fontFamily, KbTokens.defaultFontUi);

      expect(mat.colorScheme.error, kb.dangerSolid);
      expect(mat.colorScheme.onError, const Color(0xFFFFFFFF));
      expect(
        mat.filledButtonTheme.style?.backgroundColor?.resolve(const {}),
        kb.glow,
      );
      expect(
        mat.filledButtonTheme.style?.foregroundColor?.resolve(const {}),
        const Color(0xFF111113),
      );
    }
  });

  testWidgets(
    'Native primitives render atmosphere, WebView-safe reading glass without BackdropFilter, figures, list rows, and floating mobile bar',
    (tester) async {
      var trailingTapped = false;
      await tester.pumpWidget(
        _testApp(
          KbAtmosphereScaffold(
            variant: KbAtmosphereVariant.scenic,
            body: SingleChildScrollView(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: <Widget>[
                  const KbFigure(
                    size: KbFigureSize.hero,
                    value: '14',
                    unit: '天',
                  ),
                  const SizedBox(height: 12),
                  const KbGlassPanel.reading(
                    key: ValueKey('reading-panel'),
                    child: Text('静谧实感阅读面'),
                  ),
                  const SizedBox(height: 12),
                  const KbStatTile(
                    label: '活跃天数',
                    value: '25',
                    unit: '天',
                    note: '近 30 天',
                  ),
                  const SizedBox(height: 12),
                  const KbSingleRowPanel(
                    icon: LucideIcons.sparkles,
                    title: 'Agent 整理助手',
                    subtitle: '3 条新收集可自动归类',
                  ),
                  const SizedBox(height: 12),
                  KbListPanel(
                    title: '最近文档',
                    children: <Widget>[
                      KbListRow(
                        icon: LucideIcons.fileText,
                        title: 'Native 设计语言',
                        subtitle: '编辑中 · 刚刚',
                        trailingText: '1,840 字',
                        isCurrent: true,
                        showChevron: true,
                        onTap: () {},
                      ),
                      const KbListRow(
                        icon: LucideIcons.fileText,
                        title: '离线草稿契约',
                        trailingText: '昨天',
                      ),
                    ],
                  ),
                  const SizedBox(height: 12),
                  const KbStamps(
                    items: <KbStampItem>[
                      KbStampItem(label: '本周字数', value: '6,420'),
                      KbStampItem(label: '活跃文档', value: '8 篇'),
                      KbStampItem(label: '待整理', value: '3 条'),
                    ],
                  ),
                  const SizedBox(height: 16),
                  WorkspaceMobileBottomNav(
                    currentPath: '/captures',
                    captureCount: 3,
                    enableBlur: false,
                    onSelect: (_) {},
                    onSearch: () {},
                    trailingAction: WorkspaceMobileTrailingAction(
                      key: const ValueKey('custom-glow-circle'),
                      icon: LucideIcons.plus,
                      tooltip: '随手记',
                      glow: true,
                      onPressed: () => trailingTapped = true,
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      // Reading panel NEVER places BackdropFilter over WebView hosts.
      expect(
        find.descendant(
          of: find.byKey(const ValueKey('reading-panel')),
          matching: find.byType(BackdropFilter),
        ),
        findsNothing,
      );
      expect(find.byType(KbAtmosphereBackdrop), findsOneWidget);
      expect(find.text('最近文档'), findsOneWidget);
      expect(find.text('6,420'), findsOneWidget);

      final customGlow = find.byKey(const ValueKey('custom-glow-circle'));
      await tester.ensureVisible(customGlow);
      await tester.pumpAndSettle();
      await tester.tap(customGlow);
      await tester.pump();
      expect(trailingTapped, isTrue);

      // High-contrast mode removes BackdropFilter from glass panels cleanly.
      await tester.pumpWidget(
        MediaQuery(
          data: const MediaQueryData(highContrast: true),
          child: _testApp(
            const Scaffold(
              body: KbGlassPanel(
                key: ValueKey('hc-glass-panel'),
                child: Text('高对比实色回退'),
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(
        find.descendant(
          of: find.byKey(const ValueKey('hc-glass-panel')),
          matching: find.byType(BackdropFilter),
        ),
        findsNothing,
      );
    },
  );

  test('workspaceTheme and workspaceShadTheme unify all Native overlay surfaces', () {
    for (final brightness in Brightness.values) {
      final kb = KbTokens.forBrightness(brightness);
      final mat = workspaceTheme(brightness);
      final shad = workspaceShadTheme(brightness);

      // Select & Option themes
      expect(shad.selectTheme.decoration?.color, kb.glassSolid);
      expect(shad.selectTheme.decoration?.border?.radius, kb.borderRadiusFull);
      expect(shad.optionTheme.radius, kb.borderRadiusRibbon);
      expect(shad.optionTheme.hoveredBackgroundColor, kb.well);
      expect(shad.optionTheme.selectedIconColor, kb.amber);

      // Popover, ContextMenu, PopupMenu, MenuAnchor themes (WebView-safe, 26px)
      expect(shad.popoverTheme.decoration?.color, kb.readingSurfaceSolid);
      expect(
        shad.popoverTheme.decoration?.border?.radius,
        kb.borderRadiusPanel,
      );
      expect(shad.contextMenuTheme.selectedBackgroundColor, kb.well);
      expect(shad.contextMenuTheme.decoration?.color, kb.readingSurfaceSolid);
      expect(mat.popupMenuTheme.color, kb.readingSurfaceSolid);
      final popupShape = mat.popupMenuTheme.shape as RoundedRectangleBorder;
      expect(popupShape.borderRadius, kb.borderRadiusPanel);
      final menuBg = mat.menuTheme.style?.backgroundColor?.resolve(
        const <WidgetState>{},
      );
      expect(menuBg, kb.readingSurfaceSolid);

      // Tooltips (Material + Shad both capsule)
      final tooltipDec = mat.tooltipTheme.decoration as BoxDecoration;
      expect(tooltipDec.color, kb.floatBg);
      expect(tooltipDec.borderRadius, kb.borderRadiusFull);
      expect(shad.tooltipTheme.decoration?.color, kb.floatBg);
      expect(shad.tooltipTheme.decoration?.border?.radius, kb.borderRadiusFull);

      // Toasts & SnackBar (floating capsule)
      expect(mat.snackBarTheme.behavior, SnackBarBehavior.floating);
      expect(mat.snackBarTheme.backgroundColor, kb.readingSurfaceSolid);
      final snackShape = mat.snackBarTheme.shape as RoundedRectangleBorder;
      expect(snackShape.borderRadius, kb.borderRadiusFull);
      expect(shad.primaryToastTheme.radius, kb.borderRadiusFull);
      expect(shad.destructiveToastTheme.radius, kb.borderRadiusFull);

      // Dialogs, BottomSheets, Date/Time Pickers (28px readingSurfaceSolid)
      expect(mat.dialogTheme.backgroundColor, kb.readingSurfaceSolid);
      expect(mat.dialogTheme.barrierColor, kb.scrim);
      expect(shad.primaryDialogTheme.removeBorderRadiusWhenTiny, isFalse);
      expect(shad.alertDialogTheme.removeBorderRadiusWhenTiny, isFalse);
      expect(mat.bottomSheetTheme.modalBackgroundColor, kb.readingSurfaceSolid);
      expect(mat.bottomSheetTheme.modalBarrierColor, kb.scrim);
      expect(mat.bottomSheetTheme.dragHandleColor, kb.ink3);
      expect(mat.bottomSheetTheme.dragHandleSize, const Size(36, 5));
      expect(mat.datePickerTheme.backgroundColor, kb.readingSurfaceSolid);
      expect(
        mat.datePickerTheme.dayBackgroundColor?.resolve(const <WidgetState>{
          WidgetState.selected,
        }),
        kb.glow,
      );
      expect(
        mat.datePickerTheme.dayForegroundColor?.resolve(const <WidgetState>{
          WidgetState.selected,
        }),
        kb.onGlow,
      );
      expect(mat.timePickerTheme.backgroundColor, kb.readingSurfaceSolid);
      expect(mat.timePickerTheme.dialHandColor, kb.glow);
    }
  });

  testWidgets(
    'KbSelect, showKbToast, and showKbBottomSheet work cleanly end-to-end',
    (tester) async {
      String? selected = 'a';
      var actionFired = false;

      await tester.pumpWidget(
        buildWorkspaceShadApp(
          themeMode: ThemeMode.light,
          appBuilder: (_) => MaterialApp(
            theme: workspaceTheme(Brightness.light),
            builder: (context, child) => ShadAppBuilder(child: child),
            home: StatefulBuilder(
              builder: (context, setState) => Scaffold(
                body: Center(
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: <Widget>[
                      SizedBox(
                        width: 240,
                        child: KbSelect<String>(
                          key: const ValueKey('test-kb-select'),
                          label: '协议',
                          value: selected,
                          options: const <KbSelectOption<String>>[
                            KbSelectOption<String>(
                              value: 'a',
                              label: 'OpenAI Responses',
                            ),
                            KbSelectOption<String>(
                              value: 'b',
                              label: 'Google Gemini',
                            ),
                          ],
                          onChanged: (next) => setState(() => selected = next),
                        ),
                      ),
                      const SizedBox(height: 12),
                      FilledButton(
                        onPressed: () => showKbToast(
                          context,
                          '已更新配置',
                          tone: KbStatusTone.success,
                          actionLabel: '撤销',
                          onAction: () => actionFired = true,
                        ),
                        child: const Text('触发提示'),
                      ),
                      const SizedBox(height: 12),
                      OutlinedButton(
                        onPressed: () => showKbBottomSheet<void>(
                          context: context,
                          builder: (_) => const Padding(
                            padding: EdgeInsets.all(20),
                            child: Column(
                              mainAxisSize: MainAxisSize.min,
                              children: <Widget>[
                                KbSheetGrabber(),
                                Text('Native 底部抽屉'),
                              ],
                            ),
                          ),
                        ),
                        child: const Text('打开抽屉'),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      // KbSelect opens and updates value without BackdropFilter.
      await tester.tap(find.byKey(const ValueKey('test-kb-select')));
      await tester.pumpAndSettle();
      expect(find.text('Google Gemini'), findsOneWidget);
      await tester.tap(find.text('Google Gemini').last);
      await tester.pumpAndSettle();
      expect(selected, 'b');

      // showKbToast renders inside ShadToaster with Glow action pill.
      await tester.tap(find.text('触发提示'));
      await tester.pumpAndSettle();
      expect(find.text('已更新配置'), findsOneWidget);
      await tester.tap(find.text('撤销'));
      await tester.pumpAndSettle();
      expect(actionFired, isTrue);

      // showKbBottomSheet renders grabber + content.
      await tester.tap(find.text('打开抽屉'));
      await tester.pumpAndSettle();
      expect(find.byType(KbSheetGrabber), findsOneWidget);
      expect(find.text('Native 底部抽屉'), findsOneWidget);
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets(
    'AgentRichCodeBlock and kbGptMarkdownTheme adapt surface and syntax colors between Light and Dark',
    (tester) async {
      for (final brightness in Brightness.values) {
        final kb = KbTokens.forBrightness(brightness);
        final mdTheme = kbGptMarkdownTheme(kb);
        expect(mdTheme.inlineCode.backgroundColor, kb.well);
        expect(mdTheme.inlineCode.color, kb.accentFg);
        expect(mdTheme.styleSheet.codeBlock?.backgroundColor, kb.codeBg);
        expect(mdTheme.styleSheet.codeBlock?.textColor, kb.codeFg);
        expect(mdTheme.styleSheet.codeBlock?.borderColor, kb.hairline);

        final syntaxTheme = nativeCodeSyntaxTheme(kb);
        expect(syntaxTheme.dark, brightness == Brightness.dark);
        expect(syntaxTheme.root.color, kb.codeFg.toARGB32());
        expect(syntaxTheme.root.background, kb.codeBg.toARGB32());

        final mode = brightness == Brightness.dark
            ? ThemeMode.dark
            : ThemeMode.light;
        await tester.pumpWidget(
          buildWorkspaceShadApp(
            themeMode: mode,
            appBuilder: (_) => MaterialApp(
              theme: workspaceTheme(brightness),
              home: const Scaffold(
                body: Padding(
                  padding: EdgeInsets.all(16),
                  child: AgentRichCodeBlock(
                    language: 'typescript',
                    code: 'const count = 42;\nconst label = "Native";',
                  ),
                ),
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();

        final codeSurfaceFinder = find.byWidgetPredicate((widget) {
          if (widget is! Container) return false;
          final decoration = widget.decoration;
          return decoration is BoxDecoration &&
              decoration.color == kb.codeBg &&
              decoration.borderRadius == kb.borderRadiusTile;
        });
        expect(
          codeSurfaceFinder,
          findsOneWidget,
          reason: '$brightness surface',
        );

        final codeHeaderFinder = find.byWidgetPredicate((widget) {
          if (widget is! Container) return false;
          final decoration = widget.decoration;
          return decoration is BoxDecoration && decoration.color == kb.codeHead;
        });
        expect(codeHeaderFinder, findsOneWidget, reason: '$brightness header');

        final richText = tester.widget<SelectableText>(
          find.byType(SelectableText),
        );
        final rootSpan = richText.textSpan;
        expect(rootSpan, isNotNull, reason: '$brightness highlighted span');
        final childColors = rootSpan!.children
            ?.whereType<TextSpan>()
            .map((span) => span.style?.color)
            .whereType<Color>()
            .toSet();
        expect(childColors, contains(kb.codeKeyword), reason: '$brightness kw');
        expect(childColors, contains(kb.codeString), reason: '$brightness str');
        expect(childColors, contains(kb.codeNumber), reason: '$brightness num');
      }
    },
  );
}
