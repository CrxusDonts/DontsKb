// ignore: deprecated_member_use
import 'package:flutter/material.dart';

import 'package:dontskb_client/ui/core/ui_core.dart';

import 'capture_card_grouped_row.dart';
import 'capture_card_header.dart';
import 'capture_card_sections.dart';
import 'capture_detail_layout.dart';
import 'capture_images.dart';
import 'capture_models.dart';

/// Native frosted-glass capture card (or grouped list row on compact mobile)
/// with kind-specific layouts, bare monochrome glyphs, hover-revealed triage
/// bar, and multi-select toggle.
class CaptureCardTile extends StatefulWidget {
  const CaptureCardTile({
    super.key,
    required this.item,
    required this.opened,
    required this.multiSelected,
    required this.selectionMode,
    required this.busy,
    required this.loadAsset,
    this.peekAsset,
    required this.onTap,
    required this.onToggleSelect,
    required this.onAction,
    required this.onOpenLink,
    required this.onFilterTag,
    required this.onRemoveTag,
    this.groupedRow = false,
  });

  final Map<String, dynamic> item;
  final bool opened;
  final bool multiSelected;
  final bool selectionMode;
  final bool busy;
  final CaptureImageLoader loadAsset;
  final CaptureImagePeek? peekAsset;
  final VoidCallback onTap;
  final VoidCallback onToggleSelect;
  final ValueChanged<CaptureCardAction> onAction;
  final ValueChanged<Uri> onOpenLink;
  final ValueChanged<String> onFilterTag;
  final ValueChanged<String> onRemoveTag;
  final bool groupedRow;

  @override
  State<CaptureCardTile> createState() => _CaptureCardTileState();
}

class _CaptureCardTileState extends State<CaptureCardTile> {
  final _surface = GlobalKey();
  bool _hovered = false;
  bool _pressed = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final data = CaptureCardViewData.fromItem(widget.item);
    final showSelectToggle =
        _hovered || widget.selectionMode || widget.multiSelected;

    if (widget.groupedRow) {
      return CaptureCardGroupedRow(
        data: data,
        opened: widget.opened,
        multiSelected: widget.multiSelected,
        selectionMode: widget.selectionMode,
        busy: widget.busy,
        hovered: _hovered,
        pressed: _pressed,
        loadAsset: widget.loadAsset,
        peekAsset: widget.peekAsset,
        onHoverChanged: (value) => setState(() => _hovered = value),
        onPressedChanged: (value) => setState(() => _pressed = value),
        onTap: widget.onTap,
        onToggleSelect: widget.onToggleSelect,
        onAction: widget.onAction,
        onOpenLink: widget.onOpenLink,
        onFilterTag: widget.onFilterTag,
        onRemoveTag: widget.onRemoveTag,
      );
    }

    final reduced = KbMotion.isReduced(context);
    final content = GestureDetector(
      behavior: HitTestBehavior.opaque,
      onTapDown: (_) => setState(() => _pressed = true),
      onTapUp: (_) => setState(() => _pressed = false),
      onTapCancel: () => setState(() => _pressed = false),
      onTap: () {
        CaptureDetailLayout.rememberCard(_surface, data.id);
        widget.onTap();
      },
      onLongPress: widget.busy ? null : widget.onToggleSelect,
      child: AnimatedContainer(
        duration: KbMotion.overlayOf(context),
        curve: KbMotion.curve,
        color: widget.opened || widget.multiSelected
            ? kb.well.withValues(alpha: widget.opened ? 0.85 : 0.65)
            : Colors.transparent,
        child: Padding(
          padding: const EdgeInsets.all(18),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              if (data.cardImages.isNotEmpty) ...[
                CaptureCardImages(
                  assets: data.cardImages,
                  load: widget.loadAsset,
                  peek: widget.peekAsset,
                  label: data.title,
                  fallbackRatio: data.cover == null ? 4 / 3 : 16 / 9,
                ),
                const SizedBox(height: 12),
              ],
              CaptureCardHeader(
                data: data,
                multiSelected: widget.multiSelected,
                showSelectToggle: showSelectToggle,
                hovered: _hovered,
                busy: widget.busy,
                onToggleSelect: widget.onToggleSelect,
                onAction: widget.onAction,
                onOpenLink: widget.onOpenLink,
              ),
              const SizedBox(height: 10),
              CaptureCardBody(data: data),
              if (data.statusPills.isNotEmpty) ...[
                const SizedBox(height: 8),
                Wrap(
                  spacing: 6,
                  runSpacing: 4,
                  children: [
                    for (final pill in data.statusPills)
                      KbStatusPill(
                        label: pill.label,
                        tone: pill.tone,
                        showDot: true,
                      ),
                  ],
                ),
              ],
              if (data.latestEntry.isNotEmpty || data.entryCount > 0) ...[
                const SizedBox(height: 10),
                CaptureCardEntryPreview(
                  latestEntry: data.latestEntry,
                  entryCount: data.entryCount,
                ),
              ],
              if (data.tags.isNotEmpty) ...[
                const SizedBox(height: 10),
                CaptureCardTagWrap(
                  tags: data.tags,
                  trashed: data.trashed,
                  busy: widget.busy,
                  onFilterTag: widget.onFilterTag,
                  onRemoveTag: widget.onRemoveTag,
                ),
              ],
            ],
          ),
        ),
      ),
    );

    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: MouseRegion(
        cursor: SystemMouseCursors.click,
        onEnter: (_) => setState(() => _hovered = true),
        onExit: (_) => setState(() {
          _hovered = false;
          _pressed = false;
        }),
        child: AnimatedScale(
          scale: _pressed && !reduced ? 0.985 : 1.0,
          duration: KbMotion.pressOf(context),
          curve: KbMotion.curve,
          child: AnimatedContainer(
            duration: KbMotion.overlayOf(context),
            curve: KbMotion.curve,
            decoration: BoxDecoration(
              borderRadius: kb.borderRadiusPanel,
              boxShadow: widget.opened || widget.multiSelected
                  ? <BoxShadow>[
                      BoxShadow(
                        color: (widget.opened ? kb.amber : kb.ink).withValues(
                          alpha: widget.opened ? 0.38 : 0.22,
                        ),
                        blurRadius: 0,
                        spreadRadius: 1.5,
                      ),
                    ]
                  : _hovered
                  ? <BoxShadow>[
                      BoxShadow(
                        color: kb.hairline.withValues(alpha: 0.9),
                        blurRadius: 0,
                        spreadRadius: 0.5,
                      ),
                    ]
                  : const <BoxShadow>[],
            ),
            child: KbGlassPanel(
              key: _surface,
              radius: kb.radiusPanel,
              material: _hovered || widget.opened
                  ? KbGlassMaterial.chrome
                  : KbGlassMaterial.glass,
              child: content,
            ),
          ),
        ),
      ),
    );
  }
}
