import 'package:dontskb_client/data/api_client.dart';
import 'package:dontskb_client/features/blog/blog_api.dart';
import 'package:dontskb_client/features/blog/blog_publication.dart';
import 'package:dontskb_client/features/blog/blog_publication_flow.dart';
import 'package:flutter_test/flutter_test.dart';

class _PublicationApi extends BlogApi {
  _PublicationApi() : super(ApiClient(origin: Uri.parse('http://localhost')));

  final requests = <(String, String)>[];

  @override
  Future<Map<String, dynamic>> publish(
    String previewId,
    String operationId,
  ) async {
    requests.add((previewId, operationId));
    if (requests.length == 1) throw const ApiException(message: '回执未送达');
    return {'url': '/blog/site/post'};
  }

  @override
  Future<Map<String, dynamic>?> site() async =>
      throw const ApiException(message: '刷新失败');
}

void main() {
  test(
    'confirmed publication cannot be retried after a failed refresh',
    () async {
      final api = _PublicationApi();
      final errors = <String>[];
      final receipts = <Map<String, dynamic>>[];
      final flow = BlogPublicationFlow(
        api: () => api,
        isPublished: (_) => false,
        onPostWithdrawn: (_, _) => fail('Unexpected withdrawal'),
        onSiteRefreshed: (_) => fail('Unexpected refresh'),
        refreshCatalog: () async => fail('Unexpected catalog refresh'),
        refreshPost: () async => fail('Unexpected post refresh'),
        onError: errors.add,
        onPublished: (receipt, {required isSite, required isUpdate}) async {
          receipts.add(receipt);
        },
      );
      addTearDown(flow.dispose);
      final operation = BlogPublish(previewId: 'preview', isSite: false);

      await flow.submit(operation);
      expect(flow.hasPending, isTrue);
      expect(errors.single, startsWith('操作未确认'));

      await flow.retry();
      expect(flow.hasPending, isFalse);
      expect(errors.last, startsWith('操作已完成，但刷新状态失败'));
      expect(receipts.single['url'], '/blog/site/post');

      await flow.retry();
      expect(api.requests, List.filled(2, ('preview', operation.operationId)));
    },
  );
}
