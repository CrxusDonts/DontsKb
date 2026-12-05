import 'package:file_selector/file_selector.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../data/api_client.dart';
import '../../data/asset_service.dart';
import '../../ui/core/ui_core.dart';
import 'document_ui_helpers.dart';

class DocumentAttachments {
  DocumentAttachments({
    required this.context,
    required this.currentApi,
    required this.currentDocumentId,
    required this.currentAccount,
    required this.onError,
  });

  final BuildContext context;
  final ApiClient Function() currentApi;
  final String? Function() currentDocumentId;
  final Object? Function() currentAccount;
  final Future<void> Function(String message, Object error) onError;

  bool _uploading = false;
  bool get uploading => _uploading;

  Future<void> show(String id) async {
    final api = currentApi();
    final account = currentAccount();
    bool current() =>
        context.mounted &&
        account != null &&
        currentAccount() == account &&
        currentDocumentId() == id &&
        currentApi() == api;
    if (!current()) return;
    await showDocumentListDialog<void>(
      context: context,
      title: '文档附件',
      listLabel: '文档附件',
      load: () async {
        if (!current()) throw StateError('当前页面已变化。');
        final assets =
            await api.get('/api/v1/documents/$id/attachments') as List;
        if (!current()) throw StateError('当前页面已变化。');
        return assets;
      },
      builder: (dialogContext, assets) {
        final kb = dialogContext.kb;
        return DocumentDialogFrame(
          title: '文档附件',
          subtitle: assets.isEmpty ? null : '共 ${assets.length} 个附件',
          width: 480,
          height: 380,
          body: assets.isEmpty
              ? const KbEmptyState(
                  icon: LucideIcons.paperclip,
                  title: '暂无附件',
                  description: '可上传不超过 6 MiB 的文档附件。',
                )
              : ListView.separated(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 12,
                    vertical: 8,
                  ),
                  itemCount: assets.length,
                  separatorBuilder: (_, _) => Padding(
                    padding: const EdgeInsets.only(left: 34),
                    child: Divider(
                      height: 0.5,
                      thickness: 0.5,
                      color: kb.hairline,
                    ),
                  ),
                  itemBuilder: (context, index) {
                    final asset = assets[index] as Map;
                    return Padding(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 8,
                        vertical: 8,
                      ),
                      child: Row(
                        children: [
                          Icon(LucideIcons.paperclip, size: 15, color: kb.ink2),
                          const SizedBox(width: 10),
                          Expanded(
                            child: Text(
                              '${asset['fileName']}',
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: kb.uiTextStyle(
                                fontSize: 13.5,
                                color: kb.ink,
                              ),
                            ),
                          ),
                          DocumentIconButton(
                            tooltip: '下载',
                            icon: LucideIcons.download,
                            onPressed: () async {
                              try {
                                final location = await getSaveLocation(
                                  suggestedName: asset['fileName'] as String,
                                );
                                if (location == null || !current()) return;
                                final bytes = await AssetService(api)
                                    .read(asset['id'] as String);
                                if (!current()) return;
                                await XFile.fromData(bytes)
                                    .saveTo(location.path);
                              } catch (e) {
                                if (current()) await onError('下载附件失败', e);
                              }
                            },
                          ),
                        ],
                      ),
                    );
                  },
                ),
          actions: [
            ShadButton.outline(
              onPressed: () => Navigator.pop(dialogContext),
              child: const Text('关闭'),
            ),
            ShadButton(
              onPressed: () async {
                Navigator.pop(dialogContext);
                _uploading = true;
                try {
                  final file = await openFile();
                  if (file == null || !current()) return;
                  final length = await file.length();
                  if (length == 0 || length > AssetService.maxUploadBytes) {
                    throw const FormatException('请选择不超过 6 MiB 的非空附件。');
                  }
                  final bytes = await file.readAsBytes();
                  if (!current()) return;
                  final asset = await AssetService(api).upload(
                    filename: file.name,
                    mimeType: file.mimeType ?? 'application/octet-stream',
                    bytes: bytes,
                    kind: 'attachment',
                  );
                  if (!current()) return;
                  await api.post(
                    '/api/v1/documents/$id/attachments',
                    data: {'assetId': asset['id']},
                  );
                  if (current()) await show(id);
                } catch (e) {
                  if (current()) await onError('添加附件失败', e);
                } finally {
                  _uploading = false;
                }
              },
              child: const Text('添加附件'),
            ),
          ],
        );
      },
    );
  }
}
