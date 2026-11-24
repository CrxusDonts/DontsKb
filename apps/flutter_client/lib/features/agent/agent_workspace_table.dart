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
  });

  final String source;
  final bool tsv;

  @override
  State<AgentWorkspaceTable> createState() => _AgentWorkspaceTableState();
}

class _AgentWorkspaceTableState extends State<AgentWorkspaceTable> {
  static const double _indexWidth = 44;
  static const double _cellWidth = 156;
  late WorkspaceDelimitedTable _table;
  bool _showSource = false;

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
    final format = _table.delimiter == '\t' ? 'TSV' : 'CSV';
    final summary =
        '${_table.rows.length} 行 · ${_table.headers.length} 列 · $format'
        '${_table.truncated ? '（已截断预览）' : ''}';
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Wrap(
          crossAxisAlignment: WrapCrossAlignment.center,
          spacing: 12,
          runSpacing: 6,
          children: [
            AgentWorkspacePreviewMode(
              label: '表格显示方式',
              primary: '表格',
              showSource: _showSource,
              onChanged: (value) => setState(() => _showSource = value),
            ),
            Text(summary),
          ],
        ),
        const SizedBox(height: 8),
        Expanded(
          child: _showSource
              ? AgentWorkspaceSource(source: widget.source)
              : _buildTable(),
        ),
        if (_table.truncated && !_showSource)
          const Padding(
            padding: EdgeInsets.only(top: 8),
            child: Text('最多预览前 200 行、50 列和约 52 万字符。请下载查看完整数据。'),
          ),
      ],
    );
  }

  Widget _buildTable() {
    if (_table.headers.isEmpty) return const Center(child: Text('表格内容为空。'));
    final kb = context.kb;
    return Container(
      decoration: BoxDecoration(
        color: kb.surface,
        borderRadius: kb.borderRadiusCard,
        border: Border.all(color: kb.line),
      ),
      clipBehavior: Clip.antiAlias,
      child: LayoutBuilder(
        builder: (context, constraints) => SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          child: SizedBox(
            width: _indexWidth + _table.headers.length * _cellWidth,
            height: constraints.maxHeight,
            child: Column(
              children: [
                ColoredBox(
                  color: kb.subtle,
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
      ),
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
            bottom: BorderSide(color: kb.line),
            right: BorderSide(color: kb.line),
          ),
        ),
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 7),
          child: Semantics(
            header: heading,
            child: SelectableText(
              label,
              maxLines: 1,
              style: kb.uiTextStyle(
                fontSize: 12.5,
                fontWeight: heading ? FontWeight.w600 : FontWeight.w400,
                color: heading ? kb.fg : kb.fgMuted,
              ),
            ),
          ),
        ),
      ),
    );
  }
}
