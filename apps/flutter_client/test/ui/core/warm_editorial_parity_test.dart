import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:dontskb_client/app/login_screen.dart';
import 'package:dontskb_client/app/workspace_shell.dart';
import 'package:dontskb_client/app/workspace_theme.dart';
import 'package:dontskb_client/data/session.dart';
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
    'WorkspaceNavItem selected state renders 2px primary accent bar',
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

      final accentFinder = find.byWidgetPredicate((widget) {
        if (widget is! Container) return false;
        final constraints = widget.constraints;
        final decoration = widget.decoration;
        return constraints != null &&
            constraints.minWidth == 2 &&
            constraints.maxWidth == 2 &&
            constraints.minHeight == 18 &&
            constraints.maxHeight == 18 &&
            decoration is BoxDecoration &&
            decoration.color == KbTokens.light.primary;
      });
      expect(accentFinder, findsOneWidget);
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
                showBackButton: true,
                hasPrevious: false,
                hasNext: false,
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
                onClose: () {},
                onPrevious: null,
                onNext: null,
                onCopyMarkdown: () {},
                onToggleLinkReader: (_) {},
                onTitleChanged: () {},
                onCommitTitle: () {},
                onCancelTitleEdit: () {},
                onSaveTitle: () {},
                onReadLatestTitle: () {},
                onOpenLink: (_) {},
                onOpenDocument: (_) {},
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
      expect(find.text('AI 理解：处理中'), findsOneWidget);
    },
  );
}
