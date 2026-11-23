import 'package:flutter_test/flutter_test.dart';
import 'package:dontskb_client/features/blog/blog_metadata.dart';

void main() {
  test('slug accepts only public route format', () {
    expect(validBlogSlug('hello-123'), isTrue);
    for (final value in ['', '-hello', 'A', '中', 'a--b', 'x' * 101]) {
      expect(validBlogSlug(value), isFalse);
    }
  });
  test(
    'public attachment candidates are distinct document attachment nodes',
    () {
      final result = collectPublishableAttachments({
        'type': 'doc',
        'content': [
          {
            'type': 'attachment',
            'attrs': {'assetId': 'one', 'filename': 'a.pdf'},
          },
          {
            'type': 'blockquote',
            'content': [
              {
                'type': 'attachment',
                'attrs': {'assetId': 'one', 'filename': 'a.pdf'},
              },
              {
                'type': 'attachment',
                'attrs': {'assetId': 'two', 'filename': 'b.pdf'},
              },
            ],
          },
          {
            'type': 'assetImage',
            'attrs': {'assetId': 'image', 'filename': 'x.png'},
          },
        ],
      });
      expect(result.map((e) => e['id']), ['one', 'two']);
    },
  );
  test(
    'unknown draft is accepted only when next revision and content match',
    () {
      final submitted = {
        'title': 'a',
        'tags': [
          {'name': 'x', 'slug': 'x'},
        ],
      };
      expect(
        reconcileBlogDraft(
          baseRevision: 0,
          remoteRevision: 1,
          submitted: submitted,
          remoteValue: {
            'tags': [
              {'slug': 'x', 'name': 'x'},
            ],
            'title': 'a',
          },
        ),
        DraftReconciliation.confirmed,
      );
      expect(
        reconcileBlogDraft(
          baseRevision: 0,
          remoteRevision: 0,
          submitted: submitted,
          remoteValue: null,
        ),
        DraftReconciliation.retry,
      );
      expect(
        reconcileBlogDraft(
          baseRevision: 0,
          remoteRevision: 1,
          submitted: submitted,
          remoteValue: {'title': 'different'},
        ),
        DraftReconciliation.conflict,
      );
      expect(
        reconcileBlogDraft(
          baseRevision: 0,
          remoteRevision: 2,
          submitted: submitted,
          remoteValue: submitted,
        ),
        DraftReconciliation.conflict,
      );
    },
  );
}
