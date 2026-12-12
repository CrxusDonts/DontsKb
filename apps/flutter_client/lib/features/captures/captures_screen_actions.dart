part of 'captures_screen.dart';

extension _CapturesScreenActions on CapturesScreenState {
  void _showToast({
    required String message,
    String? actionLabel,
    VoidCallback? onAction,
    String? captureId,
    Duration duration = const Duration(seconds: 3),
  }) {
    _toastTimer?.cancel();
    final seq = ++_toastSeq;
    _setState(() {
      _activeToast = CaptureToastNotice(
        id: seq,
        message: message,
        actionLabel: actionLabel,
        onAction: onAction == null
            ? null
            : () {
                _dismissToast(seq);
                onAction();
              },
        captureId: captureId,
      );
    });
    _toastTimer = Timer(duration, () => _dismissToast(seq));
  }

  void _dismissToast([int? id]) {
    if (id != null && _activeToast?.id != id) return;
    _toastTimer?.cancel();
    if (mounted && _activeToast != null) {
      _setState(() => _activeToast = null);
    }
  }

  Future<void> _copyMarkdown(Map<String, dynamic> item) async {
    try {
      await Clipboard.setData(ClipboardData(text: captureExportMarkdown(item)));
      if (!mounted) return;
      _showToast(message: '已复制 Markdown', duration: const Duration(seconds: 2));
    } catch (_) {
      if (mounted) _setState(() => error = '无法写入剪贴板，请重试。');
    }
  }

  Future<void> _copyCodeBlock(String code) async {
    try {
      await Clipboard.setData(ClipboardData(text: code));
      if (!mounted) return;
      _showToast(message: '已复制代码', duration: const Duration(seconds: 2));
    } catch (_) {
      if (mounted) _setState(() => error = '无法写入剪贴板，请重试。');
    }
  }

  Future<void> _deleteCapture(Map<String, dynamic> item) async {
    if (busy || item['trashedAt'] == null) return;
    final api = widget.api;
    final scope = widget.authenticatedScope?.call();
    bool sameScope() =>
        mounted &&
        widget.api == api &&
        (widget.authenticatedScope == null ||
            (scope != null && widget.authenticatedScope?.call() == scope));
    if (!sameScope()) return;
    final id = item['id'] as String;
    _setState(() => _actionBusy = true);
    try {
      final deleted = await showCaptureDeleteDialog(
        context: context,
        displayTitle: '${item['displayTitle'] ?? '无标题卡片'}',
        sameScope: sameScope,
        onDelete: () => repo.deletePermanently(id),
      );
      if (!mounted || deleted != true || !sameScope()) return;
      if (_activeToast?.captureId == id) {
        _dismissToast();
      }
      _setState(() {
        _inbox.removeCard(id);
        if (_selectedId == id) {
          _detailEditor.clear();
          _detailEditor.clearInputDraft();
        }
      });
      _refreshSidebar();
      await load();
    } finally {
      if (mounted) _setState(() => _actionBusy = false);
    }
  }

  Future<void> _performAction(
    Future<Map<String, dynamic>> Function(String) run, {
    String? captureId,
    void Function(String, Map<String, dynamic>)? onSuccess,
  }) async {
    final id = captureId ?? detail?['id'] as String?;
    if (id == null || busy) return;
    _setState(() {
      _actionBusy = true;
      error = null;
    });
    try {
      final result = await run(id);
      if (!mounted) return;
      if (detail?['id'] == id) _detailEditor.apply(result);
      onSuccess?.call(id, result);
      _refreshSidebar();
      await load();
    } catch (e) {
      if (mounted) _setState(() => error = '操作失败，请重试：$e');
    } finally {
      if (mounted) _setState(() => _actionBusy = false);
    }
  }

  Future<void> _runCardAction(
    Map<String, dynamic> card,
    CaptureCardAction selection,
  ) async {
    final id = card['id'] as String;
    final archived = card['archived'] == true;
    switch (selection) {
      case CaptureCardAction.pin:
        await action(
          (id) => repo.mutate('PATCH', id, '', {
            'pinned': card['pinned'] != true,
            'baseRevision': card['revision'],
          }),
          captureId: id,
        );
      case CaptureCardAction.archive:
        await action(
          (id) => repo.mutate('PATCH', id, '', {
            'archived': !archived,
            'baseRevision': card['revision'],
          }),
          captureId: id,
          onSuccess: (id, result) =>
              _undoNotice(id, result, trash: false, archivedBefore: archived),
        );
      case CaptureCardAction.trash:
        if (detail?['id'] == id &&
            !await _detailEditor.allowDeparture(clearInput: false)) {
          return;
        }
        if (!mounted) return;
        await action(
          (id) => repo.mutate('POST', id, '/trash'),
          captureId: id,
          onSuccess: (id, result) {
            if (_selectedId == id) {
              _detailEditor.clearInputDraft();
              _clearDetail();
            }
            _undoNotice(id, result, trash: true);
          },
        );
      case CaptureCardAction.restore:
        await action(
          (id) => repo.mutate('POST', id, '/restore'),
          captureId: id,
        );
      case CaptureCardAction.delete:
        await _deleteCapture(card);
    }
  }

  Future<void> _runBatchAction(CaptureCardAction selection) async {
    final selected = _inbox.selectedIds;
    if (busy || selected.isEmpty) return;
    final targets = [
      for (final row in _inbox.items.whereType<Map>())
        if (selected.contains(row['id'])) Map<String, dynamic>.from(row),
    ];
    if (targets.isEmpty) return;
    _setState(() {
      _actionBusy = true;
      error = null;
    });
    var succeeded = 0;
    try {
      for (final card in targets) {
        final id = card['id'] as String;
        switch (selection) {
          case CaptureCardAction.archive:
            await repo.mutate('PATCH', id, '', {
              'archived': true,
              'baseRevision': card['revision'],
            });
          case CaptureCardAction.trash:
            await repo.mutate('POST', id, '/trash');
            if (_selectedId == id) {
              _detailEditor.clearInputDraft();
              _clearDetail();
            }
          case CaptureCardAction.restore:
            await repo.mutate('POST', id, '/restore');
          case CaptureCardAction.pin:
          case CaptureCardAction.delete:
            break;
        }
        succeeded++;
      }
      if (!mounted) return;
      _inbox.clearSelection();
      _refreshSidebar();
      await load();
      if (!mounted) return;
      final label = switch (selection) {
        CaptureCardAction.archive => '已归档 $succeeded 张卡片',
        CaptureCardAction.trash => '已移入回收站 $succeeded 张卡片',
        CaptureCardAction.restore => '已恢复 $succeeded 张卡片',
        _ => '已完成批量操作',
      };
      _showToast(message: label);
    } catch (e) {
      if (mounted) _setState(() => error = '批量操作部分失败，请刷新确认：$e');
    } finally {
      if (mounted) _setState(() => _actionBusy = false);
    }
  }

  void _organizeSelectedWithAgent() {
    final selected = _inbox.selectedIds.toList(growable: false);
    if (selected.isEmpty || selected.length > 5) return;
    _inbox.clearSelection();
    widget.onOpenAgent(selected);
  }

  Future<void> _removeCaptureTag(String id, String name) => action(
    (id) => repo.mutate('DELETE', id, '/tags/${Uri.encodeComponent(name)}'),
    captureId: id,
    onSuccess: (_, _) {
      if (!_hasSidebarSlot) unawaited(_loadCaptureTags());
    },
  );

  Future<void> _addDetailTag(String raw) async {
    final card = detail;
    final name = normalizeCaptureTag(raw);
    if (card == null ||
        card['trashedAt'] != null ||
        name == null ||
        busy ||
        CaptureDetailEditor.isComposing(tag)) {
      return;
    }
    if (_captureTagNames(card).contains(name.toLowerCase())) {
      tag.clear();
      return;
    }
    final input = tag.text;
    await action(
      (id) => repo.mutate('POST', id, '/tags', {'name': name}),
      onSuccess: (id, _) {
        if (detail?['id'] == id && tag.text == input) tag.clear();
        if (!_hasSidebarSlot) unawaited(_loadCaptureTags());
      },
    );
  }

  Set<String> _captureTagNames(Map<String, dynamic> card) => {
    for (final item in (card['tags'] as List? ?? []))
      ((item as Map)['name'] as String).toLowerCase(),
  };

  void _undoNotice(
    String id,
    Map<String, dynamic> confirmed, {
    required bool trash,
    bool archivedBefore = false,
  }) {
    _showToast(
      captureId: id,
      duration: const Duration(seconds: 8),
      message: trash
          ? '已移入回收站'
          : archivedBefore
          ? '已取消归档'
          : '已归档',
      actionLabel: '撤销',
      onAction: () async {
        if (!mounted || busy) return;
        _setState(() {
          _actionBusy = true;
          error = null;
        });
        try {
          final result = trash
              ? await repo.mutate('POST', id, '/restore')
              : await repo.mutate('PATCH', id, '', {
                  'archived': archivedBefore,
                  'baseRevision': confirmed['revision'],
                });
          if (!mounted) return;
          if (detail?['id'] == id) _detailEditor.apply(result);
          _refreshSidebar();
          await load();
        } catch (e) {
          if (mounted) _setState(() => error = '撤销失败，请刷新后重试：$e');
        } finally {
          if (mounted) _setState(() => _actionBusy = false);
        }
      },
    );
  }

  Future<void> _performPromote() async {
    final id = detail?['id'] as String?;
    final scope = _currentScope();
    final api = widget.api;
    if (id == null || scope == null || busy) return;
    bool stillSelected() =>
        mounted &&
        widget.api == api &&
        _currentScope() == scope &&
        _selectedId == id;
    if (entry.text.trim().isNotEmpty) {
      _showToast(message: '请先提交或清空追记，再转为文章。');
      return;
    }
    if (tag.text.trim().isNotEmpty) {
      _showToast(message: '请先添加或清空标签，再转为文章。');
      return;
    }
    if (_detailEditor.titleDirty) {
      if (_detailEditor.titleProblem != null ||
          !await _detailEditor.saveTitleBeforeDeparture()) {
        if (stillSelected()) _showToast(message: '请先保存卡片标题，再转为文章。');
        return;
      }
      if (!stillSelected() || busy || _detailEditor.hasInput) return;
    }
    _setState(() {
      _promotingId = id;
      error = null;
    });
    late final String documentId;
    try {
      documentId = await repo.promote(id);
    } catch (_) {
      if (stillSelected()) {
        _showToast(
          message: '还不能确认文章是否创建成功，请再次点「转为文章」重试。',
          duration: const Duration(seconds: 8),
        );
      }
      return;
    } finally {
      if (mounted) _setState(() => _promotingId = null);
    }
    // 转正不修改原卡，避免重新加载列表并强制选回旧卡片。
    if (stillSelected()) widget.onOpenDocument(documentId);
  }

  Future<void> _openCaptureLink(Uri uri) async {
    try {
      if (await launchUrl(uri, mode: LaunchMode.externalApplication)) return;
    } catch (_) {
      // Keep the capture available when the system link handler fails.
    }
    if (!mounted) return;
    _showToast(message: '无法打开原链接。');
  }

  Future<void> _performEditEntry(Map e) async {
    final id = detail?['id'] as String?;
    if (id == null) return;
    await showCaptureEditEntryDialog(
      context: context,
      initialBody: '${e['body'] ?? ''}',
      onSave: (value, dialogMounted) async {
        final result = await repo.mutate(
          'PATCH',
          id,
          '/entries/${Uri.encodeComponent('${e['id']}')}',
          {'body': value},
        );
        if (!dialogMounted()) return;
        if (mounted && detail?['id'] == id) {
          _detailEditor.apply(result);
        }
        await load();
      },
    );
  }
}
