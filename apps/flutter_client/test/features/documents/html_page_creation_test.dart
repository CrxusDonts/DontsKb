import 'package:dio/dio.dart';
import 'package:dontskb_client/data/api_client.dart';
import 'package:dontskb_client/features/documents/html_page_creation.dart';
import 'package:flutter_test/flutter_test.dart';

class _Api extends ApiClient {
  _Api() : super(origin: Uri.parse('https://example.test'));
  final writes = <Object?>[];
  @override
  Future<Object?> post(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    expect(path, '/api/v1/documents');
    writes.add(data);
    if (writes.length == 1) throw const ApiException(message: 'offline');
    return {'id': 'created'};
  }
}

void main() {
  test('unknown result retries identical create and does not accept changed content', () async {
    final api = _Api();
    final creation = HtmlPageCreation(
      api: api,
      operationId: 'op',
      parentId: 'parent',
      sameScope: () => true,
    );
    final attrs = <String, dynamic>{
      'assetId': 'asset',
      'height': 400,
      'title': ' 标题 ',
    };
    await expectLater(creation.submit(attrs), throwsA(isA<ApiException>()));
    await expectLater(
      creation.submit({...attrs, 'assetId': 'other'}),
      throwsStateError,
    );
    expect(await creation.submit(attrs), 'created');
    expect(api.writes.length, 2);
    expect(api.writes[0], api.writes[1]);
    expect(api.writes.first, {
      'operationId': 'op',
      'title': '标题',
      'parentId': 'parent',
      'content': {
        'schemaVersion': 4,
        'editor': {
          'type': 'doc',
          'content': [
            {
              'type': 'htmlEmbed',
              'attrs': {
                'assetId': 'asset',
                'height': 400,
                'title': ' 标题 ',
                'blockId': 'op',
              },
            },
          ],
        },
      },
    });
    expect(await creation.submit(attrs), 'created');
    expect(api.writes.length, 2);
  });
  test('scope changes prevent a write', () async {
    final api = _Api();
    final creation = HtmlPageCreation(
      api: api,
      operationId: 'op',
      sameScope: () => false,
    );
    await expectLater(creation.submit({'assetId': 'a'}), throwsStateError);
    expect(api.writes, isEmpty);
  });
}
