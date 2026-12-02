import 'package:timezone/data/latest_all.dart' as database;
import 'package:timezone/timezone.dart' as tz;

final _locations = (() {
  database.initializeTimeZones();
  return tz.timeZoneDatabase.locations;
})();

tz.Location? scheduleZone(String name) =>
    name == 'UTC' ? tz.UTC : _locations[name];

String _two(int value) => value.toString().padLeft(2, '0');
String scheduleDay(DateTime value) =>
    '${value.year}-${_two(value.month)}-${_two(value.day)}';
String scheduleClock(int hour, int minute) => '${_two(hour)}:${_two(minute)}';

String localScheduleInstant(DateTime value) {
  final local = value.toLocal();
  return '${scheduleDay(local)} ${scheduleClock(local.hour, local.minute)}（本地时间）';
}

String scheduleInstant(DateTime value, String zone) {
  final location = scheduleZone(zone);
  final time = tz.TZDateTime.from(value, location ?? tz.UTC);
  return '${scheduleDay(time)} ${scheduleClock(time.hour, time.minute)}${location == null ? ' UTC' : ''}';
}

enum ScheduleFrequency {
  daily('每天'),
  weekdays('工作日'),
  weekly('每周'),
  monthly('每月'),
  custom('自定义');

  const ScheduleFrequency(this.label);
  final String label;
}

const scheduleWeekdays = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];

class ScheduleCron {
  const ScheduleCron(this.frequency, this.hour, this.minute, this.day);
  final ScheduleFrequency frequency;
  final int hour, minute, day;

  static ScheduleCron parse(String? raw) {
    final fields = raw?.trim().split(RegExp(r'\s+')) ?? [];
    if (fields.length == 5 && fields[3] == '*') {
      final hour = int.tryParse(fields[1]), minute = int.tryParse(fields[0]);
      if (hour != null &&
          hour >= 0 &&
          hour < 24 &&
          minute != null &&
          minute >= 0 &&
          minute < 60) {
        final weekday = int.tryParse(fields[4]);
        final day = int.tryParse(fields[2]);
        if (fields[2] == '*') {
          if (fields[4] == '*') {
            return ScheduleCron(ScheduleFrequency.daily, hour, minute, 1);
          }
          if (fields[4] == '1-5' || fields[4] == '1,2,3,4,5') {
            return ScheduleCron(ScheduleFrequency.weekdays, hour, minute, 1);
          }
          if (weekday != null && weekday >= 0 && weekday <= 7) {
            return ScheduleCron(
              ScheduleFrequency.weekly,
              hour,
              minute,
              weekday == 0 ? 7 : weekday,
            );
          }
        } else if (fields[4] == '*' && day != null && day >= 1 && day <= 31) {
          return ScheduleCron(ScheduleFrequency.monthly, hour, minute, day);
        }
      }
    }
    return const ScheduleCron(ScheduleFrequency.custom, 9, 0, 1);
  }

  String expression(String custom) => switch (frequency) {
    ScheduleFrequency.daily => '$minute $hour * * *',
    ScheduleFrequency.weekdays => '$minute $hour * * 1-5',
    ScheduleFrequency.weekly => '$minute $hour * * ${day % 7}',
    ScheduleFrequency.monthly => '$minute $hour $day * *',
    ScheduleFrequency.custom => custom.trim(),
  };

  String describe(String raw) {
    final time = scheduleClock(hour, minute);
    switch (frequency) {
      case ScheduleFrequency.daily:
      case ScheduleFrequency.weekdays:
        return '${frequency.label} $time';
      case ScheduleFrequency.weekly:
        return '每${scheduleWeekdays[day - 1]} $time';
      case ScheduleFrequency.monthly:
        return '每月 $day 日 $time';
      case ScheduleFrequency.custom:
        final fields = raw.trim().split(RegExp(r'\s+'));
        if (fields.length != 5) return raw;
        final [minute, hour, day, month, weekday] = fields;
        if (day == '*' && month == '*' && weekday == '*' && hour == '*') {
          if (minute == '*') return '每分钟';
          if (RegExp(r'^\*/\d+$').hasMatch(minute)) {
            return '每 ${minute.substring(2)} 分钟';
          }
          if (int.tryParse(minute) != null) return '每小时 $minute 分';
        }
        return [
          if (month != '*') '月 $month',
          if (day != '*') '日 $day',
          if (weekday != '*') '星期 $weekday',
          if (hour != '*') '小时 $hour',
          '分钟 $minute',
        ].join(' · ');
    }
  }
}
