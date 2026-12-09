package com.donts.backend.agent.infrastructure.engine;

import com.donts.backend.agent.application.conversation.MaterialCitationCanonicalizer;
import com.donts.backend.agent.application.conversation.dto.DocumentDraftRequest;
import com.donts.backend.agent.application.conversation.dto.VisibleWorkRef;
import com.donts.backend.agent.application.execution.dto.ExecutionItem;
import com.donts.backend.agent.application.execution.dto.ExecutionItemKind;
import com.donts.backend.agent.application.execution.dto.ExecutionItemPage;
import com.donts.backend.agent.application.execution.dto.ExecutionItemStatus;
import com.donts.backend.agent.application.execution.port.ExecutionHistoryStore;
import com.donts.backend.agent.application.material.dto.MaterialView;
import com.donts.backend.agent.application.material.port.TaskMaterialStore;
import com.donts.backend.agent.application.skill.dto.FrozenSkill;
import com.donts.backend.agent.application.task.dto.CapabilitySnapshot;
import com.donts.backend.agent.application.task.dto.RunInput;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.domain.task.model.CaptureRef;
import com.donts.backend.agent.domain.task.model.ConversationExchange;
import com.donts.backend.agent.domain.task.model.DeliveryRequirement;
import com.donts.backend.agent.domain.task.model.DocumentRef;
import com.donts.backend.agent.domain.task.model.MaterialRef;
import com.donts.backend.agent.domain.task.model.OutputRef;
import com.donts.backend.agent.domain.task.model.OutputRequirement;
import com.donts.backend.agent.domain.task.model.TaskRef;
import com.donts.backend.agent.domain.task.model.WorkRef;
import com.donts.backend.agent.infrastructure.engine.checkpoint.FencedAgentStateStore;
import com.donts.backend.agent.infrastructure.engine.context.OutputInputMessages;
import com.donts.backend.agent.infrastructure.engine.prompt.AgentPrompt;
import com.donts.backend.agent.infrastructure.engine.prompt.PromptContextData;
import com.donts.backend.agent.infrastructure.engine.trace.ExecutionMessages;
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
import org.apache.commons.lang3.StringUtils;

/** 装配单次运行发给模型的初始消息上下文（历史回放、材料、技能、交付诉求与本轮目标）。 */
@RequiredArgsConstructor
class AgentInitialInputAssembler {
  /** 框架检查点状态持久化存储。 */
  private final AgentStateStore agentStateStore;

  /** 首轮由用户明确选定的产物资料。 */
  private final OutputInputMessages outputInputs;

  /** 任务冻结材料清单读取端口。 */
  private final TaskMaterialStore materialStore;

  /** 任务执行轨迹读取端口（用于断点续跑时感知上次输出截断状态），可为空。 */
  private final ExecutionHistoryStore history;

  AgentInitialInputAssembler(
      AgentStateStore agentStateStore,
      OutputInputMessages outputInputs,
      TaskMaterialStore materialStore) {
    this(agentStateStore, outputInputs, materialStore, null);
  }

  ArrayList<Msg> assemble(RunInput runInput, DemandSandbox session) {
    RunLease lease = runInput.lease();
    CapabilitySnapshot snapshot = runInput.capabilities();
    ArrayList<Msg> input = new ArrayList<>();
    if (!agentStateStore.exists(lease.ownerId(), FencedAgentStateStore.checkpointId(lease))) {
      addInitialContext(input, runInput);
      input.addAll(outputInputs.load(lease, snapshot.inputOutputs()));
    }
    if (StringUtils.isNotBlank(runInput.previousOutput())) {
      Msg previousOutput =
          Msg.builder()
              .role(MsgRole.USER)
              .textContent(
                  PromptContextData.render(AgentPrompt.PREVIOUS_OUTPUT, runInput.previousOutput()))
              .build();
      input.add(previousOutput);
    }
    List<MaterialView> materials = materialStore.materialViews(lease);
    if (!materials.isEmpty()) {
      List<Map<String, Object>> projected = projectMaterials(materials, runInput.visibleRefs());
      Msg context =
          Msg.builder()
              .role(MsgRole.USER)
              .textContent(PromptContextData.render(AgentPrompt.MATERIAL_CONTEXT, projected))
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
    addRequestedDraft(input, snapshot.documentDraft());
    addTruncationContext(input, lease);
    Msg goal = Msg.builder().role(MsgRole.USER).textContent(runInput.goal()).build();
    input.add(goal);
    return input;
  }

  private void addTruncationContext(List<Msg> input, RunLease lease) {
    if (history == null || lease == null) {
      return;
    }
    ExecutionItemPage page = history.executionItems(lease.ownerId(), lease.taskId(), null);
    if (page == null || page.items() == null || page.items().isEmpty()) {
      return;
    }
    String prefix = ExecutionMessages.maxTokensCallPrefix(lease.goalRevision());
    for (ExecutionItem item : page.items()) {
      if (item == null) {
        continue;
      }
      if (ExecutionItemKind.MESSAGE.getCode().equals(item.kind())
          && ExecutionItemStatus.FINAL_CANDIDATE.getCode().equals(item.status())) {
        return;
      }
      if (ExecutionItemKind.MESSAGE.getCode().equals(item.kind())
          && ExecutionItemStatus.INTERRUPTED.getCode().equals(item.status())
          && item.callId() != null
          && item.callId().startsWith(prefix)
          && StringUtils.isNotBlank(item.preview())) {
        Msg note = Msg.builder().role(MsgRole.USER).textContent(item.preview()).build();
        input.add(note);
        return;
      }
    }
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
      if (StringUtils.isNotBlank(exchange.answer())) {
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
    List<Map<String, Object>> workingSet =
        projectWorkingSet(runInput.visibleRefs(), runInput.lease());
    if (!workingSet.isEmpty()) {
      Msg facts =
          Msg.builder()
              .role(MsgRole.USER)
              .textContent(PromptContextData.render(AgentPrompt.WORKING_SET, workingSet))
              .build();
      input.add(facts);
    }
  }

  /**
   * 将冻结工作集裁剪为模型实际使用的紧凑投影：省略当前任务自身条目（保持首轮到次轮前缀一致），
   * 去除 sha256 / touchedAt / 重复 sourceTaskId / 36 位材料 UUID，统一使用会话稳定短句柄。
   */
  private static List<Map<String, Object>> projectWorkingSet(
      List<VisibleWorkRef> refs, RunLease lease) {
    if (refs == null || refs.isEmpty()) {
      return List.of();
    }
    String currentTaskId = lease == null ? null : lease.taskId();
    List<Map<String, Object>> projected = new ArrayList<>(refs.size());
    for (VisibleWorkRef visible : refs) {
      WorkRef ref = visible.ref();
      if (currentTaskId != null
          && ref instanceof TaskRef taskRef
          && currentTaskId.equals(taskRef.taskId())) {
        continue;
      }
      Map<String, Object> item = new LinkedHashMap<>();
      item.put("handle", visible.handle());
      item.put("type", ref.refType());
      item.put("title", visible.title());
      if (StringUtils.isNotBlank(visible.versionLabel())) {
        item.put("version", visible.versionLabel());
      }
      if (StringUtils.isNotBlank(visible.status())) {
        item.put("status", visible.status());
      }
      if (StringUtils.isNotBlank(visible.sourceUrl())) {
        item.put("url", visible.sourceUrl());
      }
      if (ref instanceof MaterialRef) {
        item.put("citation", MaterialCitationCanonicalizer.MATERIAL_SCHEME + visible.handle());
      } else if (ref instanceof DocumentRef doc) {
        item.put("documentId", doc.documentId());
        if (doc.revision() > 0 && StringUtils.isBlank(visible.versionLabel())) {
          item.put("version", "r" + doc.revision());
        }
      } else if (ref instanceof CaptureRef cap) {
        item.put("captureId", cap.captureId());
      } else if (ref instanceof OutputRef out && StringUtils.isNotBlank(out.relativePath())) {
        item.put("path", out.relativePath());
      }
      projected.add(item);
    }
    return projected;
  }

  private static List<Map<String, Object>> projectMaterials(
      List<MaterialView> materials, List<VisibleWorkRef> visibleRefs) {
    Map<String, String> handleByMaterialId = new LinkedHashMap<>();
    if (visibleRefs != null) {
      for (VisibleWorkRef visible : visibleRefs) {
        if (visible.ref() instanceof MaterialRef mat && StringUtils.isNotBlank(visible.handle())) {
          handleByMaterialId.put(mat.materialId(), visible.handle());
        }
      }
    }
    List<Map<String, Object>> projected = new ArrayList<>(materials.size());
    for (MaterialView material : materials) {
      Map<String, Object> item = new LinkedHashMap<>();
      String handle = handleByMaterialId.getOrDefault(material.id(), material.id());
      item.put("handle", handle);
      item.put("citation", MaterialCitationCanonicalizer.MATERIAL_SCHEME + handle);
      item.put("title", material.title());
      if (material.revision() > 0) {
        item.put("revision", material.revision());
      }
      item.put("characters", material.characters());
      item.put("readCharacters", material.readCharacters());
      if (StringUtils.isNotBlank(material.documentId())) {
        item.put("documentId", material.documentId());
      }
      if (StringUtils.isNotBlank(material.captureId())) {
        item.put("captureId", material.captureId());
      }
      if (StringUtils.isNotBlank(material.sourceUrl())) {
        item.put("sourceUrl", material.sourceUrl());
      }
      if (material.card() != null && StringUtils.isNotBlank(material.card().summary())) {
        item.put("summary", material.card().summary());
      }
      projected.add(item);
    }
    return projected;
  }

  private static void addRequestedDraft(List<Msg> input, DocumentDraftRequest draft) {
    if (draft == null) {
      return;
    }
    String instruction =
        DocumentDraftRequest.CREATE.equals(draft.kind())
            ? "本轮需要新建知识文章。直接调用 write_doc 创建文档。"
            : "本轮需要增补已选文章 "
                + draft.documentId()
                + "（基准修订 r"
                + draft.baseRevision()
                + "）。保留原正文，直接调用 edit_doc 的 insert_after / insert_before 插入内容。";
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
