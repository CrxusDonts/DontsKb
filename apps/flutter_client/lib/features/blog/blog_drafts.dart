import 'package:flutter/widgets.dart';
import 'package:uuid/uuid.dart';

import 'blog_metadata.dart';

class BlogSiteDraft {
  final siteKey = TextEditingController();
  final name = TextEditingController();
  final tagline = TextEditingController();
  final role = TextEditingController();
  final introduction = TextEditingController();
  Map<String, dynamic>? about;
  String? avatarAssetId;
  List<Map<String, String>> links = [];
  bool dirty = false;

  void load(Map<String, dynamic>? site) {
    final draft = site?['draft'] as Map?;
    siteKey.text = draft?['siteKey'] as String? ?? '';
    name.text = draft?['name'] as String? ?? '';
    tagline.text = draft?['tagline'] as String? ?? '';
    role.text = draft?['role'] as String? ?? '';
    introduction.text = draft?['introduction'] as String? ?? '';
    about = draft?['about'] is Map
        ? Map<String, dynamic>.from(draft!['about'] as Map)
        : null;
    avatarAssetId = draft?['avatarAssetId'] as String?;
    links = (draft?['links'] as List? ?? [])
        .whereType<Map>()
        .map((e) => {'label': '${e['label']}', 'url': '${e['url']}'})
        .toList();
  }

  static Map<String, dynamic> emptyAbout() => {
    'schemaVersion': 4,
    'editor': {
      'type': 'doc',
      'content': [
        {
          'type': 'paragraph',
          'attrs': {'blockId': const Uuid().v4()},
        },
      ],
    },
  };

  Map<String, dynamic> payload(Map<String, dynamic>? site) => {
    ...Map<String, dynamic>.from(
      site?['draft'] as Map? ?? {'about': emptyAbout()},
    ),
    'siteKey': siteKey.text.trim(),
    'name': name.text,
    'tagline': tagline.text,
    'role': role.text,
    'introduction': introduction.text,
    if (about != null) 'about': about,
    'avatarAssetId': avatarAssetId,
    'links': List.of(links),
  };

  void dispose() {
    for (final controller in [siteKey, name, tagline, role, introduction]) {
      controller.dispose();
    }
  }
}

class BlogPostDraft {
  final title = TextEditingController();
  final slug = TextEditingController();
  final summary = TextEditingController();
  bool pinned = false;
  List<Map<String, dynamic>> tags = [];
  List<Map<String, String>> attachments = [];
  Set<String> downloadAssetIds = {};
  String? coverAssetId;
  bool dirty = false;

  void load(
    Map<String, dynamic> source,
    List<Map<String, String>> attachments,
  ) {
    final metadata = (source['post'] as Map?)?['metadata'] as Map?;
    title.text =
        metadata?['title'] as String? ?? source['sourceTitle'] as String;
    slug.text = metadata?['slug'] as String? ?? '';
    summary.text = metadata?['summary'] as String? ?? '';
    pinned = metadata?['pinned'] as bool? ?? false;
    tags = (metadata?['tags'] as List? ?? [])
        .whereType<Map>()
        .map((e) => Map<String, dynamic>.from(e))
        .toList();
    coverAssetId = metadata?['coverAssetId'] as String?;
    downloadAssetIds = (metadata?['downloadAssetIds'] as List? ?? [])
        .whereType<String>()
        .toSet();
    this.attachments = attachments;
    dirty = false;
  }

  Iterable<String> get orphanedDownloadIds => downloadAssetIds.where(
    (id) => !attachments.any((item) => item['id'] == id),
  );

  String? get validationError {
    if (title.text.trim().isEmpty || !validBlogSlug(slug.text.trim())) {
      return '请填写公开标题与有效的网址标识。';
    }
    if (orphanedDownloadIds.isNotEmpty) {
      return '请先移除不在当前正文中的历史附件授权。';
    }
    return null;
  }

  Map<String, dynamic> payload(Map<String, dynamic>? post) => {
    ...Map<String, dynamic>.from(post?['metadata'] as Map? ?? {}),
    'title': title.text,
    'slug': slug.text.trim(),
    'summary': summary.text,
    'pinned': pinned,
    'tags': List.of(tags),
    'coverAssetId': coverAssetId,
    'downloadAssetIds': downloadAssetIds.toList()..sort(),
  };

  void dispose() {
    title.dispose();
    slug.dispose();
    summary.dispose();
  }
}
