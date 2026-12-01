import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:dontskb_client/features/blog/blog_drafts.dart';
import 'package:dontskb_client/features/blog/blog_metadata.dart';

void main() {
  test('projects readable article text without exposing asset identifiers or fetching attachments', () {
    final text = blogDocumentText({
      'type': 'doc',
      'content': [
        {
          'type': 'heading',
          'content': [
            {'type': 'text', 'text': '标题'},
          ],
        },
        {
          'type': 'paragraph',
          'content': [
            {'type': 'text', 'text': '段'},
            {'type': 'text', 'text': '落'},
            {
              'type': 'internalLink',
              'attrs': {'label': '相关页面', 'targetDocumentId': 'private-doc'},
            },
          ],
        },
        {
          'type': 'attachment',
          'attrs': {'filename': '报告.pdf', 'assetId': 'secret-asset'},
        },
      ],
    });
    expect(text, '标题\n段落相关页面\n报告.pdf');
  });

  test('long articles include beginning, middle and end without splitting an emoji', () {
    final long =
        '开始${'文' * 4997}😀${'一' * 5000}中间${'二' * 5000}😀${'末' * 4997}结束';
    final snippet = blogModelText(long);
    expect(snippet, startsWith('开始'));
    expect(snippet, contains('中间'));
    expect(snippet, endsWith('结束'));
    expect(snippet.length, lessThanOrEqualTo(blogMetadataTextLimit));
    expect(utf8.decode(utf8.encode(snippet)), snippet);
  });

  test('applies AI fields independently and resolves tag aliases to existing public addresses', () {
    final draft = BlogPostDraft();
    addTearDown(draft.dispose);
    draft.load({'sourceTitle': '原标题'}, [], sourceText: '第一段\n第二段');
    expect(draft.summary.text, '第一段 第二段');
    final original = draft.snapshotMetadataFields();
    draft.summary.text = '我刚写的简介';
    draft.downloadAssetIds.add('chosen-attachment');
    final suggested = BlogMetadataSuggestion.fromJson({
      'title': '建议标题',
      'summary': '建议摘要',
      'slug': 'writing-notes',
      'tags': ['原标签', '写作', '长文'],
    });
    final changed = draft.applyMetadataSuggestion(
      suggested,
      original,
      fixedSlug: false,
      knownTags: [
        {
          'name': '写作',
          'slug': 'writing',
          'names': ['原标签', '写作'],
        },
      ],
    );
    expect(changed, isTrue);
    expect(draft.title.text, '建议标题');
    expect(draft.summary.text, '我刚写的简介');
    expect(draft.slug.text, 'writing-notes-${original.slug.split('-').last}');
    expect(draft.tags.map((tag) => tag['name']), ['写作', '长文']);
    expect(draft.tags.first['slug'], 'writing');
    expect(draft.tags.last['slug'], startsWith('tag-'));
    expect(draft.downloadAssetIds, {'chosen-attachment'});

    final next = draft.snapshotMetadataFields();
    draft.tags.clear();
    draft.slug.text = 'fixed-address';
    draft.applyMetadataSuggestion(suggested, next, fixedSlug: true);
    expect(draft.tags, isEmpty);
    expect(draft.slug.text, 'fixed-address');
  });

  test('an invalid suggestion cannot partially fill the form', () {
    final valid = {
      'title': '建议',
      'summary': '摘要',
      'slug': 'valid',
      'tags': ['写作'],
    };
    for (final invalid in [
      {
        ...valid,
        'tags': ['写作', ' 写作 '],
      },
      {...valid, 'summary': '摘\u0000要'},
      {...valid, 'title': String.fromCharCode(0xd800)},
      {...valid, 'extra': 'unexpected'},
    ]) {
      expect(
        () => BlogMetadataSuggestion.fromJson(invalid),
        throwsFormatException,
      );
    }
    expect(
      () => BlogMetadataSuggestion.fromJson({
        'title': '建议',
        'summary': '摘要',
        'slug': 'invalid slug',
        'tags': [],
      }),
      throwsFormatException,
    );
    expect(
      () => BlogMetadataSuggestion.fromJson({
        'title': '建议',
        'summary': '摘要',
        'slug': 'valid',
        'tags': [null],
      }),
      throwsFormatException,
    );
  });
  test(
    'a new article can proceed with its own public address before AI responds',
    () {
      final draft = BlogPostDraft();
      addTearDown(draft.dispose);
      draft.load({'sourceTitle': '中文文章', 'sourceDocumentId': 'private-id'}, []);
      expect(draft.validationError, isNull);
      expect(draft.slug.text, matches(RegExp(r'^article-[a-f0-9]{32}$')));
      final firstSlug = draft.slug.text;
      draft.load({'sourceTitle': '中文文章'}, []);
      expect(draft.slug.text, isNot(firstSlug));
    },
  );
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
