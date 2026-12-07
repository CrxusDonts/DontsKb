package com.donts.backend.agent.infrastructure.persistence.task;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

class TaskBudgetLimitResolverTest {
  @Test
  void fallsBackToDefaultLimitsWhenRowOrAttributesMissing() {
    TaskBudgetLimits fromNullRow = TaskBudgetLimitResolver.resolve(null);
    TaskBudgetLimits fromBlankJson = TaskBudgetLimitResolver.resolve("   ", 1);
    TaskBudgetLimits fromEmptyJson = TaskBudgetLimitResolver.resolve("{}", 1);

    TaskBudgetLimits expected = new TaskBudgetLimits(12, 32, 300_000L);
    assertThat(fromNullRow).isEqualTo(expected);
    assertThat(fromBlankJson).isEqualTo(expected);
    assertThat(fromEmptyJson).isEqualTo(expected);
  }

  @Test
  void usesSandboxDefaultsOnlyWhenSandboxIsActivatedWithoutPolicyLimits() {
    String activatedJson = "{\"sandbox\":{\"activated\":true,\"templateId\":\"tpl-1\"}}";
    String inactiveJson = "{\"sandbox\":{\"activated\":false,\"templateId\":\"tpl-1\"}}";

    assertThat(TaskBudgetLimitResolver.resolve(activatedJson, 1))
        .isEqualTo(new TaskBudgetLimits(30, 80, 600_000L));
    assertThat(TaskBudgetLimitResolver.resolve(inactiveJson, 1))
        .isEqualTo(new TaskBudgetLimits(12, 32, 300_000L));
  }

  @Test
  void prefersExplicitExecutionPolicyLimitsForCurrentBudgetEpochAndIgnoresUnknownFields() {
    String attributesJson =
        """
        {
          "capabilities": {"schemaVersion": "2"},
          "toolServices": {"e2b": "v1"},
          "sandbox": {"activated": true},
          "executionPolicies": {
            "1": {
              "ownerId": "owner-1",
              "taskId": "task-1",
              "budgetEpoch": 1,
              "limits": {
                "modelRequests": 128,
                "toolCalls": 512,
                "activeMillis": 3600000,
                "outputTokens": 1048576
              }
            },
            "2": {
              "limits": {
                "modelRequests": 5,
                "toolCalls": 10,
                "activeMillis": 120000
              }
            }
          }
        }
        """;

    assertThat(TaskBudgetLimitResolver.resolve(new TaskBudgetPolicyRow(attributesJson, 1)))
        .isEqualTo(new TaskBudgetLimits(128, 512, 3_600_000L));
    assertThat(TaskBudgetLimitResolver.resolve(new TaskBudgetPolicyRow(attributesJson, 2)))
        .isEqualTo(new TaskBudgetLimits(5, 10, 120_000L));
    // 未冻结的第 3 周期回退至沙箱激活默认额度。
    assertThat(TaskBudgetLimitResolver.resolve(new TaskBudgetPolicyRow(attributesJson, 3)))
        .isEqualTo(new TaskBudgetLimits(30, 80, 600_000L));
  }

  @Test
  void fallsBackPerMetricWhenPolicyLimitsArePartial() {
    String partialJson =
        """
        {
          "sandbox": {"activated": true},
          "executionPolicies": {
            "1": {
              "limits": {
                "modelRequests": 42
              }
            }
          }
        }
        """;

    assertThat(TaskBudgetLimitResolver.resolve(partialJson, 1))
        .isEqualTo(new TaskBudgetLimits(42, 80, 600_000L));
  }
}
