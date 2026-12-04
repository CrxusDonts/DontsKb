package com.donts.backend.agent.infrastructure.engine.approval;

import com.donts.backend.agent.application.approval.ApprovalService;
import com.donts.backend.agent.application.approval.dto.ProposalStatus;
import com.donts.backend.agent.application.approval.dto.ProposalSummary;
import com.donts.backend.agent.application.approval.dto.UserInputContent;
import com.donts.backend.agent.application.approval.dto.UserInputDetail;
import com.donts.backend.agent.application.approval.dto.UserInputOption;
import com.donts.backend.agent.application.approval.dto.UserInputProtocol;
import com.donts.backend.agent.application.approval.dto.UserInputQuestion;
import com.donts.backend.agent.application.approval.port.ApprovalStore;
import com.donts.backend.agent.application.execution.tool.ToolSchemas;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import io.agentscope.core.message.ToolResultBlock;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.tool.ToolBase;
import io.agentscope.core.tool.ToolCallParam;
import io.agentscope.core.tool.ToolSuspendException;
import io.agentscope.core.tool.Toolkit;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;
import reactor.core.publisher.Mono;
import reactor.core.scheduler.Scheduler;

/**
 * 基于 AgentScope 原生外部执行挂起机制（ToolBase + ToolSuspendException）实现的向用户确认工具。
 */
@Component
@RequiredArgsConstructor
public class UserInputTools {
  /** 向用户确认的稳定协议工具名。 */
  public static final String ASK_USER = AgentToolNames.ASK_USER;

  /** 挂起原因编码。 */
  public static final String SUSPEND_REASON = "waiting_user_input";

  /** 标题字段名。 */
  private static final String FIELD_TITLE = "title";

  /** 背景说明字段名。 */
  private static final String FIELD_CONTEXT = "context";

  /** 问题列表字段名。 */
  private static final String FIELD_QUESTIONS = "questions";

  /** 标识字段名。 */
  private static final String FIELD_ID = "id";

  /** 题干字段名。 */
  private static final String FIELD_PROMPT = "prompt";

  /** 选择模式字段名。 */
  private static final String FIELD_SELECTION_MODE = "selectionMode";

  /** 是否必答字段名。 */
  private static final String FIELD_REQUIRED = "required";

  /** 是否允许自定义补充字段名。 */
  private static final String FIELD_ALLOW_CUSTOM_INPUT = "allowCustomInput";

  /** 自定义输入占位提示字段名。 */
  private static final String FIELD_PLACEHOLDER = "customInputPlaceholder";

  /** 选项列表字段名。 */
  private static final String FIELD_OPTIONS = "options";

  /** 选项标题字段名。 */
  private static final String FIELD_LABEL = "label";

  /** 选项说明字段名。 */
  private static final String FIELD_DESCRIPTION = "description";

  /** 是否推荐字段名。 */
  private static final String FIELD_RECOMMENDED = "recommended";

  /** 问题路径诊断前缀。 */
  private static final String PREFIX_QUESTION = "questions[";

  /** 选项路径诊断中缀。 */
  private static final String INFIX_OPTIONS = "].options[";

  /** 不可变提案创建与读取服务。 */
  private final ApprovalService approvals;

  /** 提案存储端口（用于读取既有绑定结果）。 */
  private final ApprovalStore approvalStore;

  /** 有界阻塞调度器。 */
  private final Scheduler agentBlockingScheduler;

  /**
   * 为指定执行租约构建包含 ask_user 的工具包。
   *
   * @param lease 当前任务执行租约
   * @return 注册好外部确认工具的 Toolkit
   */
  public Toolkit toolkit(RunLease lease) {
    Toolkit kit = new Toolkit();
    Map<String, Object> optionSchema =
        ToolSchemas.object(
            Map.of(
                FIELD_ID,
                ToolSchemas.stringRange(1, 64),
                FIELD_LABEL,
                ToolSchemas.stringRange(1, 100),
                FIELD_DESCRIPTION,
                ToolSchemas.stringMax(240),
                FIELD_RECOMMENDED,
                ToolSchemas.bool()),
            List.of(FIELD_ID, FIELD_LABEL));
    Map<String, Object> questionSchema =
        ToolSchemas.object(
            Map.of(
                FIELD_ID,
                ToolSchemas.stringRange(1, 64),
                FIELD_PROMPT,
                ToolSchemas.stringRange(1, 300),
                FIELD_SELECTION_MODE,
                ToolSchemas.stringEnum(
                    List.of(UserInputProtocol.MODE_SINGLE, UserInputProtocol.MODE_MULTIPLE)),
                FIELD_REQUIRED,
                ToolSchemas.bool(),
                FIELD_ALLOW_CUSTOM_INPUT,
                ToolSchemas.bool(),
                FIELD_PLACEHOLDER,
                ToolSchemas.stringMax(120),
                FIELD_OPTIONS,
                ToolSchemas.array(optionSchema, UserInputProtocol.MAX_OPTIONS)),
            List.of(FIELD_ID, FIELD_PROMPT));
    Map<String, Object> inputSchema =
        ToolSchemas.object(
            Map.of(
                FIELD_TITLE,
                ToolSchemas.stringRange(1, 120),
                FIELD_CONTEXT,
                ToolSchemas.stringMax(600),
                FIELD_QUESTIONS,
                ToolSchemas.arrayRange(questionSchema, 1, UserInputProtocol.MAX_QUESTIONS)),
            List.of(FIELD_TITLE, FIELD_QUESTIONS));
    ToolBase.Builder definition =
        ToolBase.builder()
            .name(ASK_USER)
            .description("仅在缺少关键信息或目标有歧义时，用 1 到 4 个结构化问题暂停并等待答复，优先给推荐选项。写入审批另走对应工具。")
            .externalTool(false)
            .readOnly(false)
            .concurrencySafe(true)
            .inputSchema(inputSchema);
    ToolBase tool =
        new ToolBase(definition) {
          @Override
          public Mono<ToolResultBlock> callAsync(ToolCallParam param) {
            return invoke(lease, param.getToolUseBlock());
          }
        };
    kit.registerTool(tool);
    return kit;
  }

  /** 按调用标识查找本目标修订下已准备的用户澄清提案摘要。 */
  public Optional<ProposalSummary> findProposal(RunLease lease, String callId) {
    return approvalStore.byCall(lease.ownerId(), lease.taskId(), lease.goalRevision(), callId);
  }

  /**
   * 校验当前挂起的 ask_user 调用是否仍需等待用户回复。
   *
   * @param lease 当前执行租约
   * @param call  挂起的工具调用
   * @return 若仍处于未解决状态返回 true
   */
  public boolean needsUserResponse(RunLease lease, ToolUseBlock call) {
    ProposalSummary summary =
        approvalStore
            .byCall(lease.ownerId(), lease.taskId(), lease.goalRevision(), call.getId())
            .orElseThrow(() -> new IllegalStateException("Missing prepared user_input proposal"));
    return ProposalStatus.findByCode(summary.status())
        .map(ProposalStatus::isUnresolved)
        .orElse(false);
  }

  private Mono<ToolResultBlock> invoke(RunLease lease, ToolUseBlock call) {
    UserInputContent normalized;
    try {
      normalized = parseAndNormalize(call.getInput());
    } catch (IllegalArgumentException e) {
      return Mono.just(
          ToolResultBlock.error("ask_user 参数无效：" + e.getMessage())
              .withIdAndName(call.getId(), ASK_USER));
    }
    return Mono.fromCallable(
            () -> {
              ProposalSummary summary;
              try {
                summary = approvals.prepareUserInput(lease, call.getId(), normalized);
              } catch (BusinessException e) {
                if (e.getCode() == ErrorCode.PAYLOAD_TOO_LARGE) {
                  return ToolResultBlock.error("本任务确认次数已达上限，请结合现有上下文自主决定并继续完成任务。")
                      .withIdAndName(call.getId(), ASK_USER);
                }
                throw e;
              }
              if (ProposalStatus.APPLIED.getCode().equals(summary.status())) {
                UserInputDetail detail = approvalStore.userInput(lease.ownerId(), summary.id());
                if (detail.response() != null) {
                  String result = UserInputProtocol.formatToolResult(normalized, detail.response());
                  return ToolResultBlock.text(result).withIdAndName(call.getId(), ASK_USER);
                }
              }
              throw new ToolSuspendException(SUSPEND_REASON);
            })
        .subscribeOn(agentBlockingScheduler);
  }

  private static UserInputContent parseAndNormalize(Map<String, Object> input) {
    if (input == null) {
      throw new IllegalArgumentException("input must be an object");
    }
    String title = optionalString(input.get(FIELD_TITLE), FIELD_TITLE);
    String context = optionalString(input.get(FIELD_CONTEXT), FIELD_CONTEXT);
    Object rawQuestionsObj = input.get(FIELD_QUESTIONS);
    if (!(rawQuestionsObj instanceof List<?> rawList)) {
      throw new IllegalArgumentException("questions must be an array");
    }
    List<UserInputQuestion> questions = new ArrayList<>(rawList.size());
    for (int i = 0; i < rawList.size(); i++) {
      questions.add(parseQuestion(rawList.get(i), i));
    }
    return UserInputProtocol.normalizeContent(new UserInputContent(title, context, questions));
  }

  private static String questionPath(int index, String suffix) {
    return PREFIX_QUESTION + index + "]" + suffix;
  }

  private static String optionPath(int qIndex, int optIndex, String suffix) {
    return PREFIX_QUESTION + qIndex + INFIX_OPTIONS + optIndex + "]" + suffix;
  }

  private static UserInputQuestion parseQuestion(Object rawObj, int index) {
    if (!(rawObj instanceof Map<?, ?> map)) {
      throw new IllegalArgumentException(questionPath(index, "") + " must be an object");
    }
    String id = optionalString(map.get(FIELD_ID), questionPath(index, ".id"));
    String prompt = optionalString(map.get(FIELD_PROMPT), questionPath(index, ".prompt"));
    String mode =
        optionalString(map.get(FIELD_SELECTION_MODE), questionPath(index, ".selectionMode"));
    boolean required =
        optionalBoolean(map.get(FIELD_REQUIRED), true, questionPath(index, ".required"));
    boolean allowCustom =
        optionalBoolean(
            map.get(FIELD_ALLOW_CUSTOM_INPUT), true, questionPath(index, ".allowCustomInput"));
    String placeholder =
        optionalString(map.get(FIELD_PLACEHOLDER), questionPath(index, ".customInputPlaceholder"));
    List<UserInputOption> options = parseOptions(map.get(FIELD_OPTIONS), index);
    return UserInputQuestion.builder()
        .id(id)
        .prompt(prompt)
        .selectionMode(mode)
        .required(required)
        .allowCustomInput(allowCustom)
        .customInputPlaceholder(placeholder)
        .options(options)
        .build();
  }

  private static List<UserInputOption> parseOptions(Object rawOptionsObj, int qIndex) {
    if (rawOptionsObj == null) {
      return List.of();
    }
    if (!(rawOptionsObj instanceof List<?> rawList)) {
      throw new IllegalArgumentException(questionPath(qIndex, ".options must be an array"));
    }
    List<UserInputOption> options = new ArrayList<>(rawList.size());
    for (int i = 0; i < rawList.size(); i++) {
      if (!(rawList.get(i) instanceof Map<?, ?> map)) {
        throw new IllegalArgumentException(optionPath(qIndex, i, "") + " must be an object");
      }
      String id = optionalString(map.get(FIELD_ID), optionPath(qIndex, i, ".id"));
      String label = optionalString(map.get(FIELD_LABEL), optionPath(qIndex, i, ".label"));
      String description =
          optionalString(map.get(FIELD_DESCRIPTION), optionPath(qIndex, i, ".description"));
      boolean recommended =
          optionalBoolean(map.get(FIELD_RECOMMENDED), false, optionPath(qIndex, i, ".recommended"));
      options.add(new UserInputOption(id, label, description, recommended));
    }
    return options;
  }

  private static String optionalString(Object value, String field) {
    if (value == null) {
      return null;
    }
    if (value instanceof String str) {
      return str;
    }
    throw new IllegalArgumentException(field + " must be a string");
  }

  private static boolean optionalBoolean(Object value, boolean defaultValue, String field) {
    if (value == null) {
      return defaultValue;
    }
    if (value instanceof Boolean b) {
      return b;
    }
    throw new IllegalArgumentException(field + " must be a boolean");
  }
}
