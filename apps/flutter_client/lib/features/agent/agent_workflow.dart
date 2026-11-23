sealed class AgentWorkflow {
  const AgentWorkflow();

  String get label;
  Map<String, Object> toJson();
}

final class OrganizeCapture extends AgentWorkflow {
  const OrganizeCapture(
    this.captureId,
    this.captureRevision, {
    this.providedText,
  });

  final String captureId;
  final int captureRevision;
  final String? providedText;

  @override
  String get label => '按卡片生成文章';

  @override
  Map<String, Object> toJson() => {
    'type': 'organize_capture',
    'captureId': captureId,
    'captureRevision': captureRevision,
    'sourceMode': providedText == null ? 'auto' : 'provided_text',
    'providedText': ?providedText,
  };
}

final class ReplaceArticleDiagram extends AgentWorkflow {
  const ReplaceArticleDiagram(this.documentId, this.baseRevision, this.blockId);

  final String documentId;
  final int baseRevision;
  final String blockId;

  @override
  String get label => '修改选定图表';

  @override
  Map<String, Object> toJson() => {
    'type': 'replace_article_diagram',
    'documentId': documentId,
    'baseRevision': baseRevision,
    'blockId': blockId,
  };
}
