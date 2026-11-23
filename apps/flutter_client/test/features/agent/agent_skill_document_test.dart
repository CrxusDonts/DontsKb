import 'package:dontskb_client/features/agent/agent_skill_document.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('form mode preserves descriptions and unrelated YAML metadata', () {
    final parsed = parseSkillFields('''
---
name: 'note-review' # maintained name
description: |- # human description
  第一行
  第二行
metadata:
  author: Notes team
---

检查文章。
''');
    expect(parsed?.name, 'note-review');
    expect(parsed?.description, '第一行\n第二行');
    expect(parsed?.body, '检查文章。\n');
    expect(
      composeSkillMd(parsed!),
      contains('metadata:\n  author: Notes team'),
    );
    expect(parseSkillFields(composeSkillMd(parsed)), parsed);
  });

  test('an alias in a required field stays in source mode', () {
    expect(
      parseSkillFields(
        '---\nauthor-note: &description Notes\nname: sample\ndescription: *description\n---\n正文',
      ),
      isNull,
    );
  });
}
