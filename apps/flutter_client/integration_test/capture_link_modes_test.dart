import 'package:dio/dio.dart';
import 'package:dontskb_client/app/dontskb_app.dart';
import 'package:dontskb_client/data/session.dart';
import 'package:dontskb_client/features/captures/capture_markdown.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:gpt_markdown/gpt_markdown.dart';
import 'package:integration_test/integration_test.dart';

import 'support/memory_session_store.dart';

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('macOS capture inbox opens articles and bookmarks separately', (
    tester,
  ) async {
    final fixture = _CaptureFixture();
    final session = SessionController(
      origin: Uri.parse('https://example.test'),
      store: MemorySessionStore(),
      dio: Dio()
        ..interceptors.add(InterceptorsWrapper(onRequest: fixture.reply)),
    );
    addTearDown(session.dispose);
    await tester.runAsync(() => session.signIn('capture-fixture', 'fixture'));
    expect(session.account, isNotNull, reason: session.error);
    await tester.pumpWidget(DontsKbApp(session: session));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('nav-captures')));
    await tester.pumpAndSettle();

    Future<void> open(String title) async {
      await tester.tap(find.text(title).first);
      await tester.pumpAndSettle();
    }

    Future<void> close() async {
      await tester.tap(find.byTooltip('关闭详情'));
      await tester.pumpAndSettle();
    }

    await open('动效目录');
    expect(find.byKey(const ValueKey('capture-bookmark')), findsOneWidget);
    expect(find.text('交互动效与作品索引'), findsWidgets);
    expect(find.text('打开原链接'), findsOneWidget);
    expect(find.byType(GptMarkdown), findsNothing);
    final export = captureExportMarkdown(fixture.cards.first);
    expect(export, contains('网页简介'));
    expect(export, isNot(contains('Shots / Apps / Motion')));
    await tester.tap(find.text('原始输入 / 快照'));
    await tester.pumpAndSettle();
    expect(
      tester.widget<GptMarkdown>(find.byType(GptMarkdown)).data,
      'Shots / Apps / Motion',
    );
    await close();

    await open('项目说明');
    expect(find.text('站内阅读'), findsOneWidget);
    expect(
      tester.widget<GptMarkdown>(find.byType(GptMarkdown)).data,
      contains('安装与运行说明'),
    );
    await close();

    await open('example.test');
    expect(find.byKey(const ValueKey('capture-bookmark')), findsOneWidget);
    expect(find.text('打开原链接'), findsOneWidget);
    expect(find.byType(GptMarkdown), findsNothing);
  });
}

class _CaptureFixture {
  final cards = [
    _link(
      id: 'directory',
      title: '动效目录',
      description: '交互动效与作品索引',
      markdown: 'Shots / Apps / Motion',
    ),
    _link(
      id: 'article',
      title: '项目说明',
      readable: true,
      markdown: '# 安装与运行说明\n\n使用终端安装项目依赖并运行。',
    ),
    _link(id: 'failed', status: 'failed'),
  ];

  void reply(RequestOptions options, RequestInterceptorHandler handler) {
    final path = options.uri.path;
    final data = switch (path) {
      '/api/v1/auth/login' => {
        'token': 'local-fixture-token',
        'tokenType': 'Bearer',
        'user': {'id': 'capture-fixture', 'username': 'capture-fixture'},
      },
      '/api/v1/captures' => {'items': cards, 'nextCursor': null},
      '/api/v1/captures/stats' => {'total': cards.length},
      '/api/v1/captures/tags' => {'items': []},
      _ =>
        cards.where((card) => path.endsWith('/${card['id']}')).firstOrNull ??
            {'items': []},
    };
    handler.resolve(
      Response(
        requestOptions: options,
        statusCode: 200,
        data: {'code': 'success', 'data': data},
      ),
    );
  }

  static Map<String, dynamic> _link({
    required String id,
    String? title,
    String? description,
    String? markdown,
    bool readable = false,
    String status = 'ready',
  }) {
    final url = 'https://example.test/$id';
    return {
      'id': id,
      'kind': 'link',
      'rawText': url,
      'sourceUrl': url,
      'displayTitle': title ?? url,
      'revision': 1,
      'snapshot': {
        'status': status,
        'title': title,
        'description': description,
        'hasReadableContent': readable,
        'readableMarkdown': markdown,
      },
    };
  }
}
