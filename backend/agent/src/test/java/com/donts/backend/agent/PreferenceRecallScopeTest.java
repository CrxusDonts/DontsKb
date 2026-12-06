package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.assertThat;

import com.donts.backend.agent.domain.memory.service.PreferenceRecallScope;
import org.junit.jupiter.api.Test;

class PreferenceRecallScopeTest {
  @Test
  void matchesCurrentScopeOrExactMemoryIdWithoutDependingOnHistory() {
    assertThat(PreferenceRecallScope.matches("月底请写周报", null, "周报", "memory-id")).isTrue();
    assertThat(PreferenceRecallScope.matches("忘记 memory-id。", null, "周报", "memory-id")).isTrue();
    assertThat(PreferenceRecallScope.matches(null, null, null, "memory-id")).isTrue();
    assertThat(PreferenceRecallScope.matches("帮我写一篇博客聊架构", null, "技术博客", "memory-id")).isTrue();
    assertThat(PreferenceRecallScope.matches("帮我改写这篇文章", null, "技术博客与文章", "memory-id")).isTrue();
    assertThat(PreferenceRecallScope.matches("写一封邮件", null, "周报", "memory-id")).isFalse();
  }

  @Test
  void extendsOnlyExplicitContinuationIntoTheFrozenPreviousGoal() {
    String previous = "请起草团队周报";
    assertThat(PreferenceRecallScope.matches("接着写。", previous, "周报", "memory-id")).isTrue();
    assertThat(PreferenceRecallScope.matches("沿用刚才那份，标题短一些", previous, "周报", "memory-id")).isTrue();
    assertThat(PreferenceRecallScope.matches("继续执行", previous, "周报", "memory-id")).isFalse();
    assertThat(PreferenceRecallScope.matches("接着写。", null, "周报", "memory-id")).isFalse();
    assertThat(PreferenceRecallScope.matches("接着写一封信。", previous, "周报", "memory-id")).isFalse();
    assertThat(PreferenceRecallScope.matches("请写会议纪要。", previous, "周报", "memory-id")).isFalse();
    assertThat(PreferenceRecallScope.matches("他说接着写。", previous, "周报", "memory-id")).isFalse();
    assertThat(PreferenceRecallScope.matches("接着写。", "刚刚在写月报", "周报", "memory-id")).isFalse();
    assertThat(
            PreferenceRecallScope.matches(
                "continue writing it.", "Draft a weekly report", "weekly report", "memory-id"))
        .isTrue();
  }
}
