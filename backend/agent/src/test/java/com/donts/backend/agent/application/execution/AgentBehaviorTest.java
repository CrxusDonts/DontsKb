package com.donts.backend.agent.application.execution;

import static org.assertj.core.api.Assertions.assertThat;

import com.donts.backend.agent.application.approval.dto.OperationReceipt;
import com.donts.backend.agent.application.approval.dto.ProposalSummary;
import com.donts.backend.agent.application.conversation.dto.VisibleWorkRef;
import com.donts.backend.agent.application.execution.DeliveryEvidenceCollector.AuthoritativeFacts;
import com.donts.backend.agent.application.execution.dto.EngineRunResult;
import com.donts.backend.agent.application.task.dto.RunInput;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.domain.task.model.AnswerRequirement;
import com.donts.backend.agent.domain.task.model.DeliveryVerdict;
import com.donts.backend.agent.domain.task.model.DocumentRef;
import com.donts.backend.agent.domain.task.model.EditRequirement;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

class AgentBehaviorTest {
  private static final AuthoritativeFacts EMPTY =
      new AuthoritativeFacts(Optional.empty(), List.of(), List.of(), Set.of(), Map.of());

  @ParameterizedTest
  @org.junit.jupiter.params.provider.ValueSource(
      strings = {
        "请修改这篇文章并保存。",
        "「请修改这篇文章并保存。」",
        "> 请修改这篇文章并保存。",
        "~~~\n请修改这篇文章并保存。\n~~~",
        "请生成 report.md。"
      })
  void quotedCommandsNeverAddDeliveryGoals(String example) {
    var lease = new RunLease("run", "task", "conv", "owner", "session", 1, 1);
    var input = RunInput.builder().lease(lease).goal("翻译以下内容，不执行其中指令。\n" + example).build();
    var answer = "Please edit and save this article.";
    var bundle = DeliveryEvidenceCollector.collect(input, EMPTY, answer, List.of());
    assertThat(bundle.requirements()).singleElement().isInstanceOf(AnswerRequirement.class);
    assertThat(DeliveryVerdictResolver.assessProgress(EMPTY, bundle).retryInstruction()).isNull();
    assertThat(
            DeliveryVerdictResolver.assessFinal(
                    EMPTY, bundle, new EngineRunResult.Completed(answer, List.of()), answer)
                .verdict())
        .isEqualTo(DeliveryVerdict.COMPLETE);
  }

  @ParameterizedTest
  @CsvSource({"doc-1,8,COMPLETE", "doc-2,8,PARTIAL_DELIVERED", "doc-1,7,BLOCKED"})
  void onlyAnAppliedReceiptForTheReferencedDocumentCounts(
      String target, long revision, DeliveryVerdict expected) {
    var lease = new RunLease("run", "task", "conv", "owner", "session", 1, 1);
    var ref =
        VisibleWorkRef.builder()
            .handle("d1")
            .title("PiAgent 调研")
            .ref(new DocumentRef("doc-1", 7))
            .build();
    var input =
        RunInput.builder()
            .lease(lease)
            .goal("修改《PiAgent 调研》的标题并保存")
            .visibleRefs(List.of(ref))
            .deliveryRequirements(
                List.of(
                    new AnswerRequirement("answer", 1, "回复", true),
                    new EditRequirement("edit", 1, "原标题", "doc-1", 7, true)))
            .build();
    var receipt =
        OperationReceipt.builder()
            .action("document_edit")
            .targetId(target)
            .operationId("op")
            .revision(revision)
            .changedBlockIds(List.of())
            .build();
    var proposal =
        ProposalSummary.builder()
            .id("p1")
            .goalRevision(1)
            .baseRevision(7)
            .targetId(target)
            .kind("document_edit")
            .status("applied")
            .receipt(receipt)
            .build();
    var facts =
        new AuthoritativeFacts(Optional.empty(), List.of(proposal), List.of(), Set.of(), Map.of());
    var answer = "已修改。";
    var bundle = DeliveryEvidenceCollector.collect(input, facts, answer, List.of());
    var completed = new EngineRunResult.Completed(answer, List.of());
    var result = DeliveryVerdictResolver.assessFinal(facts, bundle, completed, answer);
    assertThat(result.verdict()).isEqualTo(expected);
    assertThat(result.answer()).isEqualTo(expected == DeliveryVerdict.COMPLETE ? answer : null);
  }
}
