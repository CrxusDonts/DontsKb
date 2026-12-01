import 'dart:convert';
import 'dart:math' as math;
import 'dart:typed_data';

import 'package:html/dom.dart' as dom;
import 'package:html/parser.dart' show parseFragment;
import 'package:uuid/uuid.dart';

import '../../data/api_client.dart';
import 'blog_api.dart';

class BlogPreviewMedia {
  const BlogPreviewMedia({
    required this.key,
    required this.mimeType,
    required this.bytes,
  });
  final String key;
  final String mimeType;
  final Uint8List bytes;
  Map<String, Object> toMessage() => {
    'key': key,
    'mimeType': mimeType,
    'bytes': bytes,
  };
}

class PreparedBlogPreview {
  const PreparedBlogPreview({
    required this.html,
    required this.content,
    required this.media,
    this.artworks = const {},
  });
  final String html;
  final Map<String, Object> content;
  final List<BlogPreviewMedia> media;
  final Map<String, String> artworks;

  Map<String, Object> toMessage() => {
    'html': html,
    'content': content,
    'media': media.map((item) => item.toMessage()).toList(),
    'artworks': artworks,
  };

  PreparedBlogPreview withPublicContext({
    String? siteName,
    DateTime? firstPublishedAt,
    List<BlogPreviewPostRow>? homepage,
  }) => PreparedBlogPreview(
    html: html,
    content: {
      ...content,
      if (content['kind'] == 'post') ...{
        'siteName': ?siteName,
        if (firstPublishedAt != null)
          'firstPublishedAt': firstPublishedAt.toUtc().toIso8601String(),
      },
      if (content['kind'] == 'site' && homepage != null)
        'homepage': [
          for (final post in homepage)
            {
              'title': post.title,
              'publishedAt': post.publishedAt.toUtc().toIso8601String(),
              'pinned': post.pinned,
            },
        ],
    },
    media: media,
    artworks: artworks,
  );
}

final _uuid = RegExp(
  r'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$',
  caseSensitive: false,
);
String? _imageType(Uint8List b) {
  bool starts(List<int> sig) =>
      b.length >= sig.length &&
      List.generate(sig.length, (i) => i).every((i) => b[i] == sig[i]);
  if (starts([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return 'image/png';
  }
  if (starts([0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (starts(ascii.encode('GIF87a')) || starts(ascii.encode('GIF89a'))) {
    return 'image/gif';
  }
  if (b.length >= 12 &&
      ascii.decode(b.sublist(0, 4), allowInvalid: true) == 'RIFF' &&
      ascii.decode(b.sublist(8, 12), allowInvalid: true) == 'WEBP') {
    return 'image/webp';
  }
  if (b.length >= 16 &&
      ascii.decode(b.sublist(4, 8), allowInvalid: true) == 'ftyp') {
    final end = b.length < 64 ? b.length : 64;
    final brands = ascii.decode(b.sublist(8, end), allowInvalid: true);
    if (brands.contains('avif') || brands.contains('avis')) return 'image/avif';
  }
  return null;
}

Future<PreparedBlogPreview> prepareBlogPreview(
  ApiClient api,
  Map<String, dynamic> response,
) async {
  final snapshot = response['preview'];
  if (snapshot is! Map ||
      snapshot['id'] is! String ||
      !_uuid.hasMatch(snapshot['id'] as String) ||
      snapshot['resources'] is! List ||
      response['html'] is! String) {
    throw const FormatException('预览数据无效');
  }
  final id = snapshot['id'] as String;
  final html = response['html'] as String;
  if (utf8.encode(html).length > 8 * 1024 * 1024) {
    throw const FormatException('预览正文过大');
  }
  final resources = <BlogPreviewMedia>[];
  final seen = <String>{};
  final allowedReferences = <String>{};
  var total = 0;
  String? cover;
  String? avatar;
  for (final raw in snapshot['resources'] as List) {
    if (raw is! Map) throw const FormatException('预览资源无效');
    final role = raw['role'];
    final key = raw['key'];
    if (key is String && _uuid.hasMatch(key)) {
      allowedReferences.add(key.toLowerCase());
    }
    if (!const {'image', 'cover', 'avatar'}.contains(role)) continue;
    final mime = raw['mimeType'];
    final size = raw['size'];
    if (key is! String ||
        !_uuid.hasMatch(key) ||
        mime is! String ||
        !const {
          'image/png',
          'image/jpeg',
          'image/gif',
          'image/webp',
          'image/avif',
        }.contains(mime) ||
        size is! int ||
        size <= 0 ||
        size > 20 * 1024 * 1024 ||
        !seen.add(key.toLowerCase())) {
      throw const FormatException('预览图片信息无效');
    }
    total += size;
    if (total > 64 * 1024 * 1024) throw const FormatException('预览图片超过总大小限制');
    final path =
        '/api/v1/publishing/previews/${Uri.encodeComponent(id)}/media/${Uri.encodeComponent(key)}';
    final bytes = await api.getBytesBounded(path, size);
    if (bytes.length != size || _imageType(bytes) != mime) {
      throw const FormatException('预览图片与声明不一致');
    }
    resources.add(
      BlogPreviewMedia(key: key.toLowerCase(), mimeType: mime, bytes: bytes),
    );
    if (role == 'cover') cover = key.toLowerCase();
    if (role == 'avatar') avatar = key.toLowerCase();
  }
  final fragment = parseFragment(html);
  final artworks = <String, String>{};
  for (final frame in fragment.querySelectorAll('iframe')) {
    final attrs = frame.attributes;
    final source = attrs['srcdoc'];
    if (frame.parent?.localName != 'figure' ||
        attrs['sandbox'] != 'allow-scripts' ||
        attrs['referrerpolicy'] != 'no-referrer' ||
        attrs.containsKey('src') ||
        source == null) {
      throw const FormatException('预览作品的隔离配置无效');
    }
    // srcdoc inherits the shell CSP. Serve only this preview's works from a
    // local child origin, keeping the shell's script policy intact.
    final url = 'dontskb-blog-artwork://preview/${const Uuid().v4()}';
    artworks[url] = source;
    frame.replaceWith(
      dom.Element.tag('iframe')
        ..attributes.addAll({
          'sandbox': 'allow-scripts',
          'referrerpolicy': 'no-referrer',
          'title': attrs['title'] ?? 'HTML 作品',
          'height': ?attrs['height'],
          'width': '100%',
          'style': ?attrs['style'],
          'src': url,
        }),
    );
  }
  var body = artworks.isEmpty ? html : fragment.outerHtml;
  final references = RegExp(
    r'/api/v1/publishing/previews/([a-fA-F0-9-]+)/media/([a-fA-F0-9-]+)',
  );
  for (final match in references.allMatches(body)) {
    final key = match.group(2)!.toLowerCase();
    if (match.group(1)!.toLowerCase() != id.toLowerCase() ||
        !allowedReferences.contains(key)) {
      throw const FormatException('预览引用了未授权的资源');
    }
    if (seen.contains(key)) {
      body = body.replaceAll(
        match.group(0)!,
        'dontskb-blog-media://preview/$key',
      );
    }
  }
  final imageTags = RegExp(r'<img\b[^>]*>', caseSensitive: false);
  final imageSource = RegExp(
    r'''\ssrc\s*=\s*['"]([^'"]+)['"]''',
    caseSensitive: false,
  );
  for (final tag in imageTags.allMatches(body)) {
    final source = imageSource.firstMatch(tag.group(0)!)?.group(1);
    final uri = source == null ? null : Uri.tryParse(source);
    if (uri == null ||
        uri.scheme != 'dontskb-blog-media' ||
        uri.host != 'preview' ||
        uri.query.isNotEmpty ||
        uri.fragment.isNotEmpty ||
        !seen.contains(uri.path.replaceFirst('/', '').toLowerCase())) {
      throw const FormatException('预览包含无法验证的图片');
    }
  }
  String text(Object? value) => value is String ? value : '';
  final kind = snapshot['kind'];
  final metadata = snapshot['metadata'];
  final site = snapshot['site'];
  final content = <String, Object>{'kind': text(kind)};
  if (kind == 'post' && metadata is Map) {
    final projection = snapshot['projection'];
    final projectedText = projection is Map ? projection['text'] : null;
    final headings = projection is Map ? projection['headings'] : null;
    final tags = metadata['tags'];
    final selected = metadata['downloadAssetIds'];
    final downloads = <String, Map<String, Object>>{};
    if (selected is List) {
      for (final item in (snapshot['resources'] as List).whereType<Map>()) {
        final assetId = item['assetId'];
        final key = item['key'];
        final filename = item['filename'];
        final size = item['size'];
        if (assetId is String &&
            key is String &&
            _uuid.hasMatch(key) &&
            item['downloadAllowed'] == true &&
            filename is String &&
            size is int &&
            size >= 0) {
          downloads[assetId] = {'filename': filename, 'size': size};
        }
      }
    }
    content.addAll({
      'title': text(metadata['title']),
      'summary': text(metadata['summary']),
      if (cover != null) 'cover': 'dontskb-blog-media://preview/$cover',
      if (tags is List)
        'tags': [
          for (final item in tags.whereType<Map>())
            if (item['name'] is String) item['name'] as String,
        ],
      if (projectedText is String)
        'readingMinutes': math.max(
          1,
          (projectedText.runes.length + 499) ~/ 500,
        ),
      if (headings is List)
        'headings': [
          for (final item in headings.whereType<Map>())
            if (item['anchor'] is String &&
                item['title'] is String &&
                item['level'] is int)
              {
                'anchor': item['anchor'] as String,
                'title': item['title'] as String,
                'level': item['level'] as int,
              },
        ],
      if (selected is List)
        'downloads': [for (final id in selected) ?downloads[id]],
    });
  } else if (kind == 'site' && site is Map) {
    content.addAll({
      'name': text(site['name']),
      'tagline': text(site['tagline']),
      'role': text(site['role']),
      'introduction': text(site['introduction']),
      'links': [
        for (final link in (site['links'] as List? ?? []).whereType<Map>())
          if (link['label'] is String && link['url'] is String)
            {'label': link['label'] as String, 'url': link['url'] as String},
      ],
      if (avatar != null) 'avatar': 'dontskb-blog-media://preview/$avatar',
    });
  } else {
    throw const FormatException('预览类型无效');
  }
  return PreparedBlogPreview(
    html: body,
    content: content,
    media: resources,
    artworks: artworks,
  );
}
