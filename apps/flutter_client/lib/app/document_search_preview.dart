import 'dart:async';

import 'package:dio/dio.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../data/api_client.dart';
import '../features/documents/document_reference.dart';
import '../ui/core/ui_core.dart';
import 'workspace_search_controller.dart';

class SearchDocumentSummary extends StatefulWidget {
  const SearchDocumentSummary({
    super.key,
    required this.item,
    required this.api,
    required this.loadTree,
    required this.onPreview,
  });

  final WorkspaceSearchEntry item;
  final ApiClient api;
  final Future<List<dynamic>> Function()? loadTree;
  final VoidCallback onPreview;

  @override
  State<SearchDocumentSummary> createState() => _SearchDocumentSummaryState();
}

class _SearchDocumentSummaryState extends State<SearchDocumentSummary> {
  final _request = CancelToken();
  DocumentReferenceSnapshot? _snapshot;
  String _location = '个人空间';
  int? _characterCount;

  @override
  void initState() {
    super.initState();
    unawaited(_loadDocument());
    if (widget.loadTree != null) unawaited(_loadLocation());
  }

  Future<void> _loadDocument() async {
    try {
      final snapshot = await DocumentReferenceSnapshot.read(
        widget.api,
        widget.item.choice.id,
        _request,
      );
      if (!mounted) return;
      setState(() {
        _snapshot = snapshot;
        _characterCount = snapshot.characterCount;
      });
    } on Exception {
      // Keep the search excerpt available while the saved article is unavailable.
    }
  }

  Future<void> _loadLocation() async {
    try {
      final tree = await widget.loadTree!();
      if (mounted) {
        setState(
          () => _location = documentLocationLabel(tree, widget.item.choice.id),
        );
      }
    } on Exception {
      // The workspace label is sufficient when the tree is unavailable.
    }
  }

  @override
  void dispose() {
    _request.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return SearchSummary(
      icon: widget.item.icon,
      location: _location,
      title: _snapshot?.title ?? widget.item.label,
      characterCount: _characterCount,
      updatedAt: _snapshot?.updatedAt ?? widget.item.updatedAt,
      summary: widget.item.choice.blockId != null && widget.item.snippet != null
          ? widget.item.snippet
          : _snapshot?.excerpt ?? widget.item.snippet,
      hasBlockMatch: widget.item.choice.blockId != null,
      action: Tooltip(
        message: '就地预览',
        child: _PreviewButton(kb: kb, onTap: widget.onPreview),
      ),
    );
  }
}

class _PreviewButton extends StatefulWidget {
  const _PreviewButton({required this.kb, required this.onTap});

  final KbTokens kb;
  final VoidCallback onTap;

  @override
  State<_PreviewButton> createState() => _PreviewButtonState();
}

class _PreviewButtonState extends State<_PreviewButton> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final kb = widget.kb;
    return MouseRegion(
      cursor: SystemMouseCursors.click,
      onEnter: (_) => setState(() => _hovered = true),
      onExit: (_) => setState(() => _hovered = false),
      child: GestureDetector(
        key: const ValueKey('command-palette-peek-button'),
        behavior: HitTestBehavior.opaque,
        onTap: widget.onTap,
        child: AnimatedContainer(
          duration: KbMotion.fastOf(context),
          curve: KbMotion.curve,
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 7),
          decoration: BoxDecoration(
            color: _hovered ? kb.well : kb.glassSolid,
            borderRadius: kb.borderRadiusFull,
            border: Border.all(color: kb.hairline, width: 0.5),
          ),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              Icon(
                LucideIcons.eye,
                size: 14,
                color: _hovered ? kb.ink : kb.ink2,
              ),
              const SizedBox(width: 6),
              Text(
                '就地预览',
                style: kb.uiTextStyle(
                  fontSize: 12.5,
                  fontWeight: FontWeight.w500,
                  color: kb.ink,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class SearchSummary extends StatelessWidget {
  const SearchSummary({
    super.key,
    required this.icon,
    required this.location,
    required this.title,
    this.characterCount,
    this.updatedAt,
    this.summary,
    this.hasBlockMatch = false,
    this.action,
  });

  final IconData icon;
  final String location;
  final String title;
  final int? characterCount;
  final DateTime? updatedAt;
  final String? summary;
  final bool hasBlockMatch;
  final Widget? action;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final metadata = [
      if (characterCount case final count?) '$count 字',
      if (updatedAt case final date?)
        '更新于 ${MaterialLocalizations.of(context).formatShortDate(date)}',
    ];
    return SingleChildScrollView(
      padding: const EdgeInsets.fromLTRB(16, 14, 16, 14),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Row(
            children: <Widget>[
              Icon(icon, size: 13, color: kb.ink2),
              const SizedBox(width: 6),
              Expanded(
                child: Text(
                  location,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: kb.uiTextStyle(fontSize: 12, color: kb.ink2),
                ),
              ),
            ],
          ),
          const SizedBox(height: 8),
          Text(
            title,
            maxLines: 2,
            overflow: TextOverflow.ellipsis,
            style: kb.uiTextStyle(
              fontSize: 15,
              fontWeight: FontWeight.w600,
              height: 1.35,
              color: kb.ink,
            ),
          ),
          if (metadata.isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(top: 6),
              child: Text(
                metadata.join(' · '),
                style: kb.tabularTextStyle(fontSize: 12, color: kb.ink2),
              ),
            ),
          if (hasBlockMatch)
            const Padding(
              padding: EdgeInsets.only(top: 8),
              child: KbStatusPill(
                label: '命中正文段落',
                tone: KbStatusTone.primary,
                padding: EdgeInsets.symmetric(horizontal: 9, vertical: 3),
              ),
            ),
          if (summary case final text?)
            Padding(
              padding: const EdgeInsets.only(top: 10),
              child: Text(
                text,
                maxLines: 8,
                overflow: TextOverflow.ellipsis,
                style: kb.uiTextStyle(
                  fontSize: 13,
                  height: 1.55,
                  color: kb.ink2,
                ),
              ),
            ),
          if (action case final widget?)
            Padding(padding: const EdgeInsets.only(top: 14), child: widget),
        ],
      ),
    );
  }
}
