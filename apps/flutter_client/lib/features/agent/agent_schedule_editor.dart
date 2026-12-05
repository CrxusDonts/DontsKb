// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:timezone/timezone.dart' as tz;

import '../../ui/core/ui_core.dart';
import 'agent_conversation_schedules.dart';
import 'agent_schedule_time.dart';

Future<void> showAgentScheduleEditor(
  BuildContext context,
  AgentSchedule record,
  AgentConversationSchedules store,
) {
  return showKbBottomSheet<void>(
    context: context,
    showDragHandle: true,
    constraints: const BoxConstraints(maxWidth: 520),
    builder: (_) => scopeScheduleDialog(
      store,
      _ScheduleEditor(record: record, store: store),
    ),
  );
}

/// A modal route outlives its originating task card when the chat is switched.
Widget scopeScheduleDialog(AgentConversationSchedules store, Widget child) =>
    ValueListenableBuilder<bool>(
      valueListenable: store.selected,
      child: child,
      builder: (context, selected, child) {
        if (selected && store.isCurrent()) return child!;
        final route = ModalRoute.of(context);
        WidgetsBinding.instance.addPostFrameCallback((_) {
          if (route != null && route.isActive) {
            route.navigator?.removeRoute(route);
          }
        });
        return const SizedBox.shrink();
      },
    );

class _ScheduleEditor extends StatefulWidget {
  const _ScheduleEditor({required this.record, required this.store});
  final AgentSchedule record;
  final AgentConversationSchedules store;
  @override
  State<_ScheduleEditor> createState() => _ScheduleEditorState();
}

class _ScheduleEditorState extends State<_ScheduleEditor> {
  late final _instruction = TextEditingController(
    text: widget.record.instruction,
  );
  late final _zone = TextEditingController(text: widget.record.timeZone);
  late final _custom = TextEditingController(text: widget.record.cron);
  late bool _once = widget.record.type == 'once';
  late final _original = tz.TZDateTime.from(
    widget.record.runAt ?? widget.record.nextRunAt ?? DateTime.now(),
    scheduleZone(widget.record.timeZone) ?? tz.UTC,
  );
  late DateTime _date = DateTime(
    _original.year,
    _original.month,
    _original.day,
  );
  late TimeOfDay _onceTime = TimeOfDay.fromDateTime(_original);
  late final _parsed = ScheduleCron.parse(widget.record.cron);
  late ScheduleFrequency _frequency = widget.record.cron == null
      ? ScheduleFrequency.daily
      : _parsed.frequency;
  late var _day = _parsed.day;
  late TimeOfDay _recurringTime = TimeOfDay(
    hour: _parsed.hour,
    minute: _parsed.minute,
  );
  bool _saving = false;
  String? _error;

  @override
  void dispose() {
    _instruction.dispose();
    _zone.dispose();
    _custom.dispose();
    super.dispose();
  }

  Future<void> _pickDate() async {
    final date = await showDatePicker(
      context: context,
      initialDate: _date,
      firstDate: DateTime(_date.year < 1970 ? _date.year : 1970),
      lastDate: DateTime(_date.year + 100, 12, 31),
    );
    if (date != null && mounted) setState(() => _date = date);
  }

  Future<void> _pickTime() async {
    final time = await showTimePicker(
      context: context,
      initialTime: _once ? _onceTime : _recurringTime,
    );
    if (time == null || !mounted) return;
    setState(() {
      if (_once) {
        _onceTime = time;
      } else {
        _recurringTime = time;
      }
    });
  }

  Future<void> _save() async {
    if (_saving) return;
    final instruction = _instruction.text.trim(), zone = _zone.text.trim();
    final location = scheduleZone(zone);
    String? error;
    String? cron;
    DateTime? instant;
    if (instruction.isEmpty) {
      error = '请输入任务指令';
    } else if (location == null) {
      error = '请输入有效时区，例如 Asia/Shanghai';
    } else if (_once) {
      // An unchanged wall time must retain the original instant, including
      // fractions of a second and the later occurrence of a DST overlap.
      if (widget.record.runAt != null &&
          zone == widget.record.timeZone &&
          DateUtils.isSameDay(_date, _original) &&
          _onceTime == TimeOfDay.fromDateTime(_original)) {
        instant = widget.record.runAt;
      } else {
        final wall = tz.TZDateTime(
          location,
          _date.year,
          _date.month,
          _date.day,
          _onceTime.hour,
          _onceTime.minute,
        );
        if (!DateUtils.isSameDay(wall, _date) ||
            wall.hour != _onceTime.hour ||
            wall.minute != _onceTime.minute) {
          error = '这个时间在所选时区不存在，请重新选择';
        }
        instant = wall;
      }
    } else {
      cron = ScheduleCron(
        _frequency,
        _recurringTime.hour,
        _recurringTime.minute,
        _day,
      ).expression(_custom.text);
      if (cron.split(RegExp(r'\s+')).length != 5) {
        error = '请输入五段 Cron 表达式（分 时 日 月 星期）';
      }
    }
    if (error != null) {
      setState(() => _error = error);
      return;
    }
    setState(() {
      _saving = true;
      _error = null;
    });
    try {
      await widget.store.change(widget.record, 'edit', {
        'instruction': instruction,
        'timeZone': zone,
        'type': _once ? 'once' : 'cron',
        'runAt': instant?.toUtc().toIso8601String(),
        'cron': cron,
      });
      if (mounted) Navigator.pop(context);
    } catch (error) {
      if (mounted) setState(() => _error = '保存失败：$error');
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final time = _once ? _onceTime : _recurringTime;
    final multilineOutline = OutlineInputBorder(
      borderRadius: kb.borderRadiusTile,
      borderSide: BorderSide(color: kb.hairline, width: 0.5),
    );
    final multilineFocusedOutline = OutlineInputBorder(
      borderRadius: kb.borderRadiusTile,
      borderSide: BorderSide(color: kb.amber, width: 1.2),
    );
    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(context).bottom),
      child: SafeArea(
        top: false,
        child: SingleChildScrollView(
          padding: const EdgeInsets.fromLTRB(22, 0, 22, 20),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(
                '编辑定时任务',
                style: kb.uiTextStyle(
                  fontSize: 20,
                  fontWeight: FontWeight.w700,
                  color: kb.fg,
                ),
              ),
              const SizedBox(height: 16),
              TextField(
                key: const ValueKey('schedule-instruction'),
                controller: _instruction,
                enabled: !_saving,
                minLines: 1,
                maxLines: 4,
                decoration: InputDecoration(
                  labelText: '任务指令',
                  border: multilineOutline,
                  enabledBorder: multilineOutline,
                  focusedBorder: multilineFocusedOutline,
                ),
              ),
              const SizedBox(height: 16),
              Align(
                alignment: Alignment.centerLeft,
                child: KbSegmentedControl<bool>(
                  value: _once,
                  options: const [
                    KbSegmentedOption(value: true, label: '单次执行'),
                    KbSegmentedOption(value: false, label: '定期执行'),
                  ],
                  onChanged: _saving
                      ? (_) {}
                      : (value) => setState(() => _once = value),
                ),
              ),
              const SizedBox(height: 12),
              if (!_once) ...<Widget>[
                KbSelect<ScheduleFrequency>(
                  label: '重复频率',
                  value: _frequency,
                  enabled: !_saving,
                  options: <KbSelectOption<ScheduleFrequency>>[
                    for (final frequency in ScheduleFrequency.values)
                      KbSelectOption<ScheduleFrequency>(
                        value: frequency,
                        label: frequency.label,
                      ),
                  ],
                  onChanged: _saving
                      ? null
                      : (frequency) {
                          if (frequency == null) return;
                          setState(() {
                            if (frequency == ScheduleFrequency.custom &&
                                _frequency != frequency) {
                              _custom.text = ScheduleCron(
                                _frequency,
                                _recurringTime.hour,
                                _recurringTime.minute,
                                _day,
                              ).expression(_custom.text);
                            }
                            if (frequency != _frequency) _day = 1;
                            _frequency = frequency;
                          });
                        },
                ),
                const SizedBox(height: 12),
              ],
              if (!_once &&
                  (_frequency == ScheduleFrequency.weekly ||
                      _frequency == ScheduleFrequency.monthly)) ...<Widget>[
                KbSelect<int>(
                  key: ValueKey(_frequency),
                  label: _frequency == ScheduleFrequency.weekly ? '星期' : '日期',
                  value: _day,
                  enabled: !_saving,
                  options: <KbSelectOption<int>>[
                    for (
                      var day = 1;
                      day <= (_frequency == ScheduleFrequency.weekly ? 7 : 31);
                      day++
                    )
                      KbSelectOption<int>(
                        value: day,
                        label: _frequency == ScheduleFrequency.weekly
                            ? scheduleWeekdays[day - 1]
                            : '$day 日',
                      ),
                  ],
                  onChanged: _saving
                      ? null
                      : (day) {
                          if (day != null) setState(() => _day = day);
                        },
                ),
                const SizedBox(height: 12),
              ],
              if (!_once && _frequency == ScheduleFrequency.custom)
                TextField(
                  key: const ValueKey('schedule-cron'),
                  controller: _custom,
                  enabled: !_saving,
                  decoration: const InputDecoration(
                    labelText: 'Cron 表达式',
                    helperText: '分 时 日 月 星期',
                  ),
                ),
              if (_once || _frequency != ScheduleFrequency.custom)
                Wrap(
                  spacing: 8,
                  children: [
                    if (_once)
                      OutlinedButton.icon(
                        onPressed: _saving ? null : _pickDate,
                        icon: const Icon(
                          Icons.calendar_today_outlined,
                          size: 16,
                        ),
                        label: Text(scheduleDay(_date)),
                      ),
                    OutlinedButton.icon(
                      onPressed: _saving ? null : _pickTime,
                      icon: const Icon(Icons.schedule_outlined, size: 16),
                      label: Text(scheduleClock(time.hour, time.minute)),
                    ),
                  ],
                ),
              const SizedBox(height: 12),
              TextField(
                controller: _zone,
                enabled: !_saving,
                autocorrect: false,
                decoration: const InputDecoration(
                  labelText: '时区',
                  hintText: 'Asia/Shanghai',
                ),
              ),
              if (_error != null)
                Padding(
                  padding: const EdgeInsets.only(top: 10),
                  child: Text(
                    _error!,
                    style: TextStyle(
                      color: Theme.of(context).colorScheme.error,
                    ),
                  ),
                ),
              const SizedBox(height: 18),
              Align(
                alignment: Alignment.centerRight,
                child: FilledButton(
                  onPressed: _saving ? null : _save,
                  child: KbBusyLabel(
                    busy: _saving,
                    label: '保存',
                    busyLabel: '保存中',
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
