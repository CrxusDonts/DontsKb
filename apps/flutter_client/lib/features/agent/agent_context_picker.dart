// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../data/api_client.dart';
import '../../ui/core/ui_core.dart';
import 'agent_protocol.dart';
import 'agent_quick_menu.dart';
import 'agent_ui_kit.dart';

Future<Map<String, dynamic>?> showAgentContextPicker(
  BuildContext context, {
  required ApiClient api,
  required String type,
  required AgentSkillCache skillCache,
  String? title,
}) => showDialog<Map<String, dynamic>>(
  context: context,
  builder: (_) => _ContextPicker(
    api: api,
    type: type,
    skillCache: skillCache,
    title: title,
  ),
);

class _ContextPicker extends StatefulWidget {
  const _ContextPicker({
    required this.api,
    required this.type,
    required this.skillCache,
    this.title,
  });
  final ApiClient api;
  final String type;
  final AgentSkillCache skillCache;
  final String? title;

  @override
  State<_ContextPicker> createState() => _ContextPickerState();
}

class _ContextPickerState extends State<_ContextPicker> {
  final query = TextEditingController();
  List<Map<String, dynamic>> items = [];
  String? cursor, error;
  bool loading = false;
  int generation = 0;

  @override
  void initState() {
    super.initState();
    if (widget.type != 'document') _search();
  }

  @override
  void dispose() {
    generation++;
    query.dispose();
    super.dispose();
  }

  Future<void> _search({bool more = false}) async {
    final value = query.text.trim();
    if (widget.type == 'document' && value.isEmpty) {
      setState(() {
        items = [];
        error = null;
      });
      return;
    }
    final request = ++generation;
    setState(() {
      loading = true;
      error = null;
    });
    try {
      final result = switch (widget.type) {
        'document' => await widget.api.get(
          '/api/v1/agent/context-documents',
          query: {'q': value},
        ),
        'capture' => await widget.api.get(
          '/api/v1/captures',
          query: {
            'view': 'all',
            'limit': 24,
            if (value.isNotEmpty) 'q': value,
            if (more && cursor != null) 'cursor': cursor,
          },
        ),
        _ => (await widget.skillCache.list()).where((item) {
          final q = value.toLowerCase();
          return q.isEmpty ||
              '${item['name'] ?? ''}'.toLowerCase().contains(q) ||
              '${item['description'] ?? ''}'.toLowerCase().contains(q);
        }).toList(),
      };
      if (!mounted || request != generation) return;
      final page = agentMap(result);
      final found = widget.type == 'capture'
          ? agentList(page['items'])
          : agentList(result);
      setState(() {
        items = more ? [...items, ...found] : found;
        cursor = widget.type == 'capture'
            ? page['nextCursor'] as String?
            : null;
        loading = false;
      });
    } catch (e) {
      if (mounted && request == generation) {
        setState(() {
          error = '$e';
          loading = false;
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final isSkill = widget.type == 'skill';
    final builtinSkills = isSkill
        ? items.where((item) => item['builtin'] == true).toList()
        : const <Map<String, dynamic>>[];
    final personalSkills = isSkill
        ? items.where((item) => item['builtin'] != true).toList()
        : const <Map<String, dynamic>>[];

    Widget row(Map<String, dynamic> item) {
      final title =
          '${item['title'] ?? item['displayTitle'] ?? item['name'] ?? '未命名'}';
      final desc = '${item['snippet'] ?? item['description'] ?? ''}'.trim();
      final tempEnable = isSkill && item['enabled'] == false;
      return InkWell(
        borderRadius: kb.borderRadiusMenuItem,
        onTap: () => Navigator.pop(context, item),
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
          child: Row(
            children: <Widget>[
              Icon(
                isSkill
                    ? LucideIcons.sparkles
                    : widget.type == 'capture'
                    ? LucideIcons.inbox
                    : LucideIcons.fileText,
                size: 15,
                color: isSkill ? kb.primary : kb.fgMuted,
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: <Widget>[
                    Text(
                      title,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: kb.uiTextStyle(
                        fontSize: 13,
                        fontWeight: FontWeight.w500,
                        color: kb.fg,
                      ),
                    ),
                    if (desc.isNotEmpty)
                      Text(
                        desc,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted),
                      ),
                  ],
                ),
              ),
              if (tempEnable) ...<Widget>[
                const SizedBox(width: 8),
                const KbStatusPill(label: '本次临时启用', tone: KbStatusTone.warning),
              ],
            ],
          ),
        ),
      );
    }

    final viewport = MediaQuery.sizeOf(context);
    return ensureAgentShadTheme(
      context,
      child: AlertDialog(
        title: Text(
          widget.title ??
              switch (widget.type) {
                'document' => '添加页面',
                'capture' => '添加收集卡片',
                _ => '使用技能',
              },
        ),
        content: SizedBox(
          width: (viewport.width - 48).clamp(320.0, 480.0),
          height: (viewport.height * 0.72).clamp(280.0, 420.0),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: <Widget>[
              TextField(
                controller: query,
                autofocus: true,
                onSubmitted: (_) => _search(),
                decoration: InputDecoration(
                  hintText: widget.type == 'document' ? '搜索页面标题或内容' : '搜索',
                  prefixIcon: Icon(
                    LucideIcons.search,
                    size: 15,
                    color: kb.fgFaint,
                  ),
                  suffixIcon: IconButton(
                    tooltip: '搜索',
                    icon: Icon(
                      LucideIcons.cornerDownLeft,
                      size: 15,
                      color: kb.fgMuted,
                    ),
                    onPressed: _search,
                  ),
                ),
              ),
              const SizedBox(height: 10),
              if (loading) const AgentLoadingPlaceholder(lines: 3),
              if (error != null)
                AgentStatusBanner(
                  message: error!,
                  tone: KbStatusTone.danger,
                  margin: const EdgeInsets.only(bottom: 8),
                ),
              Expanded(
                child: ListView(
                  children: <Widget>[
                    if (isSkill) ...<Widget>[
                      if (builtinSkills.isNotEmpty) ...<Widget>[
                        _sectionLabel(kb, '内置技能'),
                        for (final item in builtinSkills) row(item),
                      ],
                      if (personalSkills.isNotEmpty) ...<Widget>[
                        _sectionLabel(kb, '我的技能'),
                        for (final item in personalSkills) row(item),
                      ],
                    ] else
                      for (final item in items) row(item),
                    if (cursor != null)
                      Center(
                        child: ShadButton.ghost(
                          size: ShadButtonSize.sm,
                          onPressed: loading ? null : () => _search(more: true),
                          child: const Text('加载更多'),
                        ),
                      ),
                    if (items.isEmpty && !loading && error == null)
                      KbEmptyState(
                        icon: LucideIcons.search,
                        title: widget.type == 'document' && query.text.isEmpty
                            ? '输入关键词搜索页面'
                            : '没有找到结果',
                      ),
                  ],
                ),
              ),
            ],
          ),
        ),
        actions: <Widget>[
          ShadButton.ghost(
            onPressed: () => Navigator.pop(context),
            child: const Text('关闭'),
          ),
        ],
      ),
    );
  }

  Widget _sectionLabel(KbTokens kb, String label) => Padding(
    padding: const EdgeInsets.fromLTRB(10, 8, 10, 4),
    child: Text(
      label,
      style: kb.uiTextStyle(
        fontSize: 11.5,
        fontWeight: FontWeight.w600,
        color: kb.fgMuted,
      ),
    ),
  );
}
