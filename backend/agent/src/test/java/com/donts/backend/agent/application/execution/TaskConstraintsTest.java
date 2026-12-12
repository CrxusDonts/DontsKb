package com.donts.backend.agent.application.execution;

import static org.assertj.core.api.Assertions.assertThat;

import com.donts.backend.agent.application.approval.dto.OperationReceipt;
import com.donts.backend.agent.application.approval.dto.ProposalSummary;
import com.donts.backend.agent.application.execution.DeliveryEvidenceCollector.AuthoritativeFacts;
import com.donts.backend.agent.application.execution.dto.EngineRunResult;
import com.donts.backend.agent.application.sandbox.dto.ExecutionInputs;
import com.donts.backend.agent.application.task.dto.CapabilitySnapshot;
import com.donts.backend.agent.application.task.dto.DeliveryTarget;
import com.donts.backend.agent.application.task.dto.RunInput;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.domain.task.model.ApprovalMode;
import com.donts.backend.agent.domain.task.model.DeliveryAssessment;
import com.donts.backend.agent.domain.task.model.DeliveryVerdict;
import com.donts.backend.agent.domain.task.model.ReadOnlyPolicy;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import org.junit.jupiter.api.Test;

class TaskConstraintsTest {
  private static final String FIRST = "129119cc-3275-4202-bc06-d8c1fd20891d";
  private static final String SECOND = "a0b186b5-3fdc-4074-a03e-a940b0a273f6";
  private static final String EDIT = "document_edit";
  private static final String ANSWER = "全部保存，文件已生成。";
  private static final RunLease LEASE =
      new RunLease("run", "task", "conv", "owner", "session", 1, 1);

  @Test
  void readOnlyRemovesEveryUnclassifiedCapabilityAndDisablesBypass() {
    var snapshot = snapshot(new ExecutionInputs(List.of(), null, true, List.of()));
    assertThat(snapshot.toolNames()).containsExactlyInAnyOrder("capture", "read_doc");
    assertThat(snapshot.sandboxEnabled()).isFalse();
    assertThat(snapshot.approvalMode()).isEqualTo(ApprovalMode.DEFAULT);
    assertThat(snapshot.askToolNames()).isEmpty();
    assertThat(snapshot.artifactKinds()).isEmpty();
    assertThat(ReadOnlyPolicy.allows("capture", Map.of("action", "get"))).isTrue();
    assertThat(ReadOnlyPolicy.allows("capture", Map.of("action", "create"))).isFalse();
    assertThat(ReadOnlyPolicy.allows("manage_doc", Map.of())).isFalse();
    assertThat(ReadOnlyPolicy.allows("future", Map.of("action", "list"))).isFalse();
    var input = input(snapshot);
    assertThat(DeliveryEvidenceCollector.requirementsFor(input)).hasSize(1);
  }

  @Test
  void identicalOutputPathsKeepTheirIdentityAcrossSteering() {
    var bare = new DeliveryTarget("output", null, null, "report.md");
    var rooted = new DeliveryTarget("output", null, null, "outputs/report.md");
    assertThat(bare).isEqualTo(rooted);
    assertThat(bare.requirement("task", 1)).isEqualTo(rooted.requirement("task", 1));
    assertThat(bare.requirement("task", 2).deliveryId())
        .isEqualTo(rooted.requirement("task", 1).deliveryId());
    assertThat(bare.requirement("task", 2).deliveryId())
        .isNotEqualTo(rooted.requirement("other", 2).deliveryId());
  }

  @Test
  void aReplayedOperationOrDifferentBaseCannotSatisfyAnotherTarget() {
    var first = new DeliveryTarget(EDIT, FIRST, 7L, null);
    var second = new DeliveryTarget(EDIT, SECOND, 7L, null);
    var input =
        input(snapshot(new ExecutionInputs(List.of(), null, false, List.of(first, second))));
    var one = applied(first, "op1", 7);
    for (var other : List.of(applied(second, "op1", 7), applied(second, "op2", 6))) {
      var incomplete = assess(input, List.of(one, other));
      assertThat(incomplete.verdict()).isEqualTo(DeliveryVerdict.PARTIAL_DELIVERED);
      assertThat(incomplete.answer()).isNull();
      assertThat(incomplete.items())
          .filteredOn(item -> item.isDelivered() && item.kind().equals(EDIT))
          .hasSize(1);
    }
    var done = assess(input, List.of(one, applied(second, "op2", 7)));
    assertThat(done.verdict()).isEqualTo(DeliveryVerdict.COMPLETE);
    assertThat(done.answer()).isEqualTo(ANSWER);
  }

  private static RunInput input(CapabilitySnapshot snapshot) {
    return RunInput.builder()
        .lease(LEASE)
        .goal("请修改文章并生成 result.pdf")
        .capabilities(snapshot)
        .deliveryRequirements(snapshot.executionInputs().requirements("task", 1))
        .build();
  }

  private static CapabilitySnapshot snapshot(ExecutionInputs inputs) {
    return CapabilitySnapshot.builder()
        .schemaVersion(2)
        .taskId("task")
        .admissionGoalRevision(1)
        .toolNames(Set.of("capture", "read_doc", "write_doc", "future"))
        .askToolNames(Set.of("write_doc"))
        .artifactKinds(Set.of("html"))
        .sandboxEnabled(true)
        .mcpScopes(List.of())
        .executionInputs(inputs)
        .approvalMode(ApprovalMode.BYPASS)
        .build();
  }

  private static DeliveryAssessment assess(RunInput input, List<ProposalSummary> proposals) {
    var facts = new AuthoritativeFacts(Optional.empty(), proposals, List.of(), Set.of(), Map.of());
    var bundle = DeliveryEvidenceCollector.collect(input, facts, ANSWER, List.of());
    return DeliveryVerdictResolver.assessFinal(
        facts, bundle, new EngineRunResult.Completed(ANSWER, List.of()), ANSWER);
  }

  private static ProposalSummary applied(DeliveryTarget target, String op, long base) {
    var receipt =
        OperationReceipt.builder()
            .action(EDIT)
            .targetId(target.documentId())
            .operationId(op)
            .revision(8)
            .changedBlockIds(List.of())
            .build();
    return ProposalSummary.builder()
        .id(target.documentId())
        .goalRevision(1)
        .baseRevision(base)
        .deliveryId(target.requirement("task", 1).deliveryId())
        .targetId(target.documentId())
        .kind(EDIT)
        .status("applied")
        .receipt(receipt)
        .build();
  }
}
