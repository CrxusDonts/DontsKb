import 'package:uuid/uuid.dart';

import 'blog_api.dart';
import 'blog_preview.dart';

sealed class BlogPublicationOperation {
  BlogPublicationOperation() : operationId = const Uuid().v4();

  final String operationId;
}

final class BlogPublish extends BlogPublicationOperation {
  BlogPublish({required this.previewId, required this.isSite});

  final String previewId;
  final bool isSite;

  Future<Map<String, dynamic>> submit(BlogApi api) =>
      api.publish(previewId, operationId);
}

final class BlogWithdrawSite extends BlogPublicationOperation {
  BlogWithdrawSite(this.revision);

  final int revision;

  Future<void> submit(BlogApi api) => api.withdrawSite(revision, operationId);
}

final class BlogWithdrawPost extends BlogPublicationOperation {
  BlogWithdrawPost(this.postId, this.revision);

  final String postId;
  final int revision;

  Future<Map<String, dynamic>> submit(BlogApi api) =>
      api.withdraw(postId, revision, operationId);
}

typedef BlogPublicationPreview = ({
  String id,
  bool isSite,
  PreparedBlogPreview rendered,
  String warnings,
});

Future<BlogPublicationPreview> prepareBlogPublicationPreview(
  BlogApi request,
  Map<String, dynamic> preview, {
  required bool isSite,
  required Map<String, dynamic>? site,
  required Map<String, dynamic>? post,
}) async {
  final snapshot = preview['preview'] as Map;
  final projection = snapshot['projection'] as Map;
  final warnings = (projection['warnings'] as List)
      .map(
        (warning) => switch (warning) {
          'private_link_as_text' => '私有链接将作为文字公开',
          'resource_not_public' => '部分私有资源不会公开',
          'html_download_only' => 'HTML 仅作为下载文件提供',
          'html_external_resources_blocked' =>
            '部分 HTML 作品引用了外部资源。请将所需脚本、样式或图片嵌入作品后再发布。',
          _ => '$warning',
        },
      )
      .join('\n');
  final key = (site?['draft'] as Map?)?['siteKey'];
  final publicKey = site?['currentVersionId'] != null && key is String
      ? key
      : null;
  final (prepared, siteName, homepage) = await (
    prepareBlogPreview(request.api, preview),
    publicKey != null && !isSite
        ? request.publishedSiteName(publicKey)
        : Future<String?>.value(null),
    publicKey != null && isSite
        ? request.publishedHomepage(publicKey)
        : Future<List<BlogPreviewPostRow>?>.value(null),
  ).wait;
  final publishedAt = post?['publishedAt'];
  final firstPublishedAt =
      !isSite &&
          snapshot['postId'] == post?['id'] &&
          snapshot['baseRevision'] == post?['revision'] &&
          publishedAt is String
      ? DateTime.tryParse(publishedAt)
      : null;
  return (
    id: snapshot['id'] as String,
    isSite: snapshot['kind'] == 'site',
    rendered: prepared.withPublicContext(
      siteName: siteName,
      firstPublishedAt: firstPublishedAt,
      homepage: homepage,
    ),
    warnings: warnings,
  );
}
