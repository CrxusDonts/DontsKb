package com.donts.backend.agent.infrastructure.engine;

import com.donts.backend.agent.application.content.DocumentCandidates;
import com.donts.backend.agent.application.content.dto.EditCheckpoint;
import com.donts.backend.agent.application.conversation.dto.DocumentDraftRequest;
import com.donts.backend.agent.application.material.dto.MaterialView;
import com.donts.backend.agent.application.material.port.TaskMaterialStore;
import com.donts.backend.agent.application.skill.dto.FrozenSkill;
import com.donts.backend.agent.application.task.dto.CapabilitySnapshot;
import com.donts.backend.agent.application.task.dto.RunInput;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.domain.task.model.ConversationExchange;
import com.donts.backend.agent.domain.task.model.DeliveryRequirement;
import com.donts.backend.agent.domain.task.model.OutputRequirement;
import com.donts.backend.agent.infrastructure.engine.checkpoint.FencedAgentStateStore;
import com.donts.backend.agent.infrastructure.engine.context.OutputInputMessages;
import com.donts.backend.agent.infrastructure.engine.prompt.AgentPrompt;
import com.donts.backend.agent.infrastructure.engine.prompt.PromptContextData;
import com.donts.backend.agent.infrastructure.sandbox.DemandSandbox;
import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.message.Msg;
import io.agentscope.core.message.MsgRole;
import io.agentscope.core.state.AgentStateStore;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import lombok.RequiredArgsConstructor;

/** 装配单次运行发给模型的初始消息上下文（历史回放、材料、技能、交付诉求与本轮目标）。 */
@RequiredArgsConstructor
class AgentInitialInputAssembler {
  /** 框架检查点状态持久化存储。 */
  private final AgentStateStore agentStateStore;

  /** 首轮由用户明确选定的产物资料。 */
  private final OutputInputMessages outputInputs;

  /** 读取文档编辑检查点。 */
  private final DocumentCandidates documentCandidates;

  /** 任务冻结材料清单读取端口。 */
  private final TaskMaterialStore materialStore;

  ArrayList<Msg> assemble(RunInput runInput, DemandSandbox session) {
    RunLease lease = runInput.lease();
    CapabilitySnapshot snapshot = runInput.capabilities();
    ArrayList<Msg> input = new ArrayList<>();
    if (!agentStateStore.exists(lease.ownerId(), FencedAgentStateStore.checkpointId(lease))) {
      addInitialContext(input, runInput);
      input.addAll(outputInputs.load(lease, snapshot.inputOutputs()));
    }
    if (runInput.previousOutput() != null && !runInput.previousOutput().isBlank()) {
      Msg previousOutput =
          Msg.builder()
              .role(MsgRole.USER)
              .textContent(
                  PromptContextData.render(AgentPrompt.PREVIOUS_OUTPUT, runInput.previousOutput()))
              .build();
      input.add(previousOutput);
    }
    EditCheckpoint editCheckpoint = null;
    if (snapshot.toolNames().contains(AgentToolNames.PREPARE_DOCUMENT_EDIT)) {
      editCheckpoint = documentCandidates.editCheckpoint(lease);
      if (editCheckpoint != null && editCheckpoint.hasEdits()) {
        Msg checkpointMessage =
            Msg.builder()
                .role(MsgRole.USER)
                .textContent(PromptContextData.render(AgentPrompt.EDIT_CHECKPOINT, editCheckpoint))
                .build();
        input.add(checkpointMessage);
      }
    }
    List<MaterialView> materials = materialStore.materialViews(lease);
    if (!materials.isEmpty()) {
      Msg context =
          Msg.builder()
              .role(MsgRole.USER)
              .textContent(PromptContextData.render(AgentPrompt.MATERIAL_CONTEXT, materials))
              .build();
      input.add(context);
    }
    if (session != null
        && session.getInputs() != null
        && !session.getInputs().inputAssetIds().isEmpty()) {
      Msg executionInputs =
          Msg.builder()
              .role(MsgRole.USER)
              .textContent(
                  PromptContextData.render(AgentPrompt.EXECUTION_INPUTS, session.getInputs()))
              .build();
      input.add(executionInputs);
    }
    List<String> pinnedSkills =
        snapshot.skills().stream().filter(FrozenSkill::pinned).map(FrozenSkill::name).toList();
    if (!pinnedSkills.isEmpty()) {
      Msg pinned =
          Msg.builder()
              .role(MsgRole.USER)
              .textContent(PromptContextData.render(AgentPrompt.PINNED_SKILLS, pinnedSkills))
              .build();
      input.add(pinned);
    }
    addRequestedFiles(input, runInput.deliveryRequirements());
    addRequestedDraft(input, snapshot.documentDraft(), editCheckpoint);
    Msg goal = Msg.builder().role(MsgRole.USER).textContent(runInput.goal()).build();
    input.add(goal);
    return input;
  }

  private static void addInitialContext(List<Msg> input, RunInput runInput) {
    if (runInput.history() == null) {
      return;
    }
    if (runInput.history().compactionSummary() != null) {
      Msg compaction =
          Msg.builder()
              .role(MsgRole.USER)
              .textContent(
                  PromptContextData.render(
                      AgentPrompt.HISTORY_COMPACTION, runInput.history().compactionSummary()))
              .build();
      input.add(compaction);
    }
    if (!runInput.history().recap().isEmpty()) {
      Msg recap =
          Msg.builder()
              .role(MsgRole.USER)
              .textContent(
                  PromptContextData.render(AgentPrompt.HISTORY_RECAP, runInput.history().recap()))
              .build();
      input.add(recap);
    }
    for (ConversationExchange exchange : runInput.history().exchanges()) {
      if (exchange.question() != null) {
        Msg question = Msg.builder().role(MsgRole.USER).textContent(exchange.question()).build();
        input.add(question);
      }
      if (exchange.answer() != null && !exchange.answer().isBlank()) {
        Msg answer = Msg.builder().role(MsgRole.ASSISTANT).textContent(exchange.answer()).build();
        input.add(answer);
      }
      if (exchange.status() != null && !"completed".equals(exchange.status())) {
        Map<String, Object> state = new LinkedHashMap<>();
        state.put("status", exchange.status());
        if (exchange.reason() != null) {
          state.put("reason", exchange.reason());
        }
        Msg outcome =
            Msg.builder()
                .role(MsgRole.USER)
                .textContent("以上历史任务的已记录状态（数据）：" + JsonUtils.toJson(state))
                .build();
        input.add(outcome);
      }
    }
    if (runInput.history().omitted() > 0) {
      Msg omitted =
          Msg.builder()
              .role(MsgRole.USER)
              .textContent("历史窗口省略 " + runInput.history().omitted() + " 轮对话（数量或字符上限）。")
              .build();
      input.add(omitted);
    }
    if (!runInput.visibleRefs().isEmpty()) {
      Msg facts =
          Msg.builder()
              .role(MsgRole.USER)
              .textContent(
                  PromptContextData.render(AgentPrompt.WORKING_SET, runInput.visibleRefs()))
              .build();
      input.add(facts);
    }
  }

  private static void addRequestedDraft(
      List<Msg> input, DocumentDraftRequest draft, EditCheckpoint checkpoint) {
    if (draft == null) {
      return;
    }
    String instruction =
        DocumentDraftRequest.CREATE.equals(draft.kind())
            ? "本轮需要新建文章草稿。用 prepare_document_create 构建候选稿，再用 apply_document_candidate 提交用户审阅。"
            : "本轮需要增补已选文章 "
                + draft.documentId()
                + " 的 r"
                + (checkpoint == null
                    ? draft.baseRevision()
                    : checkpoint.resumeRevision(draft.documentId(), draft.baseRevision()))
                + "。保留原正文，用 prepare_document_edit 准备插入操作，再用 apply_document_candidate 提交用户审阅。";
    Msg request = Msg.builder().role(MsgRole.USER).textContent(instruction).build();
    input.add(request);
  }

  private static void addRequestedFiles(List<Msg> input, List<DeliveryRequirement> requirements) {
    List<String> requestedFiles =
        requirements.stream()
            .filter(OutputRequirement.class::isInstance)
            .map(OutputRequirement.class::cast)
            .filter(DeliveryRequirement::required)
            .map(output -> output.expectedPath() == null ? output.label() : output.expectedPath())
            .toList();
    if (!requestedFiles.isEmpty()) {
      Msg requestedOutputs =
          Msg.builder()
              .role(MsgRole.USER)
              .textContent(PromptContextData.render(AgentPrompt.REQUESTED_OUTPUTS, requestedFiles))
              .build();
      input.add(requestedOutputs);
    }
  }
}
