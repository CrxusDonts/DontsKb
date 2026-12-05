part of 'captures_screen.dart';

extension _CapturesScreenWorkbench on CapturesScreenState {
  Widget _workbench(bool sidebar, {bool reserveFabSpace = false}) {
    final compactViewport = isCompactViewport(context);
    Widget mainColumn({required bool visible}) => Column(
      children: [
        CaptureTopbar(
          inbox: _inbox,
          masonry: _masonry,
          hideSidebar: widget.hideSidebar,
          hasSidebarHeader: widget.sidebarHeader != null,
          onSearchWorkspace: widget.onSearchWorkspace,
          onChangeLayout: _changeLayout,
          onRefresh: () {
            _refreshSidebar();
            _inbox.applySearch(refresh: true);
          },
          onCreate: createDialog,
        ),
        if (!compactViewport)
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16),
            child: Center(
              child: ConstrainedBox(
                constraints: BoxConstraints(
                  maxWidth: _masonry ? 1080.0 : 760.0,
                ),
                child: CaptureQuickBar(
                  textController: quickText,
                  tagController: _composer.tagInput,
                  focusNode: quickFocus,
                  files: _composer.files,
                  tags: _composer.tags,
                  availableTags: _scopedTags,
                  saving: quickSaving,
                  reading: quickReading,
                  dragging: _composer.dragging,
                  dropEnabled:
                      visible && (ModalRoute.of(context)?.isCurrent ?? true),
                  error: _composer.error,
                  confirmationMessage: _composer.confirmation,
                  onDragChanged: _composer.setDragging,
                  onDropDone: _composer.drop,
                  onPaste: () => _composer.paste(
                    widget.clipboardImage ?? readClipboardImage,
                  ),
                  onSubmit: _composer.submit,
                  onPickFiles: _composer.pickFiles,
                  onRemoveFile: _composer.removeFile,
                  onAddTag: _composer.addTag,
                  onPickTag: _composer.addTag,
                  onRemoveTag: _composer.removeTag,
                  onExpandFullForm: () => createDialog(fromQuick: true),
                ),
              ),
            ),
          ),
        CaptureFilterToolbar(inbox: _inbox, sidebarVisible: sidebar),
        if (error != null)
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 8, 16, 0),
            child: KbBanner(
              message: error!,
              onDismiss: () => _setState(() => error = null),
              tone: KbStatusTone.danger,
              rounded: true,
              bordered: true,
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
            ),
          ),
        Expanded(
          child: KbViewTransition(
            destination: compactViewport ? false : _masonry,
            duration: KbMotion.expand,
            slideOffsetY: 6.0,
            child: CaptureInboxList(
              controller: _inbox,
              masonry: compactViewport ? false : _masonry,
              compactGrouped: compactViewport,
              reserveBottomSpace:
                  _inbox.selectedIds.isNotEmpty ||
                  _activeToast != null ||
                  reserveFabSpace,
              onRefresh: compactViewport
                  ? () async {
                      _refreshSidebar();
                      await _inbox.load();
                    }
                  : null,
              buildCard: (card) =>
                  _buildCaptureCard(card, groupedRow: compactViewport),
            ),
          ),
        ),
      ],
    );

    return LayoutBuilder(
      builder: (context, constraints) {
        final narrow = constraints.maxWidth < 720;
        final detailWidth = narrow
            ? constraints.maxWidth
            : constraints.maxWidth >= 1024
            ? (constraints.maxWidth * 0.40).clamp(420.0, 640.0)
            : (constraints.maxWidth * 0.45).clamp(360.0, 440.0);
        return CaptureDetailLayout(
          key: ValueKey((widget.api, _currentScope())),
          narrow: narrow,
          detailWidth: detailWidth,
          inbox: mainColumn(visible: !narrow || _selectedId == null),
          detail: _selectedId == null
              ? null
              : _buildDetailPane(showBackButton: narrow),
        );
      },
    );
  }

  Widget _buildCaptureCard(
    Map<String, dynamic> card, {
    bool groupedRow = false,
  }) {
    final id = card['id'] as String;
    final selected = _inbox.selectedIds;
    return CaptureCardTile(
      key: ValueKey('capture-card-$id'),
      item: card,
      opened: _selectedId == id,
      multiSelected: selected.contains(id),
      selectionMode: selected.isNotEmpty,
      busy: busy,
      groupedRow: groupedRow,
      loadAsset: _readAsset,
      peekAsset: _peekAsset,
      onTap: () => select(id),
      onToggleSelect: () => _inbox.toggleSelection(id),
      onAction: (action) => _runCardAction(card, action),
      onOpenLink: _openCaptureLink,
      onFilterTag: _inbox.toggleTagFilter,
      onRemoveTag: (name) => _removeCaptureTag(id, name),
    );
  }

  Widget _buildDetailPane({required bool showBackButton}) {
    final id = _selectedId!;
    final card = detail;
    final summary =
        card ??
        _inbox.items
            .whereType<CaptureCard>()
            .where((item) => item['id'] == id)
            .firstOrNull;
    final previous = _neighbour(-1);
    final next = _neighbour(1);
    final failure = _detailEditor.readError;
    return ensureKbShadTheme(
      context,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          CaptureDetailHeader(
            card: summary ?? const {},
            showBackButton: showBackButton,
            onClose: _closeDetail,
            onPrevious: busy || previous == null
                ? null
                : () => select(previous),
            onNext: busy || next == null ? null : () => select(next),
            onCopyMarkdown: card == null ? null : () => _copyMarkdown(card),
          ),
          Expanded(
            child: CaptureCardTransition(
              id: id,
              index: _inbox.items.indexWhere((item) => item['id'] == id),
              child: card != null
                  ? _detailContent(card)
                  : failure != null
                  ? KbEmptyState(
                      title: '无法打开卡片',
                      description: failure,
                      action: ShadButton.outline(
                        onPressed: () => select(id),
                        child: const Text('重试'),
                      ),
                    )
                  : SingleChildScrollView(
                      child: KbDetailLoading(
                        label: '正在读取卡片…',
                        title: summary == null
                            ? null
                            : captureDisplayTitle(summary),
                      ),
                    ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _detailContent(CaptureCard card) {
    return CaptureDetailPane(
      card: card,
      busy: busy,
      entrySaving: entrySaving,
      linkReader: _detailEditor.linkReader,
      activeImageId: _detailEditor.activeImageId,
      titleController: _detailEditor.title,
      titleFocus: _detailEditor.titleFocus,
      titleDirty: _detailEditor.titleDirty,
      titleProblem: _detailEditor.titleProblem,
      titleConflict: _detailEditor.titleConflict,
      titleSaved: _detailEditor.titleSaved,
      titleSaving: _detailEditor.titleSaving,
      tagController: tag,
      tagFocus: _detailEditor.tagFocus,
      tagSuggestions: _scopedTags,
      entryController: entry,
      loadAsset: _readAsset,
      peekAsset: _peekAsset,
      onRetryAsset: (id) => _setState(() {
        assetReads.remove(id);
        _assetBytes.remove(id);
      }),
      onSelectImage: _detailEditor.selectImage,
      onToggleLinkReader: _detailEditor.toggleLinkReader,
      onTitleChanged: _detailEditor.titleChanged,
      onCommitTitle: _detailEditor.commitTitle,
      onCancelTitleEdit: _detailEditor.cancelTitleEdit,
      onSaveTitle: _detailEditor.saveTitle,
      onReadLatestTitle: _detailEditor.readLatestTitle,
      onOpenLink: _openCaptureLink,
      onOpenAgent: () => widget.onOpenAgent([card['id'] as String]),
      onPromote: promote,
      onCardAction: (selection) => _runCardAction(card, selection),
      onRefreshSnapshot: () => action(
        (id) => repo.mutate('POST', id, '/refresh-snapshot'),
        onSuccess: (_, _) => _detailEditor.startPolling(),
      ),
      onReEnrich: () => action(
        (id) => repo.mutate('POST', id, '/re-enrich'),
        onSuccess: (_, _) => _detailEditor.startPolling(),
      ),
      onAddTag: (raw) => unawaited(_addDetailTag(raw)),
      onRemoveTag: (name) => _removeCaptureTag(card['id'] as String, name),
      onAddEntry: _detailEditor.addEntry,
      onEditEntry: editEntry,
      onDeleteEntry: (entryId) => action(
        (id) => repo.mutate(
          'DELETE',
          id,
          '/entries/${Uri.encodeComponent(entryId)}',
        ),
      ),
      onCopyCodeBlock: _copyCodeBlock,
    );
  }
}
