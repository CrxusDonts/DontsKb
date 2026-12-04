import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:dontskb_client/platform/editor_asset_transfers.dart';
import 'package:dontskb_client/platform/editor_view.dart';
import 'package:dontskb_client/data/api_client.dart';
import 'package:dontskb_client/data/session.dart';
import 'package:dontskb_client/data/asset_service.dart';

class TestStore implements SessionStore {
  @override
  Future<void> delete(String origin) async {}
  @override
  Future<String?> read(String origin) async => null;
  @override
  Future<void> write(String origin, String token) async {}
}

class TransferAssets extends Fake implements AssetService {
  final uploads = <String, Completer<Map<String, dynamic>>>{};

  @override
  Future<Map<String, dynamic>> upload({
    required String filename,
    required String mimeType,
    required Uint8List bytes,
    required String kind,
    String? operationId,
  }) => (uploads[filename] = Completer()).future;
}

void main() {
  test('clipboard identity is removed during reauthentication', () {
    final session = SessionController(
      origin: Uri.parse('https://kb.example'),
      store: TestStore(),
    );
    session.account = const Account(id: 'owner', username: 'name');
    expect(editorClipboardScope(session), {
      'workspaceId': 'owner',
      'origin': 'https://kb.example',
    });
    session.reauthenticationRequired = true;
    expect(editorClipboardScope(session), isEmpty);
    session.dispose();
  });
  test('clipboard image is bounded, content checked and filename stripped', () {
    final bytes = Uint8List.fromList(
      base64Decode(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=',
      ),
    );
    final image = decodeEditorTransfer({
      'bytes': base64Encode(bytes),
      'mimeType': 'image/png',
      'filename': '../../image.png',
    }, EditorFileKind.image);
    expect(image.filename, 'image.png');
    expect(image.bytes, bytes);
    expect(image.mimeType, 'image/png');
    expect(
      () => decodeEditorTransfer({
        'bytes': base64Encode(bytes),
        'mimeType': 'image/jpeg',
        'filename': 'x',
      }, EditorFileKind.image),
      throwsFormatException,
    );
    expect(
      () => decodeEditorTransfer({
        'bytes': 'a' * (8 * 1024 * 1024 + 8),
        'mimeType': 'image/png',
        'filename': 'x',
      }, EditorFileKind.image),
      throwsFormatException,
    );
  });
  test('attachments and AVIF retain the expected media kind', () {
    final pdf = Uint8List.fromList(ascii.encode('%PDF-1.4'));
    final file = editorFileInput(pdf, '/tmp/report.pdf', EditorFileKind.auto);
    expect(file.filename, 'report.pdf');
    expect(file.mimeType, 'application/pdf');
    expect(file.image, isFalse);

    final avif = Uint8List.fromList([
      0,
      0,
      0,
      20,
      ...ascii.encode('ftypmif1'),
      0,
      0,
      0,
      0,
      ...ascii.encode('avif'),
    ]);
    final image = editorFileInput(avif, 'picture', EditorFileKind.auto);
    expect(image.mimeType, 'image/avif');
    expect(image.image, isTrue);
    expect(
      editorFileInput(avif, 'picture.avif', EditorFileKind.attachment).image,
      isFalse,
    );
  });
  test(
    'parallel uploads wait for insertion and ignore an old account',
    () async {
      final service = TransferAssets();
      final outbound = <Map<String, Object?>>[];
      var scope = Object();
      final transfers = EditorAssetTransfers(
        assets: () => service,
        currentScope: () => scope,
        canStart: () => true,
        pickFile: (_) async => null,
        send: (event) async => outbound.add(event),
        notice: fail,
        onChanged: () {},
      );
      addTearDown(transfers.clear);

      Future<void> begin(int id) => transfers.event({
        'type': 'assetTransferStart',
        'requestId': id,
        'kind': 'auto',
        'source': 'drop',
      });
      Future<void> upload(int id, String name) => transfers.event({
        'type': 'assetTransferData',
        'requestId': id,
        'filename': name,
        'mimeType': 'application/pdf',
        'bytes': base64Encode(ascii.encode('%PDF-1.4')),
      });

      await begin(1);
      await begin(2);
      final first = upload(1, 'first.pdf');
      final second = upload(2, 'second.pdf');
      await Future<void>.delayed(Duration.zero);
      service.uploads['second.pdf']!.complete({'id': 'second'});
      await second;
      expect(transfers.pending, isTrue);
      expect(outbound.last['type'], 'insertTransferredAsset');
      expect(outbound.last['requestId'], 2);
      await transfers.event({'type': 'assetTransferInserted', 'requestId': 2});
      expect(transfers.pending, isTrue);

      scope = Object();
      transfers.cancelStale();
      service.uploads['first.pdf']!.complete({'id': 'first'});
      await first;
      expect(transfers.pending, isFalse);
      expect(outbound.last['type'], 'cancelAssetTransfer');
      expect(outbound.last['requestId'], 1);
    },
  );
  test('link picker uses global search for non-empty queries', () async {
    final calls = <Map<String, Object?>>[];
    final api = _LinkSearchApi(calls);
    final recent = await findEditorLinkDocuments(api, '  ');
    expect(recent, [
      {'documentId': 'recent-1', 'label': '最近文档'},
    ]);
    final matched = await findEditorLinkDocuments(api, '关键词');
    expect(matched, [
      {'documentId': 'hit-1', 'label': '命中文档'},
      {'documentId': 'hit-2', 'label': '无标题'},
    ]);
    expect(calls, [
      {
        'path': '/api/v1/documents',
        'query': {'limit': 12},
      },
      {
        'path': '/api/v1/search',
        'query': {'q': '关键词', 'scope': 'documents', 'limit': 12},
      },
    ]);
  });
}

class _LinkSearchApi extends ApiClient {
  _LinkSearchApi(this.calls) : super(origin: Uri.parse('https://kb.example'));

  final List<Map<String, Object?>> calls;

  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    calls.add({'path': path, 'query': query});
    if (path == '/api/v1/documents') {
      return [
        {'id': 'recent-1', 'title': '最近文档'},
      ];
    }
    if (path == '/api/v1/search') {
      return {
        'items': [
          {'type': 'document', 'documentId': 'hit-1', 'title': '命中文档'},
          {'type': 'capture', 'captureId': 'cap-1', 'title': '忽略收集'},
          {'type': 'document', 'documentId': 'hit-2', 'title': ''},
        ],
        'nextCursor': null,
      };
    }
    throw StateError(path);
  }
}
