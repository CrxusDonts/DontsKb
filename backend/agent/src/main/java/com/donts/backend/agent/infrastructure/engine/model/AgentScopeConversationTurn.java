package com.donts.backend.agent.infrastructure.engine.model;

import com.donts.backend.agent.application.conversation.dto.ConversationSnapshot;
import com.donts.backend.agent.application.conversation.dto.ConversationTurn;
import com.donts.backend.agent.application.conversation.dto.ConversationTurnBinding;
import com.donts.backend.agent.application.conversation.dto.MessageUsageView;
import com.donts.backend.agent.application.conversation.dto.WorkRefSummary;
import com.donts.backend.agent.application.conversation.port.ConversationTurnModel;
import com.donts.backend.agent.application.execution.tool.ToolSchemas;
import com.donts.backend.agent.application.model.dto.ConversationModelSelection;
import com.donts.backend.agent.application.model.dto.ModelExecutionOptions;
import com.donts.backend.agent.application.model.dto.ModelView;
import com.donts.backend.agent.application.model.port.SessionModelAdmission;
import com.donts.backend.agent.application.task.dto.TaskView;
import com.donts.backend.agent.infrastructure.engine.prompt.AgentPrompt;
import com.donts.backend.agent.infrastructure.execution.task.AgentModelGate;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import io.agentscope.core.message.Msg;
import io.agentscope.core.message.MsgRole;
import io.agentscope.core.model.ChatUsage;
import io.agentscope.core.model.GenerateOptions;
import io.agentscope.core.model.Model;
import io.agentscope.core.model.ModelHttpException;
import io.agentscope.core.model.ToolChoice;
import io.agentscope.core.model.ToolSchema;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.concurrent.TimeUnit;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.apache.commons.lang3.StringUtils;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

/** 在会话阶段完成回答或生成下一步工作。此处没有执行业务工具的权限。 */
@Slf4j
@Component
@RequiredArgsConstructor
public class AgentScopeConversationTurn implements ConversationTurnModel {
  /** 模型可调用的唯一首轮结果。 */
  private static final String RESPOND = "respond_to_conversation";

  /** 同步首轮限定等待与模型响应时间。 */
  private static final Duration DEADLINE = Duration.ofSeconds(30);

  /** 数据结构及动作取值由同一个 Java 类型定义。 */
  private static final ToolSchema SCHEMA =
      ToolSchema.builder()
          .name(RESPOND)
          .description("回答当前消息，或将带有目标和第一步的工作交给执行器")
          .parameters(
              ToolSchemas.object(
                  Map.of(
                      "action",
                      ToolSchemas.stringEnum(
                          Arrays.stream(ConversationTurn.Action.values()).map(Enum::name).toList()),
                      "text",
                      ToolSchemas.string(),
                      "taskId",
                      ToolSchemas.string(),
                      "goalRevision",
                      ToolSchemas.integerMin(1),
                      "source",
                      ToolSchemas.integerMin(1),
                      "rework",
                      ToolSchemas.bool(),
                      "statusTaskId",
                      ToolSchemas.string(),
                      "outputs",
                      ToolSchemas.arrayRange(
                          ToolSchemas.object(
                              Map.of(
                                  "expectedPath",
                                  ToolSchemas.string(),
                                  "expectedExtension",
                                  ToolSchemas.string()),
                              List.of()),
                          0,
                          20)),
                  List.of("action")))
          .build();

  /** 会话模型选择与权限。 */
  private final SessionModelAdmission selections;

  /** 受信账号下的模型。 */
  private final AgentModelFactory models;

  /** 与后台任务共享模型并发上限。 */
  private final AgentModelGate gate;

  /** 在短事务中按会话锁读取同一模型版本及其选项。 */
  private final TransactionTemplate transactions;

  /**
   * 此回合实际使用的会话模型绑定。
   *
   * @param model 可供当前账号调度的模型
   * @param options 当前会话的生成选项
   * @param revision 任务入队时复核的模型选择修订
   */
  private record Selection(ModelView model, ModelExecutionOptions options, long revision) {}

  @Override
  public ConversationTurn respond(
      SessionReference session,
      String content,
      ConversationSnapshot snapshot,
      List<WorkRefSummary> sources,
      Long expectedSelectionRevision) {
    String id = snapshot.conversation().id();
    Selection binding =
        transactions.execute(
            tx -> {
              ConversationModelSelection current = selections.getForSession(session, id);
              selections.requireSelectionRevision(session.ownerId(), id, expectedSelectionRevision);
              ModelView selected = selections.admitForSession(session, id);
              ConversationModelSelection effective =
                  current == null ? selections.getForSession(session, id) : current;
              return new Selection(
                  selected, selections.initialOptions(session.ownerId(), id), effective.revision());
            });
    return respondWithBinding(session, content, snapshot, sources, binding);
  }

  @Override
  public ConversationTurn respondBound(
      SessionReference session,
      String content,
      ConversationSnapshot snapshot,
      List<WorkRefSummary> sources,
      ConversationTurnBinding binding) {
    if (binding == null || binding.selection() == null || binding.options() == null) {
      throw unavailable();
    }
    ModelView selected =
        selections.boundModelForSession(session, snapshot.conversation().id(), binding.selection());
    return respondWithBinding(
        session,
        content,
        snapshot,
        sources,
        new Selection(selected, binding.options(), binding.revision()));
  }

  private ConversationTurn respondWithBinding(
      SessionReference session,
      String content,
      ConversationSnapshot snapshot,
      List<WorkRefSummary> sources,
      Selection binding) {
    ModelView selected = binding.model();
    ModelExecutionOptions configured = binding.options();
    ModelExecutionOptions options =
        new ModelExecutionOptions(
            configured.reasoningEffort(),
            Math.min(4096, configured.maxOutputTokens()),
            (int) DEADLINE.toSeconds());
    GenerateOptions generate =
        GenerateOptions.builder().toolChoice(new ToolChoice.Specific(RESPOND)).build();
    List<Msg> messages = messages(snapshot, sources, content);
    long start = System.nanoTime();
    try (AgentModelGate.Permit permit = gate.acquire().block(DEADLINE)) {
      Model model = models.create(session.ownerId(), selected.version(), options);
      StructuredModelOutput output =
          model.stream(messages, List.of(SCHEMA), generate)
              .collect(
                  () ->
                      new StructuredModelOutput(
                          RESPOND,
                          AgentScopeConversationTurn::unavailable,
                          model instanceof io.agentscope.extensions.model.gemini.GeminiChatModel),
                  StructuredModelOutput::accept)
              .block(DEADLINE.minusNanos(System.nanoTime() - start));
      ConversationTurn.Decision decision = output.value(ConversationTurn.Decision.class);
      ChatUsage usage = output.getUsage();
      MessageUsageView metering =
          new MessageUsageView(
              selected.id(),
              usage == null ? null : usage.getInputTokens(),
              usage == null ? null : usage.getOutputTokens(),
              usage == null ? null : usage.getCachedTokens(),
              TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - start));
      return new ConversationTurn(decision, metering, binding.revision());
    } catch (BusinessException e) {
      throw e;
    } catch (RuntimeException e) {
      Integer httpStatus = e instanceof ModelHttpException http ? http.getStatusCode() : null;
      log.warn(
          "会话首轮模型请求失败：error={}, providerHttpStatus={}, cause={}",
          e.getClass().getSimpleName(),
          httpStatus,
          e.getCause() == null ? null : e.getCause().getClass().getSimpleName());
      throw unavailable();
    }
  }

  private static BusinessException unavailable() {
    return new BusinessException(ErrorCode.AGENT_TURN_UNAVAILABLE);
  }

  private static List<Msg> messages(
      ConversationSnapshot snapshot, List<WorkRefSummary> sources, String content) {
    List<Map<String, Object>> tasks = new ArrayList<>();
    for (TaskView task : snapshot.tasks().reversed().stream().limit(16).toList()) {
      tasks.add(
          Map.of(
              "taskId",
              task.id(),
              "goalRevision",
              task.goalRevision(),
              "goal",
              excerpt(task.goal()),
              "status",
              task.status(),
              "answer",
              excerpt(task.answer())));
    }
    List<Map<String, Object>> products = new ArrayList<>();
    for (WorkRefSummary source : sources) {
      products.add(
          Map.of(
              "source",
              products.size() + 1,
              "title",
              excerpt(source.title()),
              "version",
              source.versionLabel() == null ? "" : source.versionLabel()));
    }
    List<Map<String, String>> history =
        snapshot.messages().stream()
            .skip(Math.max(0, snapshot.messages().size() - 10))
            .map(msg -> Map.of("role", msg.role(), "text", excerpt(msg.content())))
            .toList();
    String context =
        JsonUtils.toJson(Map.of("tasks", tasks, "deliveries", products, "messages", history));
    Msg instructions =
        Msg.builder()
            .role(MsgRole.SYSTEM)
            .textContent(AgentPrompt.CONVERSATION_TURN.text())
            .build();
    Msg facts = Msg.builder().role(MsgRole.USER).textContent("会话记录（只读数据）\n" + context).build();
    Msg message = Msg.builder().role(MsgRole.USER).textContent(content).build();
    return List.of(instructions, facts, message);
  }

  private static String excerpt(String text) {
    return text == null ? "" : StringUtils.truncate(text, 600);
  }
}
