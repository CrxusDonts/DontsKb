import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:dio/dio.dart';
import 'package:dontskb_client/app/dontskb_app.dart';
import 'package:dontskb_client/data/api_client.dart';
import 'package:dontskb_client/data/asset_service.dart';
import 'package:dontskb_client/data/session.dart';
import 'package:dontskb_client/features/agent/agent_excerpt.dart';
import 'package:dontskb_client/features/documents/document_session.dart';
import 'package:dontskb_client/features/documents/documents_screen.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';

import 'support/memory_session_store.dart';

const _configPath = String.fromEnvironment('DONTS_TEST_CONFIG');
const _initialTitle = '跨端验收初始文章';
const _webTitle = 'Web 保存的跨端文章';
const _webSecondTitle = 'Web 再次保存的跨端文章';
const _localTitle = 'macOS 冲突窗口中的文章';
const _finalTitle = 'macOS 保存的跨端文章';
const _initialBody = '由 Web 创建的隔离正文。';
const _webAddition = 'Web 保存的第二段。';

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets(
    'Web and macOS share rich text, resolve conflicts and preserve private images',
    (tester) async {
      final config = (await tester.runAsync(() => _read(File(_configPath))))!;
      final origin = Uri.parse(config['origin'] as String);
      expect(origin.scheme, 'http');
      expect(origin.host, '127.0.0.1');
      final exchange = config['exchange'] as String;
      final store = MemorySessionStore();
      final privateImageReads = <String, List<int>>{};
      final dio = Dio(BaseOptions(connectTimeout: const Duration(seconds: 12)));
      final assetPath = RegExp(r'^/api/v1/assets/([^/]+)/content$');
      dio.interceptors.add(
        InterceptorsWrapper(
          onResponse: (response, handler) {
            final request = response.requestOptions;
            final match = assetPath.firstMatch(request.uri.path);
            final body = response.data;
            if (request.method == 'GET' &&
                match != null &&
                response.statusCode == 200 &&
                body is ResponseBody) {
              final assetId = match.group(1)!;
              final received = <int>[];
              body.stream = body.stream.transform(
                StreamTransformer<Uint8List, Uint8List>.fromHandlers(
                  handleData: (chunk, sink) {
                    received.addAll(chunk);
                    sink.add(chunk);
                  },
                  handleDone: (sink) {
                    privateImageReads[assetId] = received;
                    sink.close();
                  },
                ),
              );
            }
            handler.next(response);
          },
        ),
      );
      final account = SessionController(origin: origin, store: store, dio: dio);
      await tester.runAsync(() async {
        await account.signIn(
          config['username'] as String,
          config['password'] as String,
        );
        expect(account.account, isNotNull, reason: account.error);
      });
      await tester.pumpWidget(DontsKbApp(session: account));
      addTearDown(() async {
        await tester.pumpWidget(const SizedBox.shrink());
        await tester.runAsync(() async {
          await account.signOut();
          account.dispose();
          dio.close(force: true);
        });
      });

      Future<Map<String, dynamic>> markFromWeb(String name) async =>
          (await tester.runAsync(
            () => _waitForMarker(File('$exchange/$name.json')),
          ))!;
      Future<void> tellWeb(String name, Map<String, Object?> data) async {
        await tester.runAsync(() async {
          final filename = '$exchange/$name.json';
          await (await File('$filename.tmp').writeAsString(jsonEncode(data)))
              .rename(filename);
        });
      }

      Future<Map<String, dynamic>> readDoc(String id) async =>
          (await tester.runAsync(() async {
            final raw = await account.api.get('/api/v1/documents/$id');
            return Map<String, dynamic>.from(raw as Map);
          }))!;

      final created = await markFromWeb('web-created');
      final id = created['id'] as String;
      final firstBlock = created['firstBlock'] as String;
      DocumentsScreenState screen() =>
          tester.state<DocumentsScreenState>(find.byType(DocumentsScreen));
      Future<void> setIntegratedTitle(String nextTitle) async {
        expect(
          await tester.runAsync(
            () => screen().editorController.setTitle(nextTitle),
          ),
          isTrue,
        );
        screen().session!.change(title: nextTitle);
        await tester.pump();
      }

      Future<void> openFromSearch(String title) async {
        await tester.tap(find.byKey(const ValueKey('sidebar-search-button')));
        await tester.pumpAndSettle();
        await tester.enterText(
          find.byKey(const ValueKey('command-palette-input')),
          title,
        );
        final result = find.byKey(ValueKey('search-item-document-$id-'));
        await _pumpUntil(
          tester,
          () => result.hitTestable().evaluate().isNotEmpty,
          '搜索结果 $title',
        );
        await tester.tap(result);
        await _pumpUntil(tester, () {
          final current = screen().session;
          return current != null &&
              current.current.title == title &&
              screen().editorController.isOpen;
        }, '打开文章 $title');
        final opened = await tester.runAsync(
          () => screen().editorController.requestDocumentSnapshot(),
        );
        expect(opened?.title, title);
      }

      Future<Map<String, dynamic>> snapshot() async => (await tester.runAsync(
        screen().editorController.requestDocumentSnapshot,
      ))!.content;
      void checkImage(Map editor, Map expected) {
        final images = (editor['content'] as List).whereType<Map>().where(
          (node) => node['type'] == 'assetImage',
        );
        expect(images, hasLength(1));
        final attrs = images.single['attrs'] as Map;
        for (final key in [
          'blockId',
          'assetId',
          'filename',
          'mimeType',
          'size',
          'alt',
          'widthPercent',
          'alignment',
          'blockHeight',
        ]) {
          expect(
            attrs[key],
            expected[key],
            reason: 'Retained image field $key',
          );
        }
      }

      Future<void> waitForNativeImage(Map expected) async {
        final asset = expected['assetId'] as String;
        // Only the production WKWebView image bridge requests these bytes.
        await _pumpUntil(
          tester,
          () => privateImageReads.containsKey(asset),
          '加载私有图片',
        );
        expect(
          privateImageReads[asset],
          orderedEquals(base64Decode(expected['bytes'] as String)),
        );
        checkImage(await snapshot(), expected);
      }

      Future<void> appendMarkdown(String markdown) async {
        final result = await tester.runAsync(
          () => screen().editorController.insertAgentAnswer(
            markdown,
            AgentInsertMode.append,
            null,
          ),
        );
        expect(result, AgentInsertResult.inserted);
      }

      Future<void> waitForConflict() async {
        await _pumpUntil(
          tester,
          () => find.text('查看并解决冲突').evaluate().isNotEmpty,
          'macOS 保存冲突',
        );
        expect(screen().session!.status, SaveStatus.conflict);
      }

      Future<void> openConflict() async {
        await tester.tap(find.text('查看并解决冲突'));
        await _pumpUntil(
          tester,
          () => find.text('保存冲突').evaluate().isNotEmpty,
          '冲突对话框',
        );
        await tester.pumpAndSettle();
      }

      await openFromSearch(_initialTitle);
      expect(screen().session!.revision, created['revision']);
      final initial = await snapshot();
      expect(jsonEncode(initial), contains(_initialBody));
      expect(
        (initial['content'] as List).first['attrs']['blockId'],
        firstBlock,
      );
      final originalImage = created['image'] as Map;
      await waitForNativeImage(originalImage);
      await tellWeb('native-opened', {'revision': created['revision']});

      final webUpdate = await markFromWeb('web-updated');
      await setIntegratedTitle(_localTitle);
      await appendMarkdown('冲突分支的内容');
      await waitForConflict();
      await openConflict();
      expect(find.text('当前窗口的修改'), findsOneWidget);
      expect(find.text('服务器已保存版本'), findsOneWidget);
      await tester.tap(find.text('差异'));
      await tester.pumpAndSettle();
      final conflictDialog = find.byType(Dialog);
      expect(
        find.descendant(of: conflictDialog, matching: find.text(_webTitle)),
        findsOneWidget,
      );
      expect(
        find.descendant(of: conflictDialog, matching: find.text(_localTitle)),
        findsOneWidget,
      );
      expect(
        find.descendant(of: conflictDialog, matching: find.text(_webAddition)),
        findsOneWidget,
      );
      expect(
        find.descendant(of: conflictDialog, matching: find.text('冲突分支的内容')),
        findsOneWidget,
      );
      await tester.tap(find.text('稍后处理'));
      await tester.pumpAndSettle();
      expect(jsonEncode(await snapshot()), contains('冲突分支的内容'));
      await openConflict();
      await tester.tap(find.text('将当前修改另存为新页面'));
      await _pumpUntil(tester, () {
        final session = screen().session;
        return session?.current.title == '$_localTitle 副本' &&
            screen().editorController.isOpen;
      }, '打开已另存的副本');
      final copy = await readDoc(screen().session!.id);
      expect(copy['id'], isNot(id));
      expect(copy['revision'], 1);
      expect(jsonEncode(copy['content']), contains('冲突分支的内容'));
      checkImage(copy['content']['editor'] as Map, originalImage);
      expect(
        (copy['content']['editor']['content'] as List)
            .first['attrs']['blockId'],
        firstBlock,
      );
      final original = await readDoc(id);
      expect(original['revision'], webUpdate['revision']);
      expect(original['title'], _webTitle);
      expect(jsonEncode(original['content']), isNot(contains('冲突分支的内容')));

      await openFromSearch(_webTitle);
      await tellWeb('native-reopened', {'revision': original['revision']});
      final webSecond = await markFromWeb('web-updated-again');
      await setIntegratedTitle('将放弃的窗口标题');
      await waitForConflict();
      await openConflict();
      await tester.tap(find.text('放弃当前修改并使用服务器版本'));
      await _pumpUntil(
        tester,
        () =>
            screen().session?.revision == webSecond['revision'] &&
            screen().editorController.isOpen,
        '重新打开服务器版本',
      );
      await tester.pumpAndSettle();
      final reloaded = await tester.runAsync(
        () => screen().editorController.requestDocumentSnapshot(),
      );
      expect(reloaded?.title, _webSecondTitle);
      expect(
        tester
            .widget<Text>(
              find.byKey(const ValueKey('document-breadcrumb-title')),
            )
            .data,
        _webSecondTitle,
      );
      expect(jsonEncode(await snapshot()), contains(_webAddition));
      final replacementImage = webSecond['image'] as Map;
      expect(replacementImage['assetId'], isNot(originalImage['assetId']));
      expect(replacementImage['blockId'], originalImage['blockId']);
      await waitForNativeImage(replacementImage);
      await tester.runAsync(() async {
        final other = SessionController(
          origin: origin,
          store: MemorySessionStore(),
        );
        try {
          await other.signIn(
            config['otherUsername'] as String,
            config['otherPassword'] as String,
          );
          expect(other.account, isNotNull);
          expect(other.account!.id, isNot(account.account!.id));
          final assets = AssetService(other.api);
          for (final image in [originalImage, replacementImage]) {
            await expectLater(
              assets.read(image['assetId'] as String),
              throwsA(
                isA<ApiException>().having(
                  (error) => error.statusCode,
                  'status',
                  404,
                ),
              ),
            );
          }
        } finally {
          await other.signOut();
          other.dispose();
        }
      });

      expect(
        await tester.runAsync(screen().editorController.focusTitle),
        isTrue,
      );
      await setIntegratedTitle(_finalTitle);
      expect(screen().session!.current.title, _finalTitle);
      expect(
        tester
            .widget<Text>(
              find.byKey(const ValueKey('document-breadcrumb-title')),
            )
            .data,
        _finalTitle,
      );
      expect(
        await tester.runAsync(screen().editorController.focusBody),
        isTrue,
      );
      await appendMarkdown('## macOS 正文标题\n\n保留 **macOS 格式**。');
      await _pumpUntil(
        tester,
        () =>
            screen().session?.status == SaveStatus.saved &&
            screen().session!.confirmed.title == _finalTitle &&
            screen().session!.revision > (webSecond['revision'] as int),
        'macOS 保存新修订',
      );
      final saved = await readDoc(id);
      expect(saved['title'], _finalTitle);
      checkImage(saved['content']['editor'] as Map, replacementImage);
      final text = jsonEncode(saved['content']);
      for (final value in [
        _initialBody,
        _webAddition,
        'macOS 正文标题',
        'macOS 格式',
        'bold',
      ]) {
        expect(text, contains(value));
      }
      await tellWeb('native-saved', {'revision': saved['revision']});
      expect(
        (await markFromWeb('web-verified'))['revision'],
        saved['revision'],
      );
    },
    skip: _configPath.isEmpty,
  );
}

Future<Map<String, dynamic>> _read(File file) async =>
    Map<String, dynamic>.from(jsonDecode(await file.readAsString()) as Map);

Future<Map<String, dynamic>> _waitForMarker(File file) async {
  final deadline = DateTime.now().add(const Duration(seconds: 65));
  final failed = File('${file.parent.path}/web-failed.json');
  while (!await file.exists()) {
    if (await failed.exists()) {
      final failure = await _read(failed);
      throw StateError('Browser failed in ${failure['phase']}.');
    }
    if (DateTime.now().isAfter(deadline)) {
      throw StateError('Timed out waiting for ${file.uri.pathSegments.last}.');
    }
    await Future<void>.delayed(const Duration(milliseconds: 100));
  }
  return _read(file);
}

Future<void> _pumpUntil(
  WidgetTester tester,
  bool Function() done,
  String step,
) async {
  final deadline = DateTime.now().add(const Duration(seconds: 15));
  while (!done() && DateTime.now().isBefore(deadline)) {
    await tester.pump(const Duration(milliseconds: 100));
  }
  expect(done(), isTrue, reason: step);
}
