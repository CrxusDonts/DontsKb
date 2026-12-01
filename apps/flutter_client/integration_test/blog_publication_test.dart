import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:desktop_drop/desktop_drop.dart';
import 'package:dontskb_client/app/dontskb_app.dart';
import 'package:dontskb_client/data/api_client.dart';
import 'package:dontskb_client/data/asset_service.dart';
import 'package:dontskb_client/data/session.dart';
import 'package:dontskb_client/features/blog/blog_api.dart';
import 'package:dontskb_client/features/blog/blog_preview_dialog.dart';
import 'package:dontskb_client/features/documents/document_tree_row.dart';
import 'package:dontskb_client/features/documents/documents_screen.dart';
import 'package:dontskb_client/ui/core/ui_core.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:shadcn_ui/shadcn_ui.dart';
import 'package:uuid/uuid.dart';

import 'support/memory_session_store.dart';

const _siteKey = 'isolated-release';
const _postSlug = 'native-post';
const _siteTitle = '原生博客发布验收站点';
const _postTitle = '原生博客发布验收文章';
const _sitePage = '/blog/$_siteKey';
const _postPage = '$_sitePage/$_postSlug';
const _publicApi = '/api/v1/public/blog/$_siteKey';
const _allowedName = 'public-fixture.txt';
const _privateName = 'private-fixture.txt';

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();
  const configPath = String.fromEnvironment('DONTS_TEST_CONFIG');
  testWidgets('publishes and withdraws a site and article through macOS', (
    tester,
  ) async {
    late final SessionController session;
    late final ApiClient anonymous;
    late final String imageId;
    late final String allowedId;
    late final String privateId;
    late final String articleId;
    late final String avatarUrl;
    late final String bodyImageUrl;
    late final String downloadUrl;
    late final DateTime firstPublishedAt;
    final imageBytes = base64Decode(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGM4ISL5HwAEkgH18UHs7wAAAABJRU5ErkJggg==',
    );
    final allowedBytes = Uint8List.fromList(
      utf8.encode('approved isolated download'),
    );
    final privateBytes = Uint8List.fromList(
      utf8.encode('private isolated download'),
    );
    await tester.runAsync(() async {
      final config = jsonDecode(await File(configPath).readAsString()) as Map;
      final origin = Uri.parse(config['origin'] as String);
      expect(origin.scheme, 'http');
      expect(origin.host, '127.0.0.1');
      session = SessionController(origin: origin, store: MemorySessionStore());
      await session.signIn(
        config['username'] as String,
        config['password'] as String,
      );
      expect(session.account, isNotNull, reason: session.error);
      anonymous = ApiClient(origin: origin);
      final assets = AssetService(session.api);
      Future<String> upload(String name, String mime, Uint8List bytes) async =>
          (await assets.upload(
                filename: name,
                mimeType: mime,
                bytes: bytes,
                kind: mime.startsWith('image/') ? 'image' : 'attachment',
              ))['id']
              as String;
      imageId = await upload('blog-fixture.png', 'image/png', imageBytes);
      allowedId = await upload(_allowedName, 'text/plain', allowedBytes);
      privateId = await upload(_privateName, 'text/plain', privateBytes);
      final blog = BlogApi(session.api);
      await blog.saveSite(0, {
        'siteKey': _siteKey,
        'name': _siteTitle,
        'tagline': '隔离验收',
        'role': '作者',
        'introduction': '原生站点公开简介',
        'avatarAssetId': imageId,
        'links': [],
        'about': _document([_paragraph('站点介绍正文')]),
      });
      final document = await session.api.post(
        '/api/v1/documents',
        data: {
          'operationId': const Uuid().v4(),
          'title': '原生博客发布来源',
          'content': _document([
            _paragraph('原生文章公开正文'),
            _assetNode(
              'assetImage',
              imageId,
              'blog-fixture.png',
              'image/png',
              imageBytes,
            ),
            _assetNode(
              'attachment',
              allowedId,
              _allowedName,
              'text/plain',
              allowedBytes,
            ),
            _assetNode(
              'attachment',
              privateId,
              _privateName,
              'text/plain',
              privateBytes,
            ),
          ]),
        },
      ) as Map;
      articleId = document['id'] as String;
    });

    final http = HttpClient();
    addTearDown(() => http.close(force: true));
    Future<(int, String, Uint8List)> readPublic(String path) async {
      expect(path, startsWith('/'));
      expect(path, isNot(startsWith('//')));
      final url = Uri.parse(anonymous.origin).resolve(path);
      final request = await http.getUrl(url);
      request.followRedirects = false;
      final response = await request.close();
      final body = await response.fold(
        BytesBuilder(),
        (builder, chunk) => builder..add(chunk),
      );
      return (
        response.statusCode,
        response.headers.value('content-disposition') ?? '',
        body.takeBytes(),
      );
    }

    await tester.pumpWidget(DontsKbApp(session: session));
    final sourceRow = find
        .byWidgetPredicate(
          (widget) => widget is DocumentTreeRow && widget.item.id == articleId,
        )
        .hitTestable();
    // Wait for the app's initial library load before leaving its workspace.
    await _wait(tester, sourceRow);
    await tester.pumpAndSettle();
    final openBlog = find.byKey(const ValueKey('nav-blog')).hitTestable();
    await _wait(tester, openBlog);
    await tester.tap(openBlog);
    final siteName = find.byKey(const ValueKey('blog-site-name'));
    await _wait(tester, siteName);
    expect(tester.widget<ShadInput>(siteName).controller!.text, _siteTitle);
    Finder scrollOf(Finder field) => find.ancestor(
      of: field,
      matching: find.byWidgetPredicate(
        (widget) =>
            widget is Scrollable && widget.axisDirection == AxisDirection.down,
      ),
    );
    final siteScroll = scrollOf(find.byKey(const ValueKey('blog-site-name')));
    final articleScroll = scrollOf(
      find.byKey(const ValueKey('blog-post-slug')),
    );
    final catalogScroll = scrollOf(
      find.byKey(const ValueKey('blog-post-search')),
    );
    Finder postRowNamed(String title) => find.descendant(
      of: find.byWidgetPredicate(
        (widget) => widget is SettingsGroup && widget.title == '文章列表',
      ),
      matching: find.text(title),
    );
    Finder inDialog(Finder target) =>
        find.descendant(of: find.byType(ShadDialog), matching: target);
    Future<void> tapAction(String label, Finder scroll) async {
      final button = find.byWidgetPredicate(
        (widget) =>
            widget is ShadButton &&
            widget.enabled &&
            widget.onPressed != null &&
            widget.child is Text &&
            (widget.child as Text).data == label,
      );
      await _wait(tester, button);
      final element = tester.element(button);
      if (Scrollable.maybeOf(element) != null) {
        await tester.scrollUntilVisible(button, 180, scrollable: scroll);
        await Scrollable.ensureVisible(tester.element(button), alignment: .5);
      }
      await _wait(tester, button.hitTestable());
      await tester.tap(button);
    }

    Future<void> preview(
      Finder scroll,
      String label, {
      bool save = false,
    }) async {
      await tapAction(save ? '保存并预览' : '预览并发布', scroll);
      await _wait(tester, inDialog(find.text(label)));
      await _wait(
        tester,
        inDialog(
          find.byWidgetPredicate(
            (widget) =>
                widget is ShadButton &&
                widget.enabled &&
                widget.onPressed != null &&
                widget.child is Text &&
                (widget.child as Text).data == '确认发布',
          ),
        ),
      );
    }

    Map<String, Object> previewContent() => tester
        .widget<BlogPreviewDialog>(find.byType(BlogPreviewDialog))
        .preview
        .content;

    Future<void> closePreview() async {
      await tester.tap(inDialog(find.text('取消')));
      await tester.pumpAndSettle();
    }

    Future<void> publish(String path) async {
      await tester.tap(inDialog(find.text('确认发布')));
      await _wait(tester, inDialog(find.text(anonymous.origin + path)));
      await tester.tap(inDialog(find.text('完成')));
      await tester.pumpAndSettle();
    }

    await preview(siteScroll, '站点发布预览');
    expect(previewContent().containsKey('homepage'), isFalse);
    await closePreview();
    await tester.runAsync(() async {
      expect((await readPublic(_sitePage)).$1, 404);
      expect((await readPublic('/api/v1/assets/$imageId/content')).$1, 401);
    });
    await preview(siteScroll, '站点发布预览');
    await publish(_sitePage);
    await tester.runAsync(() async {
      final page = await readPublic(_sitePage);
      expect(page.$1, 200);
      expect(utf8.decode(page.$3), contains(_siteTitle));
      final site = await anonymous.get('$_publicApi/site') as Map;
      avatarUrl = site['avatar'] as String;
      final avatar = await readPublic(avatarUrl);
      expect(avatar.$1, 200);
      expect(avatar.$3, orderedEquals(imageBytes));
      expect((await readPublic(_postPage)).$1, 404);
    });

    await tester.tap(find.byKey(const ValueKey('nav-documents')).hitTestable());
    await _wait(tester, sourceRow);
    await tester.tap(sourceRow);
    final editor = find.byElementPredicate(
      (element) =>
          element is StatefulElement &&
          element.state is DocumentsScreenState &&
          (element.state as DocumentsScreenState).session?.id == articleId &&
          (element.state as DocumentsScreenState).editorController.isOpen,
    );
    await _wait(tester, editor);
    await tester.tap(find.byTooltip('更多操作'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('发布到博客'));
    final title = find.byKey(const ValueKey('blog-post-title'));
    final slug = find.byKey(const ValueKey('blog-post-slug'));
    await _wait(tester, find.text(_postTitle));
    expect(tester.widget<ShadInput>(title).controller!.text, _postTitle);
    expect(
      tester.widget<ShadInput>(slug).controller!.text,
      startsWith('native-post-'),
    );
    expect(find.text('根据文档整理的原生文章摘要'), findsOneWidget);
    expect(
      tester.widget<ShadInput>(slug).controller!.text,
      isNot(contains(articleId)),
    );
    expect(find.byKey(const ValueKey('blog-post-search')), findsNothing);
    expect(find.byKey(const ValueKey('blog-tab-site')), findsNothing);
    await tester.ensureVisible(slug);
    await tester.enterText(slug, _postSlug);
    final coverRegion = find.byKey(const ValueKey('blog-cover-area'));
    final uploadedCover = find.byKey(const ValueKey('blog-cover-image'));
    late final File coverFile;
    await tester.runAsync(() async {
      final directory = await Directory.systemTemp.createTemp('blog-cover-');
      addTearDown(() => directory.delete(recursive: true));
      coverFile = await File('${directory.path}/native-cover.png')
          .writeAsBytes(imageBytes);
    });
    await tester.scrollUntilVisible(
      coverRegion,
      180,
      scrollable: articleScroll,
    );
    final drop = find.ancestor(
      of: coverRegion,
      matching: find.byType(DropTarget),
    );
    tester.widget<DropTarget>(drop).onDragDone!(
      DropDoneDetails(
        files: [DropItemFile(coverFile.path)],
        globalPosition: Offset.zero,
        localPosition: Offset.zero,
      ),
    );
    await _wait(tester, uploadedCover);
    final allowed = find.byKey(ValueKey('blog-attachment-$allowedId'));
    await tester.scrollUntilVisible(allowed, 180, scrollable: articleScroll);
    await Scrollable.ensureVisible(tester.element(allowed), alignment: .5);
    await tester.pumpAndSettle();
    await _wait(tester, allowed.hitTestable());
    await tester.tap(allowed);
    await tester.pumpAndSettle();
    expect(
      tester
          .widget<ShadCheckbox>(
            find.descendant(
              of: find.byKey(ValueKey('blog-attachment-$privateId')),
              matching: find.byType(ShadCheckbox),
            ),
          )
          .value,
      isFalse,
    );
    await preview(articleScroll, '文章发布预览', save: true);
    expect(previewContent()['siteName'], _siteTitle);
    expect(
      previewContent()['cover'],
      startsWith('dontskb-blog-media://preview/'),
    );
    expect(previewContent().containsKey('firstPublishedAt'), isFalse);
    await publish(_postPage);
    await tester.runAsync(() async {
      final page = await readPublic(_postPage);
      expect(page.$1, 200);
      expect(utf8.decode(page.$3), contains(_postTitle));
      final post = await anonymous.get('$_publicApi/posts/$_postSlug') as Map;
      final publicSummary = post['summary'] as Map;
      final cover = await readPublic(publicSummary['cover'] as String);
      expect(cover.$1, 200);
      expect(cover.$3, orderedEquals(imageBytes));
      firstPublishedAt = DateTime.parse(publicSummary['publishedAt'] as String);
      final html = post['html'] as String;
      expect(html, contains('原生文章公开正文'));
      expect(html, isNot(contains(privateId)));
      bodyImageUrl = RegExp(r'<img[^>]*src="([^"]+)"')
          .firstMatch(html)!
          .group(1)!;
      final downloads = post['downloads'] as List;
      expect(downloads.single['filename'], _allowedName);
      downloadUrl = downloads.single['url'] as String;
      final image = await readPublic(bodyImageUrl);
      expect(image.$1, 200);
      expect(image.$3, orderedEquals(imageBytes));
      final download = await readPublic(downloadUrl);
      expect(download.$1, 200);
      expect(download.$2, startsWith('attachment'));
      expect(download.$3, orderedEquals(allowedBytes));
      for (final id in [imageId, allowedId, privateId]) {
        expect((await readPublic('/api/v1/assets/$id/content')).$1, 401);
      }
    });

    await preview(articleScroll, '文章发布预览');
    final articlePreview = previewContent();
    expect(articlePreview['siteName'], _siteTitle);
    expect(
      DateTime.parse(articlePreview['firstPublishedAt'] as String),
      firstPublishedAt,
    );
    await closePreview();
    await tester.tap(find.text('返回文档'));
    await _wait(tester, editor);
    await tester.tap(openBlog);
    await _wait(tester, find.byKey(const ValueKey('blog-site-name')));
    await tester.pumpAndSettle();
    await preview(siteScroll, '站点发布预览');
    final homepage = previewContent()['homepage'] as List;
    expect(homepage.single, containsPair('title', _postTitle));
    expect(
      DateTime.parse((homepage.single as Map)['publishedAt'] as String),
      firstPublishedAt,
    );
    await closePreview();
    await tester.tap(find.byKey(const ValueKey('blog-tab-posts')));
    await tester.pumpAndSettle();
    final articleRow = postRowNamed(_postTitle).hitTestable();
    await _wait(tester, articleRow);
    await tester.tap(articleRow);
    await _wait(tester, title);
    await _wait(tester, uploadedCover);
    expect(tester.widget<ShadInput>(slug).readOnly, isTrue);
    await tester.tap(find.text('返回文章列表'));
    await _wait(tester, articleRow);

    await tester.runAsync(() async {
      final current =
          await session.api.get('/api/v1/documents/$articleId') as Map;
      await session.api.post(
        '/api/v1/documents/$articleId/trash',
        data: {'baseRevision': current['revision']},
      );
      await expectLater(
        session.api.get('/api/v1/documents/$articleId'),
        throwsA(
          isA<ApiException>().having(
            (error) => error.statusCode,
            'status',
            404,
          ),
        ),
      );
      expect((await readPublic(_postPage)).$1, 200);
    });

    Future<void> selectPostStatus(String status) async {
      final filter = find.byKey(const ValueKey('blog-post-status'));
      await Scrollable.ensureVisible(tester.element(filter), alignment: .5);
      await tester.pumpAndSettle();
      await tester.tap(filter);
      await tester.pumpAndSettle();
      await tester.tap(find.widgetWithText(ShadOption<BlogPostStatus>, status));
      await tester.pumpAndSettle();
    }

    await selectPostStatus('已发布');
    await _wait(tester, postRowNamed(_postTitle));
    await _wait(tester, find.text('打开公开页面'));
    await tapAction('撤回', catalogScroll);
    await _wait(tester, inDialog(find.text('确认')));
    await tester.tap(inDialog(find.text('确认')));
    await _wait(tester, find.text('没有符合当前条件的文章。'));
    await selectPostStatus('已撤回');
    await _wait(tester, postRowNamed(_postTitle));
    expect(find.text('打开公开页面'), findsNothing);
    await tester.runAsync(() async {
      for (final path in [
        _postPage,
        '$_publicApi/posts/$_postSlug',
        bodyImageUrl,
        downloadUrl,
      ]) {
        expect((await readPublic(path)).$1, 404, reason: path);
      }
      expect((await readPublic(_sitePage)).$1, 200);
      expect((await readPublic(avatarUrl)).$1, 200);
    });
    await tester.tap(find.byKey(const ValueKey('blog-tab-site')));
    await tester.pumpAndSettle();
    await tapAction('撤回站点', siteScroll);
    await _wait(tester, inDialog(find.text('确认')));
    await tester.tap(inDialog(find.text('确认')));
    await _wait(tester, find.text('站点未发布'));
    await tester.runAsync(() async {
      for (final path in [_sitePage, '$_publicApi/site', avatarUrl]) {
        expect((await readPublic(path)).$1, 404, reason: path);
      }
    });
  });
}

Map<String, Object> _document(List<Map<String, Object>> nodes) => {
  'schemaVersion': 4,
  'editor': {'type': 'doc', 'content': nodes},
};

Map<String, Object> _paragraph(String text) => {
  'type': 'paragraph',
  'attrs': {'blockId': const Uuid().v4()},
  'content': [
    {'type': 'text', 'text': text},
  ],
};

Map<String, Object> _assetNode(
  String type,
  String id,
  String name,
  String mime,
  Uint8List bytes,
) => {
  'type': type,
  'attrs': {
    'blockId': const Uuid().v4(),
    'assetId': id,
    'filename': name,
    'mimeType': mime,
    'size': bytes.length,
  },
};

Future<void> _wait(WidgetTester tester, Finder target) async {
  final deadline = DateTime.now().add(const Duration(seconds: 10));
  while (target.evaluate().isEmpty && DateTime.now().isBefore(deadline)) {
    await tester.pump(const Duration(milliseconds: 100));
  }
  expect(target, findsOneWidget);
}
