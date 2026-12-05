// Shares Flutter Material primitives with workspace widgets.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';

import '../../../ui/core/ui_core.dart';
import 'rich_block_schema.dart';

/// Editorial vertical timeline renderer for `dontskb-timeline`.
class RichTimelineBlock extends StatelessWidget {
  const RichTimelineBlock({super.key, required this.data});

  final RichTimelineData data;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      mainAxisSize: MainAxisSize.min,
      children: <Widget>[
        if (data.title != null || data.subtitle != null) ...<Widget>[
          if (data.title != null)
            Text(
              data.title!,
              style: kb.uiTextStyle(
                fontSize: 14,
                fontWeight: FontWeight.w600,
                color: kb.fg,
              ),
            ),
          if (data.subtitle != null)
            Padding(
              padding: const EdgeInsets.only(top: 2),
              child: Text(
                data.subtitle!,
                style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted),
              ),
            ),
          const SizedBox(height: 12),
        ],
        for (var i = 0; i < data.items.length; i++)
          _TimelineRow(item: data.items[i], isLast: i == data.items.length - 1),
      ],
    );
  }
}

class _TimelineRow extends StatelessWidget {
  const _TimelineRow({required this.item, required this.isLast});

  final RichTimelineItem item;
  final bool isLast;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final dotColor = switch (item.status) {
      RichTimelineStatus.active => kb.amber,
      RichTimelineStatus.done => kb.success,
      RichTimelineStatus.upcoming || null => kb.fgFaint,
    };

    return IntrinsicHeight(
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          SizedBox(
            width: 18,
            child: Column(
              children: <Widget>[
                const SizedBox(height: 5),
                Container(
                  width: 9,
                  height: 9,
                  decoration: BoxDecoration(
                    color: dotColor,
                    shape: BoxShape.circle,
                    border: Border.all(
                      color: kb.readingSurfaceSolid,
                      width: 1.5,
                    ),
                  ),
                ),
                if (!isLast)
                  Expanded(
                    child: Container(
                      width: 0.5,
                      margin: const EdgeInsets.symmetric(vertical: 3),
                      color: kb.hairline,
                    ),
                  ),
              ],
            ),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: Padding(
              padding: EdgeInsets.only(bottom: isLast ? 0 : 14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisSize: MainAxisSize.min,
                children: <Widget>[
                  if (item.time != null || item.tag != null)
                    Padding(
                      padding: const EdgeInsets.only(bottom: 3),
                      child: Wrap(
                        spacing: 6,
                        runSpacing: 4,
                        crossAxisAlignment: WrapCrossAlignment.center,
                        children: <Widget>[
                          if (item.time != null)
                            Text(
                              item.time!,
                              style: kb
                                  .uiTextStyle(
                                    fontSize: 11.5,
                                    fontWeight: FontWeight.w500,
                                    color: kb.fgMuted,
                                  )
                                  .copyWith(
                                    fontFeatures: const [
                                      FontFeature.tabularFigures(),
                                    ],
                                  ),
                            ),
                          if (item.tag != null)
                            Container(
                              padding: const EdgeInsets.symmetric(
                                horizontal: 7,
                                vertical: 1.5,
                              ),
                              decoration: BoxDecoration(
                                color: kb.well,
                                borderRadius: kb.borderRadiusFull,
                              ),
                              child: Text(
                                item.tag!,
                                style: kb.uiTextStyle(
                                  fontSize: 11,
                                  color: kb.fgMuted,
                                ),
                              ),
                            ),
                        ],
                      ),
                    ),
                  Text(
                    item.title,
                    style: kb.uiTextStyle(
                      fontSize: 13.5,
                      fontWeight: FontWeight.w600,
                      color: kb.fg,
                    ),
                  ),
                  if (item.summary != null) ...<Widget>[
                    const SizedBox(height: 3),
                    Text(
                      item.summary!,
                      style: kb.uiTextStyle(
                        fontSize: 12.5,
                        height: 1.55,
                        color: kb.fgMuted,
                      ),
                    ),
                  ],
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}
