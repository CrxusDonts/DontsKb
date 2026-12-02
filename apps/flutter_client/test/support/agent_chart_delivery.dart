import 'dart:convert';

const deliveryArticleRef = {
  'refType': 'document',
  'documentId': 'doc',
  'revision': 3,
};
Map<String, dynamic> chartDeliveryTask(
  String taskId, {
  bool includeOther = false,
}) {
  final proposal = {
    'id': 'p',
    'taskId': taskId,
    'kind': 'document_create',
    'status': 'applied',
    'summary': '发布图示',
    'receipt': {
      'action': 'document_create',
      'targetId': 'doc',
      'operationId': 'op',
      'revision': 3,
    },
  };
  return {
    'id': taskId,
    'goalRevision': 1,
    'goal': '写一篇文章，用五幅图说明索引结构。',
    'answer': '文章已创建，五幅图分别说明索引的结构和查找过程。',
    'status': 'completed',
    'proposals': [proposal],
    'workspaceOutputs': [
      for (final ext in ['png', 'html'])
        for (var i = 1; i <= 5; i++)
          {
            'id': '$ext-$i',
            'fileName': 'fig$i.$ext',
            'relativePath': 'outputs/fig$i.$ext',
            'role': 'output',
            'version': 1,
            'assetId': '$ext-$i',
            'size': utf8.encode('# 示例产物正文').length,
            'contentType': ext == 'png' ? 'image/png' : 'text/html',
          },
    ],
    'deliveries': [
      {
        'deliveryId': 'same',
        'kind': 'document_create',
        'status': 'delivered',
        'label': '本次写入',
        'ref': deliveryArticleRef,
        'receiptOperationId': 'op',
      },
      if (includeOther)
        {
          'deliveryId': 'different',
          'kind': 'document_create',
          'status': 'delivered',
          'label': '独立操作',
          'ref': deliveryArticleRef,
          'receiptOperationId': 'other',
        },
    ],
  };
}
