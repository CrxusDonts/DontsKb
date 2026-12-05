import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:crypto/crypto.dart';
import 'package:desktop_drop/desktop_drop.dart';
import 'package:dio/dio.dart';
import 'package:dontskb_client/app/workspace_theme.dart';
import 'package:dontskb_client/data/api_client.dart';
import 'package:dontskb_client/data/asset_service.dart';
import 'package:dontskb_client/features/blog/blog_cover_input.dart';
import 'package:dontskb_client/features/blog/blog_post_cover.dart';
import 'package:dontskb_client/features/blog/blog_screen.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';

import 'blog_screen_test.dart' show BlogFixtureApi;

final _png = base64Decode(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGM4ISL5HwAEkgH18UHs7wAAAABJRU5ErkJggg==',
);
final _picture = find.byKey(const ValueKey('blog-cover-image'));
final _region = find.byKey(const ValueKey('blog-cover-area'));

class _CoverApi extends BlogFixtureApi {
  String? cover = 'original';
  bool loseReceipt = false;
  Completer<void>? uploadGate;
  final uploads = <Map>[];
  final reads = <String>[];

  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    final result = await super.get(
      path,
      query: query,
      cancelToken: cancelToken,
    );
    if (path == '/api/v1/publishing/sources/doc') {
      ((result as Map)['post']['metadata'] as Map)['coverAssetId'] = cover;
    }
    return result;
  }

  @override
  Future<Uint8List> getBytesBounded(
    String path,
    int maxBytes, {
    CancelToken? cancelToken,
  }) async {
    expect(maxBytes, AssetService.maxDownloadBytes);
    reads.add(path);
    return _png;
  }

  @override
  Future<Object?> post(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    if (path != '/api/v1/assets/uploads') {
      return super.post(
        path,
        data: data,
        query: query,
        cancelToken: cancelToken,
      );
    }
    final input = data as Map;
    uploads.add(input);
    if (uploadGate case final gate?) await gate.future;
    if (loseReceipt && uploads.length == 1) {
      throw const ApiException(message: '回执丢失');
    }
    return <String, dynamic>{
      'status': 'completed',
      'asset': <String, dynamic>{
        'id': 'replacement',
        'fileName': input['fileName'],
        'size': input['size'],
        'sha256': input['sha256'],
      },
    };
  }
}

Widget _page(_CoverApi api, {String id = 'doc'}) => MaterialApp(
  home: Scaffold(
    body: BlogScreen(api: api, documentId: id),
  ),
);

Future<void> _drop(
  WidgetTester tester,
  List<DropItem> files, {
  bool waitForUpload = true,
}) async {
  final target = find.byType(DropTarget);
  await tester.ensureVisible(target);
  tester.widget<DropTarget>(target).onDragDone!(
    DropDoneDetails(
      files: files,
      localPosition: Offset.zero,
      globalPosition: Offset.zero,
    ),
  );
  if (waitForUpload) {
    await tester.pumpAndSettle();
  } else {
    await tester.pump();
  }
}

void main() {
  final binding = TestWidgetsFlutterBinding.ensureInitialized();
  test('system picker preserves the selected file and cancellation yields no upload', () async {
    final directory = await Directory.systemTemp.createTemp(
      'blog-cover-picker-',
    );
    addTearDown(() => directory.delete(recursive: true));
    final file = await File('${directory.path}/picked.png').writeAsBytes(_png);
    const picker = MethodChannel('plugins.flutter.io/file_selector');
    var cancel = true;
    binding.defaultBinaryMessenger.setMockMethodCallHandler(picker, (
      call,
    ) async {
      expect(call.method, 'openFile');
      final types =
          (call.arguments['acceptedTypeGroups'] as List).single as Map;
      expect(
        types['extensions'],
        containsAll(['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif']),
      );
      return cancel ? null : [file.path];
    });
    addTearDown(
      () =>
          binding.defaultBinaryMessenger.setMockMethodCallHandler(picker, null),
    );
    expect(await pickBlogCover(), isNull);
    cancel = false;
    final upload = (await pickBlogCover())!;
    expect(upload.name, 'picked.png');
    expect(upload.bytes, orderedEquals(_png));
    expect(upload.mime, 'image/png');
  });
  final desktop = TargetPlatformVariant.only(TargetPlatform.macOS);
  testWidgets(
    'an existing private cover is displayed and removing it clears only the draft',
    (tester) async {
      final api = _CoverApi();
      await tester.pumpWidget(_page(api));
      await tester.pumpAndSettle();
      expect(api.reads, ['/api/v1/assets/original/content']);
      expect(_picture, findsOneWidget);
      expect(find.text('此设备无法预览这张图片。'), findsNothing);
      final remove = find.text('移除封面');
      await tester.ensureVisible(remove);
      await tester.tap(remove);
      await tester.pumpAndSettle();
      expect(_picture, findsNothing);
      expect(api.saved, isNull);
      await tester.tap(find.text('保存资料'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('确认'));
      await tester.pumpAndSettle();
      expect(api.saved!['metadata']['coverAssetId'], isNull);
    },
    variant: desktop,
  );

  testWidgets(
    'invalid and multiple drops keep the old cover, retries preserve input bytes and operation ID',
    (tester) async {
      final api = _CoverApi()..loseReceipt = true;
      await tester.pumpWidget(_page(api));
      await tester.pumpAndSettle();
      final file = DropItemFile.fromData(_png, path: '封面.png');
      await _drop(tester, [file, file]);
      expect(api.uploads, isEmpty);
      expect(find.textContaining('一张'), findsWidgets);
      await _drop(tester, [
        DropItemFile.fromData(Uint8List.fromList([1, 2, 3]), path: '伪造.png'),
      ]);
      expect(api.uploads, isEmpty);
      expect(find.textContaining('有效的'), findsOneWidget);
      await _drop(tester, [
        DropItemFile.fromData(
          Uint8List(AssetService.maxUploadBytes + 1),
          path: '太大.png',
        ),
      ]);
      expect(api.uploads, isEmpty);
      expect(find.textContaining('6 MiB'), findsWidgets);
      await _drop(tester, [file]);
      expect(api.uploads.single['fileName'], '封面.png');
      expect(api.uploads.single['sha256'], sha256.convert(_png).toString());
      expect(_picture, findsOneWidget);
      await tester.ensureVisible(find.text('重试上传'));
      await tester.tap(find.text('重试上传'));
      await tester.pumpAndSettle();
      expect(api.uploads, hasLength(2));
      expect(api.uploads.last, api.uploads.first);
      expect(api.reads, hasLength(1));
      await tester.tap(find.text('保存资料'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('确认'));
      await tester.pumpAndSettle();
      expect(api.saved!['metadata']['coverAssetId'], 'replacement');
    },
    variant: desktop,
  );

  testWidgets(
    'abandoning an uncertain replacement leaves the original cover usable for saving',
    (tester) async {
      final api = _CoverApi()..loseReceipt = true;
      await tester.pumpWidget(_page(api));
      await tester.pumpAndSettle();
      await _drop(tester, [
        DropItemFile.fromData(_png, path: 'replacement.png'),
      ]);
      final abandon = find.text('保留原封面');
      await tester.ensureVisible(abandon);
      await tester.tap(abandon);
      await tester.pumpAndSettle();
      expect(find.text('重试上传'), findsNothing);
      expect(_picture, findsOneWidget);
      await tester.tap(find.text('保存资料'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('确认'));
      await tester.pumpAndSettle();
      expect(api.saved!['metadata']['coverAssetId'], 'original');
      expect(api.uploads, hasLength(1));
    },
    variant: desktop,
  );

  testWidgets('a late upload cannot attach a cover to the next article', (
    tester,
  ) async {
    final api = _CoverApi()
      ..cover = null
      ..uploadGate = Completer<void>();
    await tester.pumpWidget(_page(api));
    await tester.pumpAndSettle();
    await _drop(tester, [
      DropItemFile.fromData(_png, path: 'pending.png'),
    ], waitForUpload: false);
    expect(api.uploads, hasLength(1));
    await tester.pumpWidget(_page(api, id: 'second'));
    await tester.pumpAndSettle();
    api.uploadGate!.complete();
    await tester.pumpAndSettle();
    expect(_picture, findsNothing);
    expect(find.text('未保存文章修改'), findsNothing);
    expect(find.text('选择图片'), findsOneWidget);
  }, variant: desktop);

  testWidgets(
    'cover keyboard paste uses the original clipboard file and stays within a narrow viewport',
    (tester) async {
      tester.view.devicePixelRatio = 1;
      tester.view.physicalSize = const Size(390, 780);
      addTearDown(tester.view.reset);
      final api = _CoverApi()..cover = null;
      const channel = MethodChannel('dontskb/pasteboard');
      final messenger = tester.binding.defaultBinaryMessenger;
      messenger.setMockMethodCallHandler(
        channel,
        (call) async => {'filename': '剪贴板.png', 'bytes': _png},
      );
      addTearDown(() => messenger.setMockMethodCallHandler(channel, null));
      await tester.pumpWidget(_page(api));
      await tester.pumpAndSettle();
      await tester.ensureVisible(_region);
      await tester.tap(_region);
      await tester.pump();
      final modifier = Platform.isMacOS
          ? LogicalKeyboardKey.metaLeft
          : LogicalKeyboardKey.controlLeft;
      await tester.sendKeyDownEvent(modifier);
      await tester.sendKeyEvent(LogicalKeyboardKey.keyV);
      await tester.sendKeyUpEvent(modifier);
      await tester.pumpAndSettle();
      expect(api.uploads.single['fileName'], '剪贴板.png');
      expect(api.uploads.single['sha256'], sha256.convert(_png).toString());
      expect(_picture, findsOneWidget);
      expect(tester.takeException(), isNull);
    },
    variant: desktop,
  );
  testWidgets(
    'mobile paste button imports a clipboard file with no desktop drop target',
    (tester) async {
      final api = _CoverApi()..cover = null;
      const channel = MethodChannel('dontskb/pasteboard');
      final messenger = tester.binding.defaultBinaryMessenger;
      messenger.setMockMethodCallHandler(channel, (call) async {
        expect(call.method, 'readCoverFile');
        return {'filename': '手机图片.png', 'bytes': _png};
      });
      addTearDown(() => messenger.setMockMethodCallHandler(channel, null));
      await tester.pumpWidget(_page(api));
      await tester.pumpAndSettle();
      expect(find.byType(DropTarget), findsNothing);
      final paste = find.text('粘贴图片');
      await tester.ensureVisible(paste);
      await tester.tap(paste);
      await tester.pumpAndSettle();
      expect(api.uploads.single['fileName'], '手机图片.png');
      expect(_picture, findsOneWidget);
    },
    variant: TargetPlatformVariant.only(TargetPlatform.android),
  );

  testWidgets(
    'pasting a Finder path reads its original bytes and cancellation keeps the cover',
    (tester) async {
      final api = _CoverApi();
      final messenger = tester.binding.defaultBinaryMessenger;
      const native = MethodChannel('dontskb/pasteboard');
      const file = 'file:///Users/author/Pictures/note.png';
      var cancelled = true;
      messenger.setMockMethodCallHandler(
        SystemChannels.platform,
        (call) async =>
            call.method == 'Clipboard.getData' ? {'text': file} : null,
      );
      messenger.setMockMethodCallHandler(native, (call) async {
        if (call.method == 'readCoverFile') return null;
        expect(call.method, 'readCoverFileAtPath');
        expect(call.arguments, file);
        return cancelled ? null : {'filename': 'note.png', 'bytes': _png};
      });
      addTearDown(() {
        messenger.setMockMethodCallHandler(native, null);
        messenger.setMockMethodCallHandler(SystemChannels.platform, null);
      });
      await tester.pumpWidget(_page(api));
      await tester.pumpAndSettle();
      final paste = find.text('粘贴图片');
      await tester.ensureVisible(paste);
      await tester.tap(paste);
      await tester.pumpAndSettle();
      expect(api.uploads, isEmpty);
      expect(_picture, findsOneWidget);
      cancelled = false;
      await tester.tap(paste);
      await tester.pumpAndSettle();
      expect(api.uploads.single['fileName'], 'note.png');
    },
    skip: !Platform.isMacOS,
    variant: desktop,
  );

  testWidgets(
    'BlogPostCover hits account-scoped cache synchronously on reopen with gaplessPlayback',
    (tester) async {
      final api = _CoverApi();
      Widget buildCover() => MaterialApp(
        home: Scaffold(
          body: Builder(
            builder: (context) => ensureKbShadTheme(
              context,
              child: SingleChildScrollView(
                child: BlogPostCover(
                  api: api,
                  assetId: 'original',
                  localBytes: null,
                  editable: true,
                  busy: false,
                  error: null,
                  onImport: (_) {},
                  onRetry: null,
                  onDiscardUpload: () {},
                  onRemove: () {},
                ),
              ),
            ),
          ),
        ),
      );

      await tester.pumpWidget(buildCover());
      await tester.pumpAndSettle();
      expect(api.reads, ['/api/v1/assets/original/content']);
      expect(_picture, findsOneWidget);
      expect(tester.widget<Image>(_picture).gaplessPlayback, isTrue);

      // Unmount and remount with same api -> synchronous frame-1 render, zero spinner, zero second read!
      await tester.pumpWidget(const SizedBox.shrink());
      await tester.pumpWidget(buildCover());
      expect(_picture, findsOneWidget);
      expect(find.bySemanticsLabel('正在读取封面'), findsNothing);
      expect(api.reads, hasLength(1));
    },
    variant: desktop,
  );
}
