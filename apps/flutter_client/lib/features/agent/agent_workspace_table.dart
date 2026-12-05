// ignore: deprecated_member_use
import 'package:flutter/material.dart';

import '../../ui/core/ui_core.dart';
import 'agent_workspace_data.dart';
import 'agent_workspace_text.dart';

class AgentWorkspaceTable extends StatefulWidget {
  const AgentWorkspaceTable({
    super.key,
    required this.source,
    required this.tsv,
    this.showSource,
    this.onShowSourceChanged,
    this.framed = false,
  });

  final String source;
  final bool tsv;
  final bool? showSource;
  final ValueChanged<bool>? onShowSourceChanged;
  final bool framed;

  @override
  State<AgentWorkspaceTable> createState() => _AgentWorkspaceTableState();
}

class _AgentWorkspaceTableState extends State<AgentWorkspaceTable> {
  static const double _indexWidth = 44;
  static const double _cellWidth = 156;
  late WorkspaceDelimitedTable _table;
  bool _showSource = false;

  bool get _isShowingSource => widget.showSource ?? _showSource;

  void _setShowSource(bool value) {
    if (widget.onShowSourceChanged case final callback?) {
      callback(value);
    } else {
      setState(() => _showSource = value);
    }
  }

  @override
  void initState() {
    super.initState();
    _table = WorkspaceDelimitedTable.parse(widget.source, tsv: widget.tsv);
  }

  @override
  void didUpdateWidget(covariant AgentWorkspaceTable oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.source != oldWidget.source || widget.tsv != oldWidget.tsv) {
      _table = WorkspaceDelimitedTable.parse(widget.source, tsv: widget.tsv);
    }
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final controlled = widget.showSource != null;
    final format = _table.delimiter == '\t' ? 'TSV' : 'CSV';
    final summary =
        '${_table.rows.length} 行 · ${_table.headers.length} 列 · $format'
        '${_table.truncated ? '（已截断预览）' : ''}';
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Container(
          padding: widget.framed
              ? const EdgeInsets.symmetric(horizontal: 12, vertical: 7)
              : const EdgeInsets.only(bottom: 8),
          decoration: widget.framed
              ? BoxDecoration(
                  color: kb.well.withValues(alpha: 0.35),
                  border: Border(
                    bottom: BorderSide(color: kb.hairline, width: 0.5),
                  ),
                )
              : null,
          child: Wrap(
            crossAxisAlignment: WrapCrossAlignment.center,
            spacing: 10,
            runSpacing: 6,
            children: [
              if (!controlled)
                AgentWorkspacePreviewMode(
                  label: '表格显示方式',
                  primary: '预览',
                  showSource: _isShowingSource,
                  onChanged: _setShowSource,
                ),
              Text(
                summary,
                style: kb
                    .monoTextStyle(fontSize: 11.5, color: kb.fgMuted)
                    .copyWith(
                      fontFeatures: const [FontFeature.tabularFigures()],
                    ),
              ),
            ],
          ),
        ),
        Expanded(
          child: _isShowingSource
              ? AgentWorkspaceSource(
                  source: widget.source,
                  framed: widget.framed,
                )
              : _buildTable(),
        ),
        if (_table.truncated && !_isShowingSource)
          Container(
            padding: widget.framed
                ? const EdgeInsets.symmetric(horizontal: 12, vertical: 7)
                : const EdgeInsets.only(top: 8),
            decoration: widget.framed
                ? BoxDecoration(
                    color: kb.well.withValues(alpha: 0.35),
                    border: Border(
                      top: BorderSide(color: kb.hairline, width: 0.5),
                    ),
                  )
                : null,
            child: Text(
              '最多预览前 200 行、50 列和约 52 万字符。请下载查看完整数据。',
              style: kb.uiTextStyle(fontSize: 11.5, color: kb.fgMuted),
            ),
          ),
      ],
    );
  }

  Widget _buildTable() {
    if (_table.headers.isEmpty) return const Center(child: Text('表格内容为空。'));
    final kb = context.kb;
    final content = LayoutBuilder(
      builder: (context, constraints) => SingleChildScrollView(
        scrollDirection: Axis.horizontal,
        child: SizedBox(
          width: _indexWidth + _table.headers.length * _cellWidth,
          height: constraints.maxHeight,
          child: Column(
            children: [
              ColoredBox(
                color: kb.well,
                child: _row(_table.headers, index: '#', heading: true),
              ),
              Expanded(
                child: ListView.builder(
                  itemCount: _table.rows.length,
                  itemBuilder: (_, index) =>
                      _row(_table.rows[index], index: '${index + 1}'),
                ),
              ),
            ],
          ),
        ),
      ),
    );
    if (widget.framed) {
      return ColoredBox(color: kb.readingSurfaceSolid, child: content);
    }
    return Container(
      decoration: BoxDecoration(
        color: kb.readingSurfaceSolid,
        borderRadius: kb.borderRadiusTile,
        border: Border.all(color: kb.hairline, width: 0.5),
      ),
      clipBehavior: Clip.antiAlias,
      child: content,
    );
  }

  Widget _row(
    List<String> cells, {
    required String index,
    bool heading = false,
  }) => Row(
    children: [
      _cell(index, _indexWidth, heading: heading),
      for (var index = 0; index < _table.headers.length; index++)
        _cell(
          index < cells.length ? cells[index] : '',
          _cellWidth,
          heading: heading,
        ),
    ],
  );

  Widget _cell(String value, double width, {required bool heading}) {
    final kb = context.kb;
    final singleLine = truncateWorkspaceText(
      value,
      320,
    ).replaceAll(RegExp(r'[\r\n]+'), ' ');
    final label = singleLine.length == value.length
        ? singleLine
        : '$singleLine…';
    return SizedBox(
      width: width,
      child: DecoratedBox(
        decoration: BoxDecoration(
          border: Border(
            bottom: BorderSide(color: kb.hairline, width: 0.5),
            right: BorderSide(color: kb.hairline, width: 0.5),
          ),
        ),
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 7),
          child: Semantics(
            header: heading,
            child: SelectableText(
              label,
              maxLines: 1,
              style: kb
                  .uiTextStyle(
                    fontSize: 12.5,
                    fontWeight: heading ? FontWeight.w600 : FontWeight.w400,
                    color: heading ? kb.fg : kb.fgMuted,
                  )
                  .copyWith(fontFeatures: const [FontFeature.tabularFigures()]),
            ),
          ),
        ),
      ),
    );
  }
}
