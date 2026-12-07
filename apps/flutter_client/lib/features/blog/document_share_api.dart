import '../../data/api_client.dart';

/// Single-article private share configuration returned by `/api/v1/shares/documents/{id}`.
class DocumentShareView {
  const DocumentShareView({
    required this.id,
    required this.documentId,
    required this.token,
    required this.url,
    required this.enabled,
    required this.expired,
    required this.expiresAt,
    required this.revision,
    required this.createdAt,
    required this.updatedAt,
  });

  factory DocumentShareView.fromJson(Map<String, dynamic> json) =>
      DocumentShareView(
        id: json['id'] as String,
        documentId: json['documentId'] as String,
        token: json['token'] as String,
        url: json['url'] as String,
        enabled: json['enabled'] as bool,
        expired: json['expired'] as bool,
        expiresAt: json['expiresAt'] as String?,
        revision: (json['revision'] as num).toInt(),
        createdAt: json['createdAt'] as String,
        updatedAt: json['updatedAt'] as String,
      );

  final String id;
  final String documentId;
  final String token;
  final String url;
  final bool enabled;
  final bool expired;
  final String? expiresAt;
  final int revision;
  final String createdAt;
  final String updatedAt;

  bool get isLive => enabled && !expired;
}

/// Account-level share management row returned by `GET /api/v1/shares`.
class DocumentShareItem extends DocumentShareView {
  const DocumentShareItem({
    required super.id,
    required super.documentId,
    required this.documentTitle,
    required this.documentActive,
    required super.token,
    required super.url,
    required super.enabled,
    required super.expired,
    required super.expiresAt,
    required super.revision,
    required super.createdAt,
    required super.updatedAt,
  });

  factory DocumentShareItem.fromJson(Map<String, dynamic> json) =>
      DocumentShareItem(
        id: json['id'] as String,
        documentId: json['documentId'] as String,
        documentTitle: (json['documentTitle'] as String?) ?? '',
        documentActive: json['documentActive'] as bool? ?? true,
        token: json['token'] as String,
        url: json['url'] as String,
        enabled: json['enabled'] as bool,
        expired: json['expired'] as bool,
        expiresAt: json['expiresAt'] as String?,
        revision: (json['revision'] as num).toInt(),
        createdAt: json['createdAt'] as String,
        updatedAt: json['updatedAt'] as String,
      );

  final String documentTitle;
  final bool documentActive;

  bool get isAccessible => isLive && documentActive;

  DocumentShareItem copyWithView(DocumentShareView view) => DocumentShareItem(
    id: view.id,
    documentId: view.documentId,
    documentTitle: documentTitle,
    documentActive: documentActive,
    token: view.token,
    url: view.url,
    enabled: view.enabled,
    expired: view.expired,
    expiresAt: view.expiresAt,
    revision: view.revision,
    createdAt: view.createdAt,
    updatedAt: view.updatedAt,
  );
}

class DocumentShareApi {
  DocumentShareApi(this.api);

  final ApiClient api;

  Future<List<DocumentShareItem>> list() async {
    final data = await api.get('/api/v1/shares') as List<dynamic>;
    return data
        .map((e) => DocumentShareItem.fromJson(Map<String, dynamic>.from(e as Map)))
        .toList(growable: false);
  }

  Future<DocumentShareView?> get(String documentId) async {
    final data = await api.get(
      '/api/v1/shares/documents/${Uri.encodeComponent(documentId)}',
    );
    if (data == null) return null;
    return DocumentShareView.fromJson(Map<String, dynamic>.from(data as Map));
  }

  Future<DocumentShareView> upsert(
    String documentId, {
    required bool enabled,
    required String expirationPolicy,
    String? expiresAt,
    int? baseRevision,
  }) async {
    final payload = <String, dynamic>{
      'enabled': enabled,
      'expirationPolicy': expirationPolicy,
      'expiresAt': ?expiresAt,
      'baseRevision': ?baseRevision,
    };
    final data = await api.put(
      '/api/v1/shares/documents/${Uri.encodeComponent(documentId)}',
      data: payload,
    );
    return DocumentShareView.fromJson(Map<String, dynamic>.from(data as Map));
  }

  Future<DocumentShareView> rotate(String documentId, int baseRevision) async {
    final data = await api.post(
      '/api/v1/shares/documents/${Uri.encodeComponent(documentId)}/rotate',
      data: {'baseRevision': baseRevision},
    );
    return DocumentShareView.fromJson(Map<String, dynamic>.from(data as Map));
  }

  Future<void> delete(String documentId) async {
    await api.delete(
      '/api/v1/shares/documents/${Uri.encodeComponent(documentId)}',
    );
  }
}
