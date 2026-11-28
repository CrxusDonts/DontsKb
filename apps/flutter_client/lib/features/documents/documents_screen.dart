import 'dart:async';
import 'dart:convert';
import 'dart:math';

import 'package:file_selector/file_selector.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shadcn_ui/shadcn_ui.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../app/responsive_layout.dart';
import '../../app/workspace_shell.dart';
import '../../data/api_client.dart';
import '../../data/asset_service.dart';
import '../../platform/editor_view.dart';
import '../../platform/html_editor_dialog.dart';
import '../../platform/window_chrome.dart';
import '../../ui/core/ui_core.dart';
import '../agent/agent_excerpt.dart';
import '../agent/agent_workflow.dart';
import '../settings/shortcuts_settings.dart';
import '../settings/trash_settings.dart';
import '../settings/workspace_export_dialog.dart';
import 'all_documents_view.dart';
import 'document_conflict_dialog.dart';
import 'document_history_dialog.dart';
import 'document_outline_panel.dart';
import 'document_reference.dart';
import 'document_reference_dialog.dart';
import 'document_session.dart';
import 'document_tree_drop_row.dart';
import 'document_tree_move.dart';
import 'document_tree_row.dart';
import 'document_ui_helpers.dart';
import 'html_page_creation.dart';
import 'workspace_home.dart';

enum DocumentWorkspaceCommand { create, importMarkdown, trash }

enum _PageTreeAction { open, createChild, move, copyLink }

bool _containsAgentDiagram(Object? node, String blockId) {
  if (node is! Map) return false;
  final attrs = node['attrs'];
  if (attrs is Map && attrs['blockId'] == blockId) {
    return (node['type'] == 'diagram' &&
            attrs['sourceAssetId'] is String &&
            (attrs['sourceAssetId'] as String).isNotEmpty) ||
        (node['type'] == 'codeBlock' &&
            '${attrs['language']}'.toLowerCase() == 'mermaid');
  }
  final children = node['content'];
  return children is List &&
      children.any((child) => _containsAgentDiagram(child, blockId));
}

class DocumentsScreen extends StatefulWidget {
  const DocumentsScreen({
    super.key,
    required this.api,
    this.documentId,
    this.initialBlockId,
    this.hideSidebar = false,
    required this.onOpenDocument,
    this.onOpenDocumentBlock,
    required this.onOpenAgent,
    this.onAskAgentSelection,
    this.onAskAgentDiagram,
    this.sidebarHeader,
    this.sidebarFooter,
    this.onOpenBlog,
    this.onQuickCapture,
    this.onOpenCaptures,
    this.onOpenCapture,
    this.showAllDocuments = false,
    this.onShowAllDocuments,
    this.authenticatedScope,
  });
  final ApiClient api;
  final String? documentId;
  final String? initialBlockId;
  final bool hideSidebar;
  final void Function(String) onOpenDocument;
  final void Function(String documentId, String blockId)? onOpenDocumentBlock;
  final void Function(String) onOpenAgent;
  final void Function(String, AgentExcerpt)? onAskAgentSelection;
  final ValueChanged<ReplaceArticleDiagram>? onAskAgentDiagram;
  final Widget? sidebarHeader;
  final Widget? sidebarFooter;
  final ValueChanged<String>? onOpenBlog;
  final VoidCallback? onQuickCapture;
  final VoidCallback? onOpenCaptures;
  final bool showAllDocuments;
  final VoidCallback? onShowAllDocuments;
  final ValueChanged<String>? onOpenCapture;
  final Object? Function()? authenticatedScope;
  @override
  DocumentsScreenState createState() => DocumentsScreenState();
}

class DocumentsScreenState extends State<DocumentsScreen> {
  DocumentSession? session;
  final editorController = EditorController();
  final _moreMenuController = ShadPopoverController();
  bool favorite = false;
  bool _focusMode = false;
  bool _outlineOpen = false;
  final search = TextEditingController();
  List<dynamic> nodes = [];
  final _treeScroll = ScrollController();
  final _treeFocus = <String, FocusNode>{};
  static const _treeRowHeight = 32.0;
  String? _keyboardDragId;
  TreeDropIntent? _keyboardDrop;
  int _treeGeneration = 0;
  bool _draggingTree = false;
  bool _movingTree = false;
  final Map<String, bool> _dragPlans = {};
  final Set<String> collapsedNodes = {};
  String? error;
  bool loading = false;
  int generation = 0;
  final _createOperations =
      <({Object? account, String? parent, String title}), String>{};
  String? _focusCreatedDocument;
  bool _creating = false;
  bool _uploading = false;
  bool _importing = false;
  bool _editingLocked = false;
  Map<String, dynamic>? _pendingImport;

  Future<void> runWorkspaceCommand(
    DocumentWorkspaceCommand command, {
    String title = '',
  }) => switch (command) {
    DocumentWorkspaceCommand.create => _create(initialTitle: title),
    DocumentWorkspaceCommand.importMarkdown => _importMarkdown(),
    DocumentWorkspaceCommand.trash => _trash(),
  };

  void toggleFocusMode() {
    if (session != null) {
      _moreMenuController.hide();
      setState(() => _focusMode = !_focusMode);
    }
  }

  bool get _canFindReplace =>
      session != null &&
      !session!.composing &&
      !_editingLocked &&
      editorController.isOpen &&
      !editorController.operationInProgress;

  Future<bool> openFindReplace() async =>
      mounted && _canFindReplace && await editorController.openFindReplace();

  @override
  void initState() {
    super.initState();
    _tree();
    _open();
  }

  @override
  void didUpdateWidget(covariant DocumentsScreen oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.documentId != widget.documentId ||
        oldWidget.api != widget.api) {
      _focusMode = false;
      _moreMenuController.hide();
      _open();
    }
    if (oldWidget.api != widget.api) {
      _createOperations.clear();
      _tree();
    }
  }

  Future<void> refreshDocumentList() => _tree();

  Future<void> _tree({String? reveal}) async {
    final request = ++_treeGeneration;
    try {
      final query = search.text.trim();
      final result = query.isEmpty
          ? await widget.api.get('/api/v1/document-tree')
          : await widget.api.get(
              '/api/v1/documents/search',
              query: {'q': query},
            );
      if (mounted && request == _treeGeneration) {
        setState(() {
          nodes = result as List<dynamic>;
          if (reveal != null) _revealTreeItem(reveal, expand: true);
          _dragPlans.clear();
          error = null;
        });
      }
    } catch (e) {
      if (mounted && request == _treeGeneration) {
        setState(() => error = '加载页面列表失败：$e');
      }
    }
  }

  Future<void> _open() async {
    final token = ++generation;
    _editingLocked = false;
    session?.dispose();
    session = null;
    if (widget.documentId == null) {
      _focusCreatedDocument = null;
      if (mounted) setState(() => loading = false);
      return;
    }
    setState(() {
      loading = true;
      error = null;
    });
    try {
      final doc = Map<String, dynamic>.from(
        await widget.api.get('/api/v1/documents/${widget.documentId}') as Map,
      );
      if (!mounted || token != generation) return;
      _installDocument(DocumentSession(widget.api, widget.documentId!, doc));
    } catch (e) {
      if (mounted && token == generation) {
        setState(() {
          loading = false;
          error = '打开文档失败：$e';
        });
      }
    }
  }

  void _installDocument(DocumentSession next) {
    session?.dispose();
    session = null;
    next.requestDocumentSnapshot = editorController.requestDocumentSnapshot;
    next.addListener(_changed);
    if (_focusCreatedDocument != null && _focusCreatedDocument != next.id) {
      _focusCreatedDocument = null;
    }
    setState(() {
      if (search.text.trim().isEmpty) _revealTreeItem(next.id);
      session = next;
      loading = false;
      _editingLocked = false;
    });
    unawaited(_loadFavorite());
    unawaited(_recordVisit(next.id));
  }

  Future<void> _resolveConflict(DocumentSession current) async {
    if (_editingLocked || current.composing || current != session) return;
    final scope = widget.authenticatedScope?.call();
    bool isCurrent() =>
        mounted &&
        current == session &&
        (widget.authenticatedScope == null ||
            (scope != null && widget.authenticatedScope?.call() == scope));
    if (!isCurrent()) return;
    setState(() => _editingLocked = true);
    try {
      final snapshot = await editorController.requestDocumentSnapshot(
        freeze: true,
      );
      if (!mounted || !isCurrent()) return;
      if (snapshot == null) {
        showKbToast(context, '请等待正文编辑器或附件操作完成', tone: KbStatusTone.warning);
        return;
      }
      current.change(title: snapshot.title, editor: snapshot.content);
      final resolution = await showKbDialog<DocumentConflictResolution>(
        context: context,
        barrierDismissible: false,
        builder: (_) =>
            DocumentConflictDialog(session: current, isCurrent: isCurrent),
      );
      final server = resolution?.server;
      if (!isCurrent()) {
        server?.dispose();
        return;
      }
      if (server != null) {
        _installDocument(server);
      } else if (resolution?.copy case final id?) {
        widget.onOpenDocument(id);
        unawaited(_tree());
      }
    } finally {
      if (mounted && current == session) await resumeEditing();
    }
  }

  Future<void> _recordVisit(String id) async {
    try {
      await widget.api.post('/api/v1/documents/$id/visit');
    } on Exception {
      // Recent activity is independent of the document edit.
    }
  }

  void _editorCompositionChanged(bool composing) {
    final current = session;
    if (current != null && current.composing != composing) {
      current.setComposing(composing);
    }
  }

  void _changed() {
    if (!mounted) return;
    setState(() {
      final current = session;
      if (current == null || current.status != SaveStatus.saved) return;
      final index = nodes.indexWhere((node) => node['id'] == current.id);
      if (index < 0 || nodes[index]['title'] == current.confirmed.title) return;
      nodes = [...nodes];
      nodes[index] = {...nodes[index] as Map, 'title': current.confirmed.title};
    });
  }

  String _uuid() {
    final random = Random.secure();
    final bytes = List<int>.generate(16, (_) => random.nextInt(256));
    bytes[6] = (bytes[6] & 15) | 64;
    bytes[8] = (bytes[8] & 63) | 128;
    final hex = bytes.map((b) => b.toRadixString(16).padLeft(2, '0')).join();
    return '${hex.substring(0, 8)}-${hex.substring(8, 12)}-${hex.substring(12, 16)}-${hex.substring(16, 20)}-${hex.substring(20)}';
  }

  Future<void> _loadFavorite() async {
    final id = widget.documentId;
    try {
      final nav = Map<String, dynamic>.from(
        await widget.api.get('/api/v1/navigation') as Map,
      );
      final favorites = nav['favorites'] as List;
      if (mounted && widget.documentId == id) {
        setState(() => favorite = favorites.any((item) => item['id'] == id));
      }
    } catch (_) {
      /* navigation remains usable without favorite state */
    }
  }

  Future<void> _toggleFavorite() async {
    try {
      await widget.api.put(
        '/api/v1/documents/${widget.documentId}/favorite',
        data: {'favorite': !favorite},
      );
      if (mounted) setState(() => favorite = !favorite);
    } catch (e) {
      if (mounted) setState(() => error = '更新收藏失败：$e');
    }
  }

  Future<void> _history() async {
    final current = session;
    final documentId = widget.documentId;
    if (current == null || documentId == null) return;
    EditorSnapshot? snapshot;
    try {
      snapshot = await editorController.requestDocumentSnapshot();
    } catch (_) {
      snapshot = null;
    }
    if (!mounted || session != current) return;
    await showKbDialog<void>(
      context: context,
      builder: (context) => DocumentHistoryDialog(
        api: widget.api,
        documentId: documentId,
        currentTitle: snapshot?.title ?? current.current.title,
        snapshotComplete: snapshot != null,
        currentContent:
            snapshot?.content ??
            Map<String, dynamic>.from(current.current.content['editor'] as Map),
        onRestore: _restoreVersion,
      ),
    );
  }

  Future<void> _restoreVersion(int target) async {
    final s = session;
    if (s == null || !await canLeave()) return;
    if (!mounted) return;
    final confirm = await showKbDialog<bool>(
      context: context,
      builder: (context) => DocumentDialogFrame(
        title: '恢复历史版本？',
        width: 420,
        body: Padding(
          padding: const EdgeInsets.all(20),
          child: Text(
            '修订 $target 将创建为新的当前修订。',
            style: context.kb.uiTextStyle(fontSize: 13.5, height: 1.5),
          ),
        ),
        actions: [
          ShadButton.outline(
            onPressed: () => Navigator.pop(context, false),
            child: const Text('取消'),
          ),
          ShadButton(
            onPressed: () => Navigator.pop(context, true),
            child: const Text('恢复'),
          ),
        ],
      ),
    );
    if (confirm != true || !await canLeave(keepLocked: true)) return;
    try {
      await widget.api.post(
        '/api/v1/documents/${widget.documentId}/versions/$target/restore',
        data: {'baseRevision': s.revision},
      );
      if (mounted) {
        Navigator.of(context).pop();
        await _open();
        await _tree();
      }
    } catch (e) {
      await _showError('恢复版本失败，请重新读取后核对', e);
    } finally {
      if (mounted && session == s) await resumeEditing();
    }
  }

  Future<void> _backlinks() async {
    try {
      final links = await widget.api.get(
        '/api/v1/documents/${widget.documentId}/backlinks',
      ) as List;
      if (!mounted) return;
      await showKbDialog<void>(
        context: context,
        builder: (context) {
          final kb = context.kb;
          return DocumentDialogFrame(
            title: '反向链接',
            subtitle: links.isEmpty ? null : '共 ${links.length} 篇页面引用了此页',
            width: 480,
            height: 380,
            body: links.isEmpty
                ? const KbEmptyState(
                    icon: LucideIcons.arrowLeftRight,
                    title: '暂无反向链接',
                    description: '其他页面引用此文档后，会显示在这里。',
                  )
                : ListView.separated(
                    padding: const EdgeInsets.all(12),
                    itemCount: links.length,
                    separatorBuilder: (_, _) => const SizedBox(height: 6),
                    itemBuilder: (context, index) {
                      final item = links[index] as Map;
                      return Material(
                        color: kb.surface,
                        borderRadius: kb.borderRadiusCard,
                        child: Container(
                          decoration: BoxDecoration(
                            borderRadius: kb.borderRadiusCard,
                            boxShadow: kb.shadowCard,
                          ),
                          child: InkWell(
                            borderRadius: kb.borderRadiusCard,
                            hoverColor: kb.hover,
                            splashFactory: NoSplash.splashFactory,
                            onTap: () {
                              Navigator.pop(context);
                              _navigate(item['sourceDocumentId'] as String);
                            },
                            child: Padding(
                              padding: const EdgeInsets.symmetric(
                                horizontal: 12,
                                vertical: 10,
                              ),
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Row(
                                    children: [
                                      Icon(
                                        LucideIcons.fileText,
                                        size: 14,
                                        color: kb.fgMuted,
                                      ),
                                      const SizedBox(width: 7),
                                      Expanded(
                                        child: Text(
                                          '${item['sourceTitle'] ?? '无标题'}',
                                          maxLines: 1,
                                          overflow: TextOverflow.ellipsis,
                                          style: kb.uiTextStyle(
                                            fontSize: 13,
                                            fontWeight: FontWeight.w500,
                                          ),
                                        ),
                                      ),
                                    ],
                                  ),
                                  if ('${item['sourceExcerpt'] ?? ''}'
                                      .isNotEmpty) ...[
                                    const SizedBox(height: 4),
                                    Text(
                                      '${item['sourceExcerpt']}',
                                      maxLines: 2,
                                      overflow: TextOverflow.ellipsis,
                                      style: kb.uiTextStyle(
                                        fontSize: 12,
                                        color: kb.fgMuted,
                                      ),
                                    ),
                                  ],
                                ],
                              ),
                            ),
                          ),
                        ),
                      );
                    },
                  ),
            actions: [
              ShadButton.outline(
                onPressed: () => Navigator.pop(context),
                child: const Text('关闭'),
              ),
            ],
          );
        },
      );
    } catch (e) {
      if (mounted) setState(() => error = '加载反向链接失败：$e');
    }
  }

  Future<void> _showError(String message, Object e) async {
    if (mounted) setState(() => error = '$message：$e');
  }

  Future<void> _exportMarkdown() async {
    final s = session;
    if (s == null) return;
    await s.save();
    if (s.dirty || s.status != SaveStatus.saved) return;
    try {
      final data = Map<String, dynamic>.from(
        await widget.api.get('/api/v1/documents/${widget.documentId}/markdown')
            as Map,
      );
      final warnings = (data['warnings'] as List)
          .map((w) => w['desc'])
          .join('\n');
      if (!mounted) return;
      if (warnings.isNotEmpty) {
        await showKbDialog<void>(
          context: context,
          builder: (context) => DocumentDialogFrame(
            title: '导出提示',
            width: 440,
            body: Padding(
              padding: const EdgeInsets.all(20),
              child: Text(
                warnings,
                style: context.kb.uiTextStyle(fontSize: 13, height: 1.55),
              ),
            ),
            actions: [
              ShadButton(
                onPressed: () => Navigator.pop(context),
                child: const Text('继续'),
              ),
            ],
          ),
        );
      }
      final location = await getSaveLocation(
        suggestedName: 'document.md',
        acceptedTypeGroups: [
          const XTypeGroup(label: 'Markdown', extensions: ['md']),
        ],
      );
      if (location != null) {
        await XFile.fromData(
          utf8.encode(data['markdown'] as String),
          mimeType: 'text/markdown',
        ).saveTo(location.path);
      }
    } catch (e) {
      await _showError('导出失败', e);
    }
  }

  Future<void> _exportPage(DocumentSession current) async {
    final api = widget.api;
    final account = widget.authenticatedScope?.call();
    if (session != current || !_isTreeScope(api, account)) return;
    await showKbDialog<void>(
      context: context,
      builder: (context) => WorkspaceExportDialog(
        api: api,
        initialDocumentId: current.id,
        authenticatedScope: widget.authenticatedScope,
        beforeExport: (ids) async {
          if (!ids.contains(current.id)) return null;
          if (session != current || !_isTreeScope(api, account)) {
            return '当前页面已切换，请重新打开导出。';
          }
          if (_uploading ||
              _editingLocked ||
              current.composing ||
              editorController.operationInProgress) {
            return '请先完成输入或附件操作。';
          }
          await current.save();
          if (session != current ||
              !_isTreeScope(api, account) ||
              current.dirty ||
              current.status != SaveStatus.saved) {
            return '当前页面尚未保存，请处理修改后重试。';
          }
          return null;
        },
      ),
    );
  }

  Future<void> _importHtml() async {
    if (_importing || !await canLeave()) return;
    final scope = widget.authenticatedScope?.call();
    if (widget.authenticatedScope != null && scope == null) return;
    bool sameScope() =>
        mounted &&
        (widget.authenticatedScope == null ||
            widget.authenticatedScope!() == scope);
    _importing = true;
    try {
      final tree = await widget.api.get('/api/v1/document-tree') as List;
      if (!sameScope()) return;
      if (!mounted) return;
      final destinations = <String, Map>{
        for (final item in tree)
          if (item is Map && item['id'] is String) item['id'] as String: item,
      };
      String destinationTitle(Map item) {
        final parts = <String>[];
        final seen = <String>{};
        Map? current = item;
        while (current != null) {
          final id = current['id'];
          if (id is! String || !seen.add(id)) break;
          final title = current['title'];
          parts.insert(0, title is String && title.isNotEmpty ? title : '无标题');
          current = destinations[current['parentId']];
        }
        return parts.join(' / ');
      }

      String? parentId;
      final choice = await showKbDialog<bool>(
        context: context,
        builder: (context) => DocumentDialogFrame(
          title: '选择保存位置',
          width: 460,
          body: Padding(
            padding: const EdgeInsets.all(20),
            child: DropdownButtonFormField<String>(
              initialValue: '',
              decoration: const InputDecoration(labelText: '保存位置'),
              items: [
                const DropdownMenuItem(value: '', child: Text('根目录')),
                for (final item in tree)
                  if (item is Map && item['id'] is String)
                    DropdownMenuItem(
                      value: item['id'] as String,
                      child: Text(
                        destinationTitle(item),
                        overflow: TextOverflow.ellipsis,
                      ),
                    ),
              ],
              onChanged: (value) =>
                  parentId = value?.isEmpty == true ? null : value,
            ),
          ),
          actions: [
            ShadButton.outline(
              onPressed: () => Navigator.pop(context, false),
              child: const Text('取消'),
            ),
            ShadButton(
              onPressed: () => Navigator.pop(context, true),
              child: const Text('继续'),
            ),
          ],
        ),
      );
      if (choice != true || !sameScope() || !mounted) return;
      final creation = HtmlPageCreation(
        api: widget.api,
        operationId: _uuid(),
        parentId: parentId,
        sameScope: sameScope,
      );
      String? createdId;
      await showKbDialog<Map<String, dynamic>>(
        context: context,
        barrierDismissible: false,
        builder: (_) => HtmlEditorDialog(
          assets: AssetService(widget.api),
          isCurrent: sameScope,
          onSubmit: (attrs) async {
            createdId = await creation.submit(attrs);
          },
        ),
      );
      if (createdId == null || !sameScope()) return;
      await _tree();
      _importing = false;
      if (sameScope() && await canLeave(keepLocked: true) && mounted) {
        widget.onOpenDocument(createdId!);
      }
    } catch (e) {
      if (sameScope()) await _showError('导入 HTML 失败', e);
    } finally {
      _importing = false;
    }
  }

  Future<void> _importMarkdown() async {
    if (!await canLeave()) return;
    _importing = true;
    try {
      if (_pendingImport != null) {
        final result = Map<String, dynamic>.from(
          await widget.api.post('/api/v1/documents', data: _pendingImport)
              as Map,
        );
        _pendingImport = null;
        await _tree();
        _importing = false;
        if (await canLeave(keepLocked: true) && mounted) {
          widget.onOpenDocument(result['id'] as String);
        }
        return;
      }
      final file = await openFile(
        acceptedTypeGroups: [
          const XTypeGroup(
            label: 'Markdown',
            extensions: ['md', 'markdown', 'txt'],
          ),
        ],
      );
      if (file == null) return;
      final markdown = await file.readAsString();
      final preview = Map<String, dynamic>.from(
        await widget.api.post(
          '/api/v1/documents/markdown/preview',
          data: {'markdown': markdown},
        ) as Map,
      );
      if (!mounted) return;
      final warnings = (preview['warnings'] as List)
          .map((w) => w['desc'])
          .join('\n');
      final accept = await showKbDialog<bool>(
        context: context,
        builder: (context) => DocumentDialogFrame(
          title: '导入 Markdown',
          width: 440,
          body: Padding(
            padding: const EdgeInsets.all(20),
            child: Text(
              warnings.isEmpty ? '将创建一篇新文档。' : '将创建一篇新文档。转换提示：\n$warnings',
              style: context.kb.uiTextStyle(fontSize: 13.5, height: 1.55),
            ),
          ),
          actions: [
            ShadButton.outline(
              onPressed: () => Navigator.pop(context, false),
              child: const Text('取消'),
            ),
            ShadButton(
              onPressed: () => Navigator.pop(context, true),
              child: const Text('创建文档'),
            ),
          ],
        ),
      );
      if (accept != true) return;
      // Keep the same operation and payload on an uncertain create outcome.
      final operation = _uuid();
      final body = {
        'operationId': operation,
        'title': file.name.replaceFirst(RegExp(r'\.[^.]+$'), ''),
        'content': preview['content'],
      };
      _pendingImport = body;
      final doc = Map<String, dynamic>.from(
        await widget.api.post('/api/v1/documents', data: body) as Map,
      );
      _pendingImport = null;
      await _tree();
      _importing = false;
      if (await canLeave(keepLocked: true) && mounted) {
        widget.onOpenDocument(doc['id'] as String);
      }
    } catch (e) {
      await _showError(
        _pendingImport == null ? '导入失败' : '导入结果未知，再次选择导入以核对重试',
        e,
      );
    } finally {
      _importing = false;
    }
  }

  Future<void> _trashCurrent() async {
    final s = session;
    if (s == null || !await canLeave()) return;
    if (!mounted) return;
    final accept = await showKbDialog<bool>(
      context: context,
      builder: (context) => DocumentDialogFrame(
        title: '移到回收站？',
        width: 420,
        body: Padding(
          padding: const EdgeInsets.all(20),
          child: Text(
            '此操作只回收当前文档，直接子页面将移到根目录。',
            style: context.kb.uiTextStyle(fontSize: 13.5, height: 1.55),
          ),
        ),
        actions: [
          ShadButton.outline(
            onPressed: () => Navigator.pop(context, false),
            child: const Text('取消'),
          ),
          ShadButton.destructive(
            onPressed: () => Navigator.pop(context, true),
            child: const Text('移到回收站'),
          ),
        ],
      ),
    );
    if (accept != true || !await canLeave(keepLocked: true)) return;
    try {
      await widget.api.post(
        '/api/v1/documents/${widget.documentId}/trash',
        data: {'baseRevision': s.revision},
      );
      s.dispose();
      session = null;
      await _tree();
      if (mounted) setState(() {});
    } catch (e) {
      await _showError('移到回收站失败，请刷新后核对', e);
    } finally {
      if (mounted && session == s) await resumeEditing();
    }
  }

  Future<void> _trash() => showKbDialog<void>(
    context: context,
    builder: (context) => DocumentDialogFrame(
      title: '回收站',
      width: 540,
      height: 460,
      body: SingleChildScrollView(
        padding: const EdgeInsets.all(16),
        child: TrashSettings(
          api: widget.api,
          onRestored: (captures) {
            if (mounted && !captures) unawaited(_tree());
          },
        ),
      ),
      actions: [
        ShadButton.outline(
          onPressed: () => Navigator.pop(context),
          child: const Text('关闭'),
        ),
      ],
    ),
  );

  bool _canDrop(TreeDropIntent intent) {
    if (_movingTree || search.text.trim().isNotEmpty) return false;
    final key = '${intent.documentId}:${intent.targetId}:${intent.kind.name}';
    return _dragPlans.putIfAbsent(
      key,
      () => resolveTreeMove(nodes, intent) != null,
    );
  }

  bool _isTreeScope(ApiClient api, Object? account) =>
      mounted &&
      widget.api == api &&
      (widget.authenticatedScope == null ||
          (account != null && widget.authenticatedScope?.call() == account));

  Future<void> _moveTree(
    TreeDropIntent intent, {
    bool chooseParent = false,
  }) async {
    if (_movingTree) return;
    final api = widget.api;
    final account = widget.authenticatedScope?.call();
    if (!_isTreeScope(api, account)) return;
    setState(() {
      _movingTree = true;
      _draggingTree = false;
      _dragPlans.clear();
    });
    try {
      final fresh = await api.get('/api/v1/document-tree') as List;
      if (!_isTreeScope(api, account)) return;
      var plan = resolveTreeMove(fresh, intent);
      if (chooseParent && plan != null) {
        final current = fresh.whereType<Map>().firstWhere(
          (item) => item['id'] == intent.documentId,
        );
        if (current['parentId'] == plan.parentId) plan = null;
      }
      if (plan == null) {
        if (mounted) {
          showKbToast(context, '页面位置已变化，无法执行此次移动。', tone: KbStatusTone.warning);
        }
      } else {
        await api.put(
          '/api/v1/document-tree/${Uri.encodeComponent(intent.documentId)}/position',
          data: {'parentId': plan.parentId, 'position': plan.position},
        );
        if (!_isTreeScope(api, account)) return;
      }
      await _tree(reveal: plan?.parentId);
    } catch (e) {
      if (_isTreeScope(api, account)) {
        await _tree();
        if (_isTreeScope(api, account)) {
          await _showError('移动结果未确认，已尝试重新读取页面树', e);
        }
      }
    } finally {
      if (mounted) {
        setState(() {
          _movingTree = false;
          _dragPlans.clear();
        });
      }
    }
  }

  Future<void> _move(String id) async {
    if (_movingTree) return;
    final api = widget.api;
    final account = widget.authenticatedScope?.call();
    if (!_isTreeScope(api, account)) return;
    try {
      final tree = await api.get('/api/v1/document-tree') as List;
      if (!mounted || !_isTreeScope(api, account)) return;
      final items = flattenDocumentTree(tree, const {});
      final index = items.indexWhere((item) => item.id == id);
      if (index < 0) return;
      final parent = items[index].parentId;
      final excluded = excludedTreeParents(tree, id);
      final destination = await showKbDialog<String>(
        context: context,
        builder: (context) {
          final kb = context.kb;
          Widget option({
            required Key key,
            required String label,
            required bool enabled,
            required double indent,
            required IconData icon,
            required String value,
          }) => Material(
            color: Colors.transparent,
            child: Semantics(
              enabled: enabled,
              button: true,
              child: InkWell(
                key: key,
                borderRadius: kb.borderRadiusMenuItem,
                hoverColor: kb.hover,
                splashFactory: NoSplash.splashFactory,
                onTap: enabled ? () => Navigator.pop(context, value) : null,
                child: Padding(
                  padding: EdgeInsets.fromLTRB(12 + indent, 8, 12, 8),
                  child: Row(
                    children: [
                      Icon(
                        icon,
                        size: 14,
                        color: enabled ? kb.fgMuted : kb.fgFaint,
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Text(
                          label,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: kb.uiTextStyle(
                            fontSize: 13,
                            color: enabled ? kb.fg : kb.fgFaint,
                          ),
                        ),
                      ),
                      if (!enabled)
                        Text(
                          '当前位置',
                          style: kb.uiTextStyle(
                            fontSize: 11,
                            color: kb.fgFaint,
                          ),
                        ),
                    ],
                  ),
                ),
              ),
            ),
          );

          return DocumentDialogFrame(
            key: const ValueKey('move-document-dialog'),
            title: '移动「${items[index].title}」',
            subtitle: '选择新的上级位置',
            width: 440,
            height: 400,
            body: ListView(
              padding: const EdgeInsets.all(10),
              children: [
                option(
                  key: const ValueKey('move-target-root'),
                  label: '工作区顶层',
                  enabled: parent != null,
                  indent: 0,
                  icon: LucideIcons.folderRoot,
                  value: '',
                ),
                for (final item in items)
                  if (!excluded.contains(item.id))
                    option(
                      key: ValueKey('move-target-${item.id}'),
                      label: item.title,
                      enabled: parent != item.id,
                      indent: min(item.depth, 8) * 14.0,
                      icon: item.hasChildren
                          ? LucideIcons.folder
                          : LucideIcons.fileText,
                      value: item.id,
                    ),
              ],
            ),
            actions: [
              ShadButton.outline(
                onPressed: () => Navigator.pop(context),
                child: const Text('取消'),
              ),
            ],
          );
        },
      );
      if (destination == null || !_isTreeScope(api, account)) return;
      await _moveTree(
        TreeDropIntent(
          documentId: id,
          targetId: destination.isEmpty ? null : destination,
          kind: destination.isEmpty ? TreeDropKind.root : TreeDropKind.inside,
        ),
        chooseParent: true,
      );
    } catch (e) {
      if (_isTreeScope(api, account)) await _showError('读取移动目标失败', e);
    }
  }

  Future<void> _copyPageLink(
    String id, {
    String? blockId,
    DocumentSession? linkedDocument,
  }) async {
    final api = widget.api;
    final account = widget.authenticatedScope?.call();
    bool current() =>
        _isTreeScope(api, account) &&
        (linkedDocument == null || linkedDocument == session);
    if (!current()) return;
    final label = blockId == null ? '页面链接' : '块链接';
    try {
      final origin = await api.readWebOrigin();
      if (!current()) return;
      final url = origin.replace(
        pathSegments: ['documents', id],
        queryParameters: blockId == null ? null : {'block': blockId},
      );
      await Clipboard.setData(ClipboardData(text: url.toString()));
      if (mounted && current()) {
        showKbToast(context, '$label已复制');
      }
    } catch (e) {
      if (current()) await _showError('无法复制$label', e);
    }
  }

  Future<void> _showTreeMenu(DocumentTreeItem item, Offset anchor) async {
    final kb = context.kb;
    final overlay =
        Overlay.of(context).context.findRenderObject()! as RenderBox;
    final position = overlay.globalToLocal(anchor);
    PopupMenuItem<_PageTreeAction> menuItem({
      required _PageTreeAction value,
      required IconData icon,
      required String label,
      bool enabled = true,
    }) => PopupMenuItem<_PageTreeAction>(
      value: value,
      enabled: enabled,
      height: 34,
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(icon, size: 14, color: enabled ? kb.fgMuted : kb.fgFaint),
          const SizedBox(width: 8),
          Text(
            label,
            style: kb.uiTextStyle(
              fontSize: 13,
              color: enabled ? kb.fg : kb.fgFaint,
            ),
          ),
        ],
      ),
    );
    final action = await showMenu<_PageTreeAction>(
      context: context,
      color: kb.surface,
      surfaceTintColor: Colors.transparent,
      elevation: 6,
      shape: RoundedRectangleBorder(borderRadius: kb.borderRadiusCard),
      semanticLabel: '页面操作：${item.title}',
      position: RelativeRect.fromSize(position & Size.zero, overlay.size),
      items: [
        PopupMenuItem<_PageTreeAction>(
          enabled: false,
          height: 28,
          child: Text(
            item.title,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: kb.uiTextStyle(
              fontSize: 11.5,
              fontWeight: FontWeight.w500,
              color: kb.fgMuted,
            ),
          ),
        ),
        menuItem(
          value: _PageTreeAction.open,
          icon: LucideIcons.fileText,
          label: '打开页面',
        ),
        menuItem(
          value: _PageTreeAction.createChild,
          icon: LucideIcons.filePlus2,
          label: '新建子页面',
          enabled: !_creating,
        ),
        menuItem(
          value: _PageTreeAction.move,
          icon: LucideIcons.folderInput,
          label: '移动页面',
          enabled: !_movingTree,
        ),
        menuItem(
          value: _PageTreeAction.copyLink,
          icon: LucideIcons.link2,
          label: '复制页面链接',
        ),
      ],
    );
    if (!mounted) return;
    switch (action) {
      case _PageTreeAction.open:
        await _navigate(item.id);
      case _PageTreeAction.createChild:
        await _create(parentId: item.id);
      case _PageTreeAction.move:
        await _move(item.id);
      case _PageTreeAction.copyLink:
        await _copyPageLink(item.id);
      case null:
        break;
    }
  }

  Future<void> _attachments() async {
    final id = widget.documentId;
    if (id == null) return;
    try {
      final assets =
          await widget.api.get('/api/v1/documents/$id/attachments') as List;
      if (!mounted) return;
      await showKbDialog<void>(
        context: context,
        builder: (dialogContext) {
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
                    padding: const EdgeInsets.all(12),
                    itemCount: assets.length,
                    separatorBuilder: (_, _) => const SizedBox(height: 6),
                    itemBuilder: (context, index) {
                      final asset = assets[index] as Map;
                      return Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 12,
                          vertical: 8,
                        ),
                        decoration: BoxDecoration(
                          color: kb.surface,
                          borderRadius: kb.borderRadiusCard,
                          boxShadow: kb.shadowCard,
                        ),
                        child: Row(
                          children: [
                            Icon(
                              LucideIcons.paperclip,
                              size: 14,
                              color: kb.fgMuted,
                            ),
                            const SizedBox(width: 8),
                            Expanded(
                              child: Text(
                                '${asset['fileName']}',
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: kb.uiTextStyle(fontSize: 13),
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
                                  if (location == null) return;
                                  final bytes = await AssetService(widget.api)
                                      .read(asset['id'] as String);
                                  await XFile.fromData(bytes)
                                      .saveTo(location.path);
                                } catch (e) {
                                  await _showError('下载附件失败', e);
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
                    if (file == null || !mounted) return;
                    final length = await file.length();
                    if (length == 0 || length > AssetService.maxUploadBytes) {
                      throw const FormatException('请选择不超过 6 MiB 的非空附件。');
                    }
                    final asset = await AssetService(widget.api).upload(
                      filename: file.name,
                      mimeType: file.mimeType ?? 'application/octet-stream',
                      bytes: await file.readAsBytes(),
                      kind: 'attachment',
                    );
                    await widget.api.post(
                      '/api/v1/documents/$id/attachments',
                      data: {'assetId': asset['id']},
                    );
                    if (mounted) await _attachments();
                  } catch (e) {
                    await _showError('添加附件失败', e);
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
    } catch (e) {
      await _showError('加载附件失败', e);
    }
  }

  Future<void> _create({String? parentId, String initialTitle = ''}) async {
    final api = widget.api;
    final account = widget.authenticatedScope?.call();
    final previous = session;
    if (_creating ||
        !_isTreeScope(api, account) ||
        !await canLeave(keepLocked: true)) {
      return;
    }
    if (!_isTreeScope(api, account) || _creating) {
      if (mounted && session == previous && _editingLocked) {
        await resumeEditing();
      }
      return;
    }
    setState(() => _creating = true);
    final title = String.fromCharCodes(initialTitle.trim().runes.take(200));
    final key = (account: account, parent: parentId, title: title);
    final operationId = _createOperations.putIfAbsent(key, _uuid);
    try {
      final doc = Map<String, dynamic>.from(
        await api.post(
          '/api/v1/documents',
          data: {
            'operationId': operationId,
            'title': title,
            'parentId': ?parentId,
            'content': {
              'schemaVersion': 4,
              'editor': {
                'type': 'doc',
                'content': [
                  {
                    'type': 'paragraph',
                    'attrs': {'blockId': operationId},
                  },
                ],
              },
            },
          },
        ) as Map,
      );
      final id = doc['id'] as String;
      if (!_isTreeScope(api, account)) return;
      _createOperations.remove(key);
      if (parentId != null) _revealTreeItem(parentId, expand: true);
      if (search.text.isNotEmpty) search.clear();
      _focusCreatedDocument = id;
      widget.onOpenDocument(id);
      unawaited(_tree(reveal: parentId));
    } catch (e) {
      if (mounted && _isTreeScope(api, account)) {
        final code = e is ApiException ? e.statusCode : null;
        final rejected =
            code != null &&
            code >= 400 &&
            code < 500 &&
            code != 401 &&
            code != 408 &&
            code != 429;
        if (rejected) _createOperations.remove(key);
        showKbToast(
          context,
          rejected ? '新建页面失败，请检查目标后重试。' : '新建结果未确认。再次选择同一位置可重试。',
          tone: KbStatusTone.danger,
        );
      }
    } finally {
      if (mounted) {
        setState(() => _creating = false);
        if (session == previous && _editingLocked) await resumeEditing();
      }
    }
  }

  Future<bool> prepareExternalWrite(String documentId) async {
    final current = session;
    if (current == null || widget.documentId != documentId) return true;
    if (_uploading ||
        current.composing ||
        editorController.operationInProgress) {
      return false;
    }
    await current.save();
    if (!mounted || session != current) return false;
    if (!current.dirty && current.status == SaveStatus.saved) return true;
    showKbToast(context, '请先处理当前文档未保存的修改。', tone: KbStatusTone.warning);
    return false;
  }

  Future<AgentInsertResult> insertAgentAnswer(
    String documentId,
    String markdown,
    AgentInsertMode mode,
    AgentExcerpt? excerpt,
  ) async {
    if (session?.id != documentId || _editingLocked || _uploading) {
      return AgentInsertResult.unavailable;
    }
    return editorController.insertAgentAnswer(markdown, mode, excerpt);
  }

  Future<void> _askAgentDiagram(DocumentSession current, String blockId) async {
    if (_editingLocked ||
        session != current ||
        !await prepareExternalWrite(current.id)) {
      return;
    }
    if (!mounted || session != current) return;
    if (!_containsAgentDiagram(current.confirmed.content['editor'], blockId)) {
      showKbToast(context, '图表已变更，请重新选择。', tone: KbStatusTone.warning);
      return;
    }
    widget.onAskAgentDiagram?.call(
      ReplaceArticleDiagram(current.id, current.revision, blockId),
    );
  }

  Future<void> refreshAfterAgent(String documentId) async {
    if (!mounted ||
        widget.documentId != documentId ||
        _editingLocked ||
        session?.dirty != false) {
      return;
    }
    final current = session;
    if (current == null || current.composing) return;
    setState(() => _editingLocked = true);
    try {
      final snapshot = await editorController.requestDocumentSnapshot(
        freeze: true,
      );
      if (!mounted ||
          widget.documentId != documentId ||
          session != current ||
          snapshot == null) {
        return;
      }
      current.change(title: snapshot.title, editor: snapshot.content);
      if (!current.dirty) await _open();
    } finally {
      if (mounted && session == current) await resumeEditing();
    }
  }

  /// Called by the workspace before changing route, closing the window or quitting.
  Future<void> resumeEditing() async {
    await editorController.resumeEditing();
    if (mounted) setState(() => _editingLocked = false);
  }

  Future<bool> canLeave({bool keepLocked = false}) async {
    if (_editingLocked) return false;
    if (_uploading || _creating || _importing) {
      if (mounted) {
        showKbToast(context, '请等待当前操作完成', tone: KbStatusTone.warning);
      }
      return false;
    }
    final s = session;
    if (s == null) return true;
    if (s.composing) {
      if (mounted) {
        showKbToast(context, '请先完成输入法组合输入', tone: KbStatusTone.warning);
      }
      return false;
    }
    if (mounted) setState(() => _editingLocked = true);
    var leave = false;
    try {
      final snapshot = await editorController.requestDocumentSnapshot(
        freeze: true,
      );
      if (snapshot != null) {
        if (snapshot.dirty != false || s.dirty) {
          s.change(title: snapshot.title, editor: snapshot.content);
        }
      } else if (editorController.isOpen ||
          editorController.operationInProgress ||
          s.composing) {
        if (mounted) {
          showKbToast(context, '请等待正文编辑器或附件操作完成', tone: KbStatusTone.warning);
        }
        return false;
      }
      if (s.status == SaveStatus.saving) await s.save();
      if (!mounted) return false;
      if (!s.dirty && !s.composing) {
        leave = true;
        return true;
      }
      if (s.composing) {
        if (mounted) {
          showKbToast(context, '请先完成输入法组合输入', tone: KbStatusTone.warning);
        }
        return false;
      }
      final choice = await showKbDialog<String>(
        context: context,
        builder: (context) => DocumentDialogFrame(
          title: '文档尚未保存',
          width: 440,
          body: Padding(
            padding: const EdgeInsets.all(20),
            child: Text(
              '保存后继续，或放弃当前窗口中的修改。',
              style: context.kb.uiTextStyle(fontSize: 13.5, height: 1.55),
            ),
          ),
          actions: [
            ShadButton.outline(
              onPressed: () => Navigator.pop(context, 'cancel'),
              child: const Text('返回编辑'),
            ),
            ShadButton.ghost(
              onPressed: () => Navigator.pop(context, 'discard'),
              child: const Text('放弃修改'),
            ),
            ShadButton(
              onPressed: () => Navigator.pop(context, 'save'),
              child: const Text('保存并继续'),
            ),
          ],
        ),
      );
      if (choice == 'discard') {
        leave = true;
        return true;
      }
      if (choice != 'save') return false;
      await s.save();
      leave = !s.dirty && s.status == SaveStatus.saved;
      return leave;
    } finally {
      if (!leave || !keepLocked) await resumeEditing();
    }
  }

  Future<void> _navigate(String id, {String? blockId}) async {
    WorkspaceMobileDrawerScope.maybeOf(context)?.closeDrawer();
    if (id == widget.documentId) {
      if (session == null) {
        await _open();
      } else if (blockId != null &&
          session?.composing == false &&
          !_editingLocked) {
        await editorController.focusBlock(blockId, highlight: true);
      }
      return;
    }
    if (!await canLeave(keepLocked: true) || !mounted) return;
    if (blockId != null && widget.onOpenDocumentBlock != null) {
      widget.onOpenDocumentBlock!(id, blockId);
    } else {
      widget.onOpenDocument(id);
    }
  }

  Future<void> _peekReference(String id, [String? block]) async {
    final api = widget.api;
    final scope = widget.authenticatedScope;
    final account = scope?.call();
    if (!_isTreeScope(api, account) ||
        _editingLocked ||
        session?.composing == true ||
        ModalRoute.of(context)?.isCurrent == false) {
      return;
    }
    final target = await showKbDialog<DocumentReference>(
      context: context,
      builder: (_) => DocumentReferenceDialog(
        api: api,
        target: (documentId: id, blockId: block),
        pathFor: (id) => documentLocationLabel(nodes, id),
        authenticatedScope: scope == null
            ? null
            : () => _isTreeScope(api, account) ? account : null,
      ),
    );
    if (target != null && _isTreeScope(api, account)) {
      await _navigate(target.documentId, blockId: target.blockId);
    }
  }

  Widget _buildSaveStatusIndicator(DocumentSession s, {bool compact = false}) {
    final kb = context.kb;
    const labels = {
      SaveStatus.saved: '已保存',
      SaveStatus.dirty: '未保存',
      SaveStatus.saving: '保存中',
      SaveStatus.conflict: '版本冲突',
      SaveStatus.unknown: '保存结果未知',
      SaveStatus.error: '保存失败',
    };
    final label = labels[s.status]!;
    final tone = switch (s.status) {
      SaveStatus.saved => KbStatusTone.neutral,
      SaveStatus.dirty => KbStatusTone.warning,
      SaveStatus.saving => KbStatusTone.primary,
      SaveStatus.conflict ||
      SaveStatus.unknown ||
      SaveStatus.error => KbStatusTone.danger,
    };
    final Widget indicator = switch (s.status) {
      SaveStatus.saved => Icon(
        LucideIcons.check,
        key: const ValueKey(SaveStatus.saved),
        size: 13,
        color: kb.fgFaint.withValues(alpha: 0.75),
      ),
      SaveStatus.dirty => KbBreathingDot(
        key: const ValueKey(SaveStatus.dirty),
        color: kb.fgFaint,
        size: 6,
        breathing: false,
      ),
      SaveStatus.saving => KbBreathingDot(
        key: const ValueKey(SaveStatus.saving),
        color: kb.accent,
        size: 6.5,
        breathing: true,
      ),
      SaveStatus.conflict ||
      SaveStatus.unknown ||
      SaveStatus.error => KbStatusPill(
        key: ValueKey(s.status),
        label: label,
        tone: tone,
        icon: null,
        showDot: true,
        breathing: false,
        padding: compact
            ? const EdgeInsets.symmetric(horizontal: 6, vertical: 2.5)
            : const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
      ),
    };
    VoidCallback? onTap = switch (s.status) {
      SaveStatus.dirty || SaveStatus.error || SaveStatus.unknown => s.save,
      SaveStatus.conflict => () => _resolveConflict(s),
      _ => null,
    };
    final tooltip = switch (s.status) {
      SaveStatus.saved => '修改已保存到服务器',
      SaveStatus.dirty => '点击立即保存（⌘S）',
      SaveStatus.saving => '正在自动保存…',
      SaveStatus.conflict => '点击查看并解决冲突',
      _ => label,
    };

    return Semantics(
      container: true,
      excludeSemantics: true,
      label: '保存状态：$label',
      button: onTap != null,
      child: Tooltip(
        message: tooltip,
        child: MouseRegion(
          cursor: onTap != null
              ? SystemMouseCursors.click
              : SystemMouseCursors.basic,
          child: GestureDetector(
            onTap: onTap,
            child: AnimatedSwitcher(
              duration: KbMotion.fastOf(context),
              switchInCurve: KbMotion.curve,
              switchOutCurve: KbMotion.curve,
              child: indicator,
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildMoreMenu(
    DocumentSession s, {
    double buttonSize = 30,
    double iconSize = 16,
  }) {
    final kb = context.kb;
    void runAction(VoidCallback action) {
      _moreMenuController.hide();
      action();
    }

    return ShadPopover(
      controller: _moreMenuController,
      padding: const EdgeInsets.all(6),
      decoration: ShadDecoration(
        color: kb.surface,
        shadows: kb.shadowOverlay,
        border: ShadBorder.all(radius: kb.borderRadiusCard, width: 0),
      ),
      popover: (_) => SizedBox(
        width: 224,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            DocumentMenuItem(
              icon: LucideIcons.history,
              label: '历史版本',
              onPressed: () => runAction(_history),
            ),
            DocumentMenuItem(
              icon: LucideIcons.download,
              label: '导出此页',
              onPressed: () => runAction(() => _exportPage(s)),
            ),
            DocumentMenuItem(
              icon: LucideIcons.fileCode,
              label: '导出 Markdown',
              onPressed: () => runAction(_exportMarkdown),
            ),
            DocumentMenuItem(
              icon: LucideIcons.folderInput,
              label: '移动页面',
              onPressed: () => runAction(() => _move(s.id)),
            ),
            DocumentMenuItem(
              icon: LucideIcons.link2,
              label: '复制页面链接',
              onPressed: () => runAction(() => _copyPageLink(s.id)),
            ),
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 4),
              child: Divider(height: 1, thickness: 1, color: kb.line),
            ),
            DocumentMenuItem(
              icon: LucideIcons.search,
              label: '查找与替换',
              shortcut: '⌘F',
              enabled: _canFindReplace,
              onPressed: () => runAction(() {
                if (session == s) unawaited(openFindReplace());
              }),
            ),
            DocumentMenuItem(
              icon: LucideIcons.keyboard,
              label: '键盘快捷键',
              enabled: !s.composing,
              onPressed: () => runAction(() {
                if (session == s && !s.composing) {
                  unawaited(showKeyboardShortcuts(context));
                }
              }),
            ),
            DocumentMenuItem(
              icon: LucideIcons.paperclip,
              label: '文档附件',
              onPressed: () => runAction(_attachments),
            ),
            DocumentMenuItem(
              icon: LucideIcons.arrowLeftRight,
              label: '反向链接',
              onPressed: () => runAction(_backlinks),
            ),
            if (widget.onOpenBlog != null)
              DocumentMenuItem(
                icon: LucideIcons.globe,
                label: '发布到博客',
                onPressed: () => runAction(() async {
                  if (await canLeave(keepLocked: true) && mounted) {
                    widget.onOpenBlog?.call(widget.documentId!);
                  }
                }),
              ),
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 4),
              child: Divider(height: 1, thickness: 1, color: kb.line),
            ),
            DocumentMenuItem(
              icon: LucideIcons.trash2,
              label: '移到回收站',
              danger: true,
              onPressed: () => runAction(_trashCurrent),
            ),
          ],
        ),
      ),
      child: DocumentIconButton(
        tooltip: '更多操作',
        icon: LucideIcons.ellipsis,
        size: buttonSize,
        iconSize: iconSize,
        onPressed: _moreMenuController.toggle,
      ),
    );
  }

  Widget _buildDocumentTopbar(
    DocumentSession s,
    List<Map<String, dynamic>> visibleAncestors,
  ) {
    final kb = context.kb;
    if (_focusMode) {
      return WindowDragArea(
        child: Container(
          height: kMacTitlebarHeight,
          padding: const EdgeInsets.symmetric(horizontal: 16),
          child: Row(
            children: [
              const Spacer(),
              ShadButton.secondary(
                size: ShadButtonSize.sm,
                decoration: ShadDecoration(
                  shadows: kb.shadowCard,
                  border: ShadBorder.all(
                    radius: kb.borderRadiusControl,
                    width: 0,
                  ),
                ),
                onPressed: () => setState(() => _focusMode = false),
                leading: Icon(
                  LucideIcons.minimize2,
                  size: 13.5,
                  color: kb.fgMuted,
                ),
                child: const Text('退出专注'),
              ),
            ],
          ),
        ),
      );
    }

    return WindowDragArea(
      child: LayoutBuilder(
        builder: (context, constraints) {
          final compact = constraints.maxWidth < 360;
          final horizontalPadding = compact ? 8.0 : 16.0;
          final beforeStatusGap = compact ? 4.0 : 12.0;
          final afterStatusGap = compact ? 4.0 : 8.0;
          final buttonGap = compact ? 0.0 : 2.0;
          final buttonSize = compact ? 26.0 : 30.0;
          final iconSize = compact ? 15.0 : 16.0;
          final shownAncestors = compact
              ? const <Map<String, dynamic>>[]
              : visibleAncestors;

          return Container(
            height: kMacTitlebarHeight,
            padding: EdgeInsets.symmetric(horizontal: horizontalPadding),
            decoration: BoxDecoration(
              color: kb.paper,
              border: Border(
                bottom: BorderSide(color: kb.line.withValues(alpha: 0.55)),
              ),
            ),
            child: Row(
              children: [
                const WorkspaceMobileDrawerButton(),
                if (widget.hideSidebar &&
                    widget.sidebarHeader != null) ...const [
                  MacTrafficLightSpacer(),
                  SizedBox(width: 44),
                ],
                Expanded(
                  child: Row(
                    children: [
                      for (final ancestor in shownAncestors) ...[
                        Flexible(
                          child: Tooltip(
                            message: (ancestor['title'] as String).isEmpty
                                ? '无标题'
                                : ancestor['title'] as String,
                            child: InkWell(
                              borderRadius: kb.borderRadiusMenuItem,
                              hoverColor: kb.hover,
                              splashFactory: NoSplash.splashFactory,
                              onTap: () => _navigate(ancestor['id'] as String),
                              child: Padding(
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 5,
                                  vertical: 4,
                                ),
                                child: Text(
                                  (ancestor['title'] as String).isEmpty
                                      ? '无标题'
                                      : ancestor['title'] as String,
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: kb.uiTextStyle(
                                    fontSize: 13,
                                    color: kb.fgMuted,
                                  ),
                                ),
                              ),
                            ),
                          ),
                        ),
                        Padding(
                          padding: const EdgeInsets.symmetric(horizontal: 2),
                          child: Text(
                            '/',
                            style: kb.uiTextStyle(
                              fontSize: 13,
                              color: kb.fgFaint,
                            ),
                          ),
                        ),
                      ],
                      Flexible(
                        child: Padding(
                          padding: EdgeInsets.symmetric(
                            horizontal: compact ? 2 : 4,
                          ),
                          child: Text(
                            s.current.title.isEmpty ? '无标题' : s.current.title,
                            key: const ValueKey('document-breadcrumb-title'),
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: kb.uiTextStyle(
                              fontSize: 13,
                              fontWeight: FontWeight.w500,
                              color: kb.fg,
                            ),
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
                SizedBox(width: beforeStatusGap),
                _buildSaveStatusIndicator(s, compact: compact),
                SizedBox(width: afterStatusGap),
                DocumentIconButton(
                  tooltip: '专注模式',
                  icon: LucideIcons.maximize2,
                  size: buttonSize,
                  iconSize: iconSize,
                  onPressed: () {
                    _moreMenuController.hide();
                    setState(() => _focusMode = true);
                  },
                ),
                if (buttonGap > 0) SizedBox(width: buttonGap),
                DocumentIconButton(
                  tooltip: '页面目录',
                  icon: LucideIcons.listTree,
                  active: _outlineOpen,
                  size: buttonSize,
                  iconSize: iconSize,
                  onPressed: () => setState(() => _outlineOpen = !_outlineOpen),
                ),
                if (buttonGap > 0) SizedBox(width: buttonGap),
                DocumentIconButton(
                  tooltip: '收藏',
                  icon: LucideIcons.star,
                  active: favorite,
                  activeColor: kb.warning,
                  size: buttonSize,
                  iconSize: iconSize,
                  onPressed: _toggleFavorite,
                ),
                if (buttonGap > 0) SizedBox(width: buttonGap),
                DocumentIconButton(
                  tooltip: '询问助手',
                  icon: LucideIcons.sparkles,
                  size: buttonSize,
                  iconSize: iconSize,
                  onPressed: () => widget.onOpenAgent(widget.documentId!),
                ),
                if (buttonGap > 0) SizedBox(width: buttonGap),
                _buildMoreMenu(s, buttonSize: buttonSize, iconSize: iconSize),
              ],
            ),
          );
        },
      ),
    );
  }

  Widget _buildInlineAlert({
    required String message,
    required bool destructive,
    required List<Widget> actions,
  }) {
    return KbBanner(
      message: message,
      tone: destructive ? KbStatusTone.danger : KbStatusTone.warning,
      trailing: actions.isEmpty
          ? null
          : Wrap(spacing: 6, runSpacing: 4, children: actions),
    );
  }

  Widget _buildDocumentLoadingSkeleton() {
    final kb = context.kb;
    return KbSkeleton(
      enabled: true,
      child: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 720),
          child: Padding(
            padding: const EdgeInsets.fromLTRB(40, 48, 40, 48),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  '正在载入文档标题与正文内容',
                  style: kb.serifTextStyle(
                    fontSize: 28,
                    fontWeight: FontWeight.w600,
                  ),
                ),
                const SizedBox(height: 24),
                Text(
                  '第一段正文内容正在加载中，请稍候片刻以便同步最新修订版本。',
                  style: kb.uiTextStyle(fontSize: 15, height: 1.8),
                ),
                const SizedBox(height: 12),
                Text(
                  '第二段正文内容占位，保持温润纸感与安静阅读节奏。',
                  style: kb.uiTextStyle(fontSize: 15, height: 1.8),
                ),
                const SizedBox(height: 12),
                Text(
                  '第三段简短占位文本。',
                  style: kb.uiTextStyle(fontSize: 15, height: 1.8),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  @override
  void dispose() {
    generation++;
    session?.dispose();
    _moreMenuController.dispose();
    search.dispose();
    _treeScroll.dispose();
    for (final focus in _treeFocus.values) {
      focus.dispose();
    }
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final s = session;
    final treeItems = flattenDocumentTree(
      nodes,
      collapsedNodes,
      filtered: search.text.trim().isNotEmpty,
    );
    final ancestors = documentAncestors(nodes, widget.documentId);
    final visibleAncestors = ancestors.length > 2
        ? ancestors.sublist(ancestors.length - 2)
        : ancestors;
    final kb = context.kb;

    final sidebarWidget = Material(
      color: kb.sidebar,
      child: Column(
        children: [
          if (widget.sidebarHeader != null) widget.sidebarHeader!,
          Padding(
            padding: const EdgeInsets.fromLTRB(10, 8, 8, 6),
            child: Row(
              children: [
                Expanded(
                  child: widget.sidebarHeader != null
                      ? Padding(
                          padding: const EdgeInsets.only(left: 6),
                          child: Text(
                            '页面',
                            style: kb.uiTextStyle(
                              fontSize: 11.5,
                              fontWeight: FontWeight.w500,
                              color: kb.fgMuted,
                            ),
                          ),
                        )
                      : Container(
                          height: 30,
                          decoration: BoxDecoration(
                            color: kb.surface,
                            borderRadius: kb.borderRadiusControl,
                            boxShadow: kb.shadowCard,
                          ),
                          padding: const EdgeInsets.symmetric(horizontal: 8),
                          child: Row(
                            children: [
                              Icon(
                                LucideIcons.search,
                                size: 13.5,
                                color: kb.fgFaint,
                              ),
                              const SizedBox(width: 6),
                              Expanded(
                                child: TextField(
                                  controller: search,
                                  decoration: InputDecoration(
                                    hintText: '搜索文档',
                                    hintStyle: kb.uiTextStyle(
                                      fontSize: 12.5,
                                      color: kb.fgFaint,
                                    ),
                                    isDense: true,
                                    filled: false,
                                    border: InputBorder.none,
                                    enabledBorder: InputBorder.none,
                                    focusedBorder: InputBorder.none,
                                    contentPadding: EdgeInsets.zero,
                                  ),
                                  style: kb.uiTextStyle(fontSize: 12.5),
                                  onSubmitted: (_) => _tree(),
                                ),
                              ),
                            ],
                          ),
                        ),
                ),
                if (widget.onShowAllDocuments != null)
                  ShadButton.ghost(
                    size: ShadButtonSize.sm,
                    padding: const EdgeInsets.symmetric(horizontal: 7),
                    onPressed: widget.onShowAllDocuments,
                    child: Text(
                      '全部',
                      style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted),
                    ),
                  ),
                PopupMenuButton<String>(
                  tooltip: '文档操作',
                  color: kb.surface,
                  surfaceTintColor: Colors.transparent,
                  shape: RoundedRectangleBorder(
                    borderRadius: kb.borderRadiusCard,
                  ),
                  padding: EdgeInsets.zero,
                  constraints: const BoxConstraints.tightFor(
                    width: 28,
                    height: 28,
                  ),
                  icon: Icon(LucideIcons.ellipsis, size: 15, color: kb.fgMuted),
                  onSelected: (value) {
                    if (value == 'import') _importMarkdown();
                    if (value == 'importHtml') _importHtml();
                    if (value == 'trash') _trash();
                  },
                  itemBuilder: (context) => [
                    PopupMenuItem(
                      value: 'import',
                      height: 34,
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Icon(LucideIcons.fileUp, size: 14, color: kb.fgMuted),
                          const SizedBox(width: 8),
                          const Text('导入 Markdown'),
                        ],
                      ),
                    ),
                    PopupMenuItem(
                      value: 'importHtml',
                      height: 34,
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Icon(LucideIcons.code, size: 14, color: kb.fgMuted),
                          const SizedBox(width: 8),
                          const Text('导入 HTML'),
                        ],
                      ),
                    ),
                    PopupMenuItem(
                      value: 'trash',
                      height: 34,
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Icon(LucideIcons.trash2, size: 14, color: kb.fgMuted),
                          const SizedBox(width: 8),
                          const Text('回收站'),
                        ],
                      ),
                    ),
                  ],
                ),
                DocumentIconButton(
                  onPressed: _creating ? null : _create,
                  icon: _creating ? LucideIcons.loaderCircle : LucideIcons.plus,
                  size: 28,
                  iconSize: 15,
                  tooltip: _creating ? '正在新建页面' : '新建文档',
                ),
              ],
            ),
          ),
          if (widget.sidebarHeader == null)
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 4, 12, 5),
              child: Align(
                alignment: Alignment.centerLeft,
                child: Text(
                  '页面',
                  style: kb.uiTextStyle(
                    fontSize: 11,
                    fontWeight: FontWeight.w500,
                    color: kb.fgMuted,
                  ),
                ),
              ),
            ),
          Expanded(
            child: Semantics(
              container: true,
              label: '页面树滚动区域',
              child: ListView(
                controller: _treeScroll,
                itemExtent: _treeRowHeight,
                padding: const EdgeInsets.symmetric(horizontal: 8),
                children: _treeWidgets(treeItems),
              ),
            ),
          ),
          if (_keyboardDragId != null)
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
              child: Semantics(
                liveRegion: true,
                child: Text(
                  _keyboardMoveHint(treeItems),
                  style: kb.uiTextStyle(fontSize: 11.5, color: kb.fgMuted),
                ),
              ),
            ),
          if (_draggingTree && search.text.trim().isEmpty)
            DragTarget<String>(
              onWillAcceptWithDetails: (details) => _canDrop(
                TreeDropIntent(
                  documentId: details.data,
                  kind: TreeDropKind.root,
                ),
              ),
              onAcceptWithDetails: (details) => _moveTree(
                TreeDropIntent(
                  documentId: details.data,
                  kind: TreeDropKind.root,
                ),
              ),
              builder: (context, candidates, rejected) {
                final active = candidates.isNotEmpty;
                return Container(
                  margin: const EdgeInsets.symmetric(
                    horizontal: 8,
                    vertical: 6,
                  ),
                  padding: const EdgeInsets.symmetric(
                    horizontal: 12,
                    vertical: 8,
                  ),
                  decoration: BoxDecoration(
                    borderRadius: kb.borderRadiusMenuItem,
                    color: active ? kb.subtle : kb.surface,
                    border: active ? Border.all(color: kb.primary) : null,
                    boxShadow: kb.shadowCard,
                  ),
                  child: Row(
                    children: [
                      Icon(
                        LucideIcons.folderUp,
                        size: 14,
                        color: active ? kb.fg : kb.fgMuted,
                      ),
                      const SizedBox(width: 8),
                      Text(
                        '移到根目录',
                        style: kb.uiTextStyle(
                          fontSize: 12,
                          color: active ? kb.fg : kb.fgMuted,
                        ),
                      ),
                    ],
                  ),
                );
              },
            ),
          if (widget.sidebarFooter != null) widget.sidebarFooter!,
        ],
      ),
    );

    final compact = isCompactViewport(context);
    final bodyColumn = ColoredBox(
      key: const ValueKey('writing-canvas'),
      color: kb.paper,
      child: Column(
        children: [
          if (error != null)
            _buildInlineAlert(
              message: error!,
              destructive: true,
              actions: [
                ShadButton.outline(
                  size: ShadButtonSize.sm,
                  onPressed: () {
                    _tree();
                    if (session == null) _open();
                  },
                  child: const Text('重试'),
                ),
              ],
            ),
          if (loading)
            Expanded(child: _buildDocumentLoadingSkeleton())
          else if (widget.showAllDocuments && s == null)
            Expanded(
              child: AllDocumentsView(
                api: widget.api,
                tree: nodes,
                onOpenDocument: _navigate,
                onPeekDocument: _peekReference,
                onCreate: _create,
              ),
            )
          else if (s == null)
            Expanded(
              child: WorkspaceHome(
                api: widget.api,
                onCreate: _create,
                onImport: _importMarkdown,
                onImportHtml: _importHtml,
                onOpenDocument: _navigate,
                onQuickCapture: widget.onQuickCapture,
                onOpenCaptures: widget.onOpenCaptures,
                onShowAllDocuments: widget.onShowAllDocuments == null
                    ? null
                    : () {
                        WorkspaceMobileDrawerScope.maybeOf(context)
                            ?.closeDrawer();
                        widget.onShowAllDocuments!();
                      },
                onOpenCapture: widget.onOpenCapture,
              ),
            )
          else ...[
            _buildDocumentTopbar(s, visibleAncestors),
            if (s.status == SaveStatus.conflict ||
                s.status == SaveStatus.unknown ||
                s.status == SaveStatus.error)
              _buildInlineAlert(
                message: s.status == SaveStatus.conflict
                    ? '服务器版本已改变。当前修改仍保留在窗口中。${s.serverVersion == null ? '' : ' 服务器标题：${s.serverVersion!.title}'}'
                    : '当前修改仍保留。请检查连接后重试。',
                destructive: s.status != SaveStatus.unknown,
                actions: [
                  ShadButton.outline(
                    size: ShadButtonSize.sm,
                    onPressed: () => Clipboard.setData(
                      ClipboardData(
                        text: jsonEncode({
                          'title': s.current.title,
                          'content': s.current.content,
                        }),
                      ),
                    ),
                    child: const Text('复制当前内容'),
                  ),
                  if (s.status != SaveStatus.conflict)
                    ShadButton(
                      size: ShadButtonSize.sm,
                      onPressed: () => s.save(),
                      child: const Text('重试'),
                    ),
                  if (s.status == SaveStatus.conflict)
                    ShadButton(
                      size: ShadButtonSize.sm,
                      onPressed: () => _resolveConflict(s),
                      child: const Text('查看并解决冲突'),
                    ),
                ],
              ),
            Expanded(
              child: EditorView(
                key: ObjectKey(s),
                documentId: widget.documentId!,
                title: s.current.title,
                showTitle: true,
                controller: editorController,
                initialBlockId: widget.initialBlockId,
                content: Map<String, dynamic>.from(
                  s.current.content['editor'] as Map,
                ),
                onTitleChanged: (value) => s.change(title: value),
                onChanged: (value) => s.change(editor: value),
                onComposingChanged: _editorCompositionChanged,
                onOpenedBaseline: (baseline) => s.syncEditorBaseline(
                  title: baseline.title,
                  editor: baseline.content,
                ),
                onAvailabilityChanged: (available) {
                  if (available &&
                      session == s &&
                      _focusCreatedDocument == s.id) {
                    _focusCreatedDocument = null;
                    unawaited(editorController.focusTitle());
                  }
                },
                onSave: s.save,
                onAskAgent: widget.onAskAgentSelection == null
                    ? null
                    : (excerpt) => widget.onAskAgentSelection!(s.id, excerpt),
                onAskAgentDiagram: widget.onAskAgentDiagram == null
                    ? null
                    : (id) => _askAgentDiagram(s, id),
                onInternalLink: (id, block) => _navigate(id, blockId: block),
                onPeekInternalLink: _peekReference,
                referencePreviewApi: widget.api,
                onCopyBlockLink: (blockId) =>
                    _copyPageLink(s.id, blockId: blockId, linkedDocument: s),
                onOpenLink: (uri) =>
                    launchUrl(uri, mode: LaunchMode.externalApplication),
              ),
            ),
          ],
        ],
      ),
    );

    final mainContent = compact && _outlineOpen && !_focusMode && s != null
        ? Stack(
            key: const ValueKey('document-main'),
            fit: StackFit.expand,
            children: [
              bodyColumn,
              Positioned.fill(
                child: GestureDetector(
                  behavior: HitTestBehavior.opaque,
                  onTap: () => setState(() => _outlineOpen = false),
                  child: ColoredBox(color: kb.scrim),
                ),
              ),
              Positioned(
                top: 0,
                bottom: 0,
                right: 0,
                width: (MediaQuery.sizeOf(context).width * 0.82).clamp(
                  240.0,
                  296.0,
                ),
                child: DecoratedBox(
                  decoration: BoxDecoration(
                    color: kb.panel,
                    boxShadow: kb.shadowOverlay,
                  ),
                  child: DocumentOutlinePanel(
                    content: Map<String, dynamic>.from(
                      s.current.content['editor'] as Map,
                    ),
                    onOpen: (id) {
                      setState(() => _outlineOpen = false);
                      unawaited(editorController.focusBlock(id));
                    },
                    onClose: () => setState(() => _outlineOpen = false),
                  ),
                ),
              ),
            ],
          )
        : Row(
            key: const ValueKey('document-main'),
            children: [
              Expanded(child: bodyColumn),
              if (_outlineOpen && !_focusMode && s != null)
                SizedBox(
                  width: 280,
                  child: DocumentOutlinePanel(
                    content: Map<String, dynamic>.from(
                      s.current.content['editor'] as Map,
                    ),
                    onOpen: (id) => editorController.focusBlock(id),
                    onClose: () => setState(() => _outlineOpen = false),
                  ),
                ),
            ],
          );

    return EnsureDocumentShadTheme(
      child: CallbackShortcuts(
        bindings: {
          const SingleActivator(
            LogicalKeyboardKey.keyF,
            meta: true,
            shift: true,
          ): toggleFocusMode,
          const SingleActivator(LogicalKeyboardKey.keyS, meta: true): () {
            session?.save();
          },
        },
        child: widget.sidebarHeader != null
            ? WorkspaceSidebarFrame(
                hidden: _focusMode || widget.hideSidebar,
                sidebar: sidebarWidget,
                content: mainContent,
              )
            : Row(
                children: [
                  if (!_focusMode && !widget.hideSidebar)
                    SizedBox(width: 240, child: sidebarWidget),
                  Expanded(child: mainContent),
                ],
              ),
      ),
    );
  }

  void _revealTreeItem(String id, {bool expand = false}) {
    final parents = <String, String?>{
      for (final node in nodes.whereType<Map>())
        node['id'] as String: node['parentId'] as String?,
    };
    final seen = <String>{};
    var cursor = expand ? id : parents[id];
    while (cursor != null && seen.add(cursor)) {
      collapsedNodes.remove(cursor);
      cursor = parents[cursor];
    }
  }

  void _toggleTreeItem(String id) => setState(() {
    if (!collapsedNodes.add(id)) collapsedNodes.remove(id);
  });

  void _clearKeyboardDrop() {
    if (_keyboardDragId == null) return;
    setState(() {
      _keyboardDragId = null;
      _keyboardDrop = null;
    });
  }

  void _showTreeItem(
    List<DocumentTreeItem> items,
    int index, {
    required bool focus,
  }) {
    if (!_treeScroll.hasClients) return;
    final position = _treeScroll.position;
    final top = index * _treeRowHeight;
    final low = top + _treeRowHeight - position.viewportDimension;
    final offset = position.pixels
        .clamp(low, top)
        .clamp(0.0, position.maxScrollExtent);
    if (offset != position.pixels) _treeScroll.jumpTo(offset);
    if (!focus) return;
    final target = _treeFocus[items[index].id];
    if (target?.context != null) {
      target!.requestFocus();
    } else {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) _treeFocus[items[index].id]?.requestFocus();
      });
    }
  }

  KeyEventResult _stepKeyboardDrop(
    List<DocumentTreeItem> items,
    int index,
    LogicalKeyboardKey key,
  ) {
    final source = items[index];
    final destination = items.indexWhere(
      (item) => item.id == _keyboardDrop?.targetId,
    );
    final cursor = destination == -1 ? index : destination;
    if (key == LogicalKeyboardKey.arrowUp ||
        key == LogicalKeyboardKey.arrowDown) {
      final step = key == LogicalKeyboardKey.arrowUp ? -1 : 1;
      for (
        var next = cursor + step;
        next >= 0 && next < items.length;
        next += step
      ) {
        final intent = TreeDropIntent(
          documentId: source.id,
          targetId: items[next].id,
          kind: step < 0 ? TreeDropKind.before : TreeDropKind.after,
        );
        if (!_canDrop(intent)) continue;
        setState(() => _keyboardDrop = intent);
        _showTreeItem(items, next, focus: false);
        break;
      }
    } else {
      final inside = key == LogicalKeyboardKey.arrowRight;
      final target = inside
          ? (destination >= 0
                ? items[destination].id
                : (index > 0 ? items[index - 1].id : null))
          : (destination >= 0 && _keyboardDrop?.kind == TreeDropKind.inside
                ? items[destination].id
                : items[cursor].parentId);
      if (target != null) {
        final intent = TreeDropIntent(
          documentId: source.id,
          targetId: target,
          kind: inside ? TreeDropKind.inside : TreeDropKind.after,
        );
        if (_canDrop(intent)) setState(() => _keyboardDrop = intent);
      }
    }
    return KeyEventResult.handled;
  }

  KeyEventResult _treeKey(
    List<DocumentTreeItem> items,
    int index,
    KeyEvent event,
  ) {
    if (event is! KeyDownEvent && event is! KeyRepeatEvent) {
      return KeyEventResult.ignored;
    }
    final item = items[index];
    final key = event.logicalKey;
    final keyboard = HardwareKeyboard.instance;
    if (key == LogicalKeyboardKey.contextMenu ||
        (keyboard.isShiftPressed && key == LogicalKeyboardKey.f10)) {
      final box = _treeFocus[item.id]?.context?.findRenderObject();
      if (box is RenderBox && box.hasSize && event is KeyDownEvent) {
        _clearKeyboardDrop();
        unawaited(
          _showTreeMenu(
            item,
            box.localToGlobal(box.size.bottomLeft(const Offset(24, 0))),
          ),
        );
      }
      return KeyEventResult.handled;
    }
    if (keyboard.isAltPressed ||
        keyboard.isControlPressed ||
        keyboard.isMetaPressed ||
        keyboard.isShiftPressed) {
      return KeyEventResult.ignored;
    }
    if (_keyboardDragId == item.id) {
      if (key == LogicalKeyboardKey.space || key == LogicalKeyboardKey.escape) {
        if (event is KeyDownEvent) {
          final drop = _keyboardDrop;
          _clearKeyboardDrop();
          if (key == LogicalKeyboardKey.space && drop != null) {
            unawaited(_moveTree(drop));
          }
        }
        return KeyEventResult.handled;
      }
      if (key == LogicalKeyboardKey.arrowUp ||
          key == LogicalKeyboardKey.arrowDown ||
          key == LogicalKeyboardKey.arrowRight ||
          key == LogicalKeyboardKey.arrowLeft) {
        return _stepKeyboardDrop(items, index, key);
      }
      return KeyEventResult.handled;
    }
    if (key == LogicalKeyboardKey.space &&
        search.text.trim().isEmpty &&
        !_movingTree &&
        !_creating) {
      if (event is KeyDownEvent) setState(() => _keyboardDragId = item.id);
      return KeyEventResult.handled;
    }
    final target = switch (key) {
      LogicalKeyboardKey.arrowUp => index - 1,
      LogicalKeyboardKey.arrowDown => index + 1,
      LogicalKeyboardKey.home => 0,
      LogicalKeyboardKey.end => items.length - 1,
      _ => null,
    };
    if (target != null) {
      if (target >= 0 && target < items.length) {
        _showTreeItem(items, target, focus: true);
      }
      return KeyEventResult.handled;
    }
    if (key == LogicalKeyboardKey.arrowRight) {
      if (item.hasChildren) {
        if (collapsedNodes.contains(item.id)) {
          _toggleTreeItem(item.id);
        } else if (index + 1 < items.length) {
          _showTreeItem(items, index + 1, focus: true);
        }
      }
      return KeyEventResult.handled;
    }
    if (key == LogicalKeyboardKey.arrowLeft) {
      if (item.hasChildren && !collapsedNodes.contains(item.id)) {
        _toggleTreeItem(item.id);
      } else if (item.parentId != null) {
        final parent = items.indexWhere((row) => row.id == item.parentId);
        if (parent >= 0) _showTreeItem(items, parent, focus: true);
      }
      return KeyEventResult.handled;
    }
    return KeyEventResult.ignored;
  }

  String _keyboardMoveHint(List<DocumentTreeItem> items) {
    final drop = _keyboardDrop;
    if (drop == null) return '用方向键选择位置，空格确认，Esc 取消。';
    final index = items.indexWhere((item) => item.id == drop.targetId);
    if (index < 0) return '用方向键选择位置，空格确认，Esc 取消。';
    final direction = switch (drop.kind) {
      TreeDropKind.before => '之前',
      TreeDropKind.after => '之后',
      TreeDropKind.inside => '下',
      TreeDropKind.root => '',
    };
    return '移到「${items[index].title}」$direction，空格确认。';
  }

  List<Widget> _treeWidgets(List<DocumentTreeItem> items) {
    final account = widget.authenticatedScope?.call();
    return [
      for (final (index, item) in items.indexed)
        DocumentTreeDropRow(
          key: ValueKey('tree-drop-${item.id}'),
          documentId: item.id,
          title: item.title,
          canDrop: _canDrop,
          onDrop: _moveTree,
          dragEnabled: search.text.trim().isEmpty && !_movingTree && !_creating,
          onDraggingChanged: (dragging) {
            if (!mounted) return;
            _clearKeyboardDrop();
            setState(() {
              _draggingTree = dragging;
              _dragPlans.clear();
            });
          },
          child: DocumentTreeRow(
            item: item,
            agentReference: account == null
                ? null
                : (
                    id: item.id,
                    title: item.title,
                    origin: widget.api.origin,
                    account: account,
                  ),
            focus: _treeFocus.putIfAbsent(
              item.id,
              () => FocusNode(debugLabel: item.id),
            ),
            selected: item.id == widget.documentId,
            expanded: !collapsedNodes.contains(item.id),
            keyboardDrop: _keyboardDrop?.targetId == item.id
                ? _keyboardDrop?.kind
                : null,
            onOpen: () => _navigate(item.id),
            onToggle: () => _toggleTreeItem(item.id),
            onCreateChild: _creating ? null : () => _create(parentId: item.id),
            onMenu: (anchor) => _showTreeMenu(item, anchor),
            onKey: (event) => _treeKey(items, index, event),
            onBlur: () {
              if (mounted && _keyboardDragId == item.id) _clearKeyboardDrop();
            },
          ),
        ),
    ];
  }
}
