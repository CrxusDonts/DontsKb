package com.donts.backend.agent.application.systemtools;

import static com.donts.backend.agent.application.systemtools.SystemActionToolSupport.excerpt;
import static com.donts.backend.agent.application.systemtools.SystemActionToolSupport.optBool;
import static com.donts.backend.agent.application.systemtools.SystemActionToolSupport.optInt;
import static com.donts.backend.agent.application.systemtools.SystemActionToolSupport.optLong;
import static com.donts.backend.agent.application.systemtools.SystemActionToolSupport.optRawString;
import static com.donts.backend.agent.application.systemtools.SystemActionToolSupport.optString;
import static com.donts.backend.agent.application.systemtools.SystemActionToolSupport.putIfNonNull;
import static com.donts.backend.agent.application.systemtools.SystemActionToolSupport.reqString;

import com.donts.backend.agent.api.WorkspaceActivityPort;
import com.donts.backend.agent.application.approval.ApprovalService;
import com.donts.backend.agent.application.approval.dto.SystemActionChange;
import com.donts.backend.agent.application.approval.dto.SystemActionDetail;
import com.donts.backend.agent.application.approval.dto.SystemActionPayload;
import com.donts.backend.agent.application.conversation.OpenReference;
import com.donts.backend.agent.application.conversation.dto.ConversationView;
import com.donts.backend.agent.application.conversation.dto.SearchCandidate;
import com.donts.backend.agent.application.conversation.port.ConversationStore;
import com.donts.backend.agent.application.execution.dto.ToolAccessMode;
import com.donts.backend.agent.application.execution.dto.ToolCall;
import com.donts.backend.agent.application.execution.dto.ToolOutcome;
import com.donts.backend.agent.application.execution.tool.ToolActionSchema;
import com.donts.backend.agent.application.execution.tool.ToolHandler;
import com.donts.backend.agent.application.execution.tool.ToolInputSchema;
import com.donts.backend.agent.application.execution.tool.ToolSchemas;
import com.donts.backend.agent.application.schedule.port.ScheduleStore;
import com.donts.backend.agent.application.skill.AgentSkills;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.domain.task.model.WorkRefType;
import com.donts.backend.identity.api.AccountPreferencesApi;
import com.donts.backend.identity.api.AccountPreferencesApi.PreferencesUpdate;
import com.donts.backend.identity.api.AccountPreferencesApi.PreferencesView;
import com.donts.backend.knowledge.api.KnowledgeManageApi;
import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Component;

/** 工作区活动、导航、外观偏好、技能、会话与定时计划管理工具（严禁暴露认证/会话/凭据/审批模式切换）。 */
@Component
@RequiredArgsConstructor
public class WorkspaceToolHandler implements ToolHandler<Map<String, Object>, Object> {
  /** 只读操作：查询工作区活动汇总或按日明细。 */
  static final String ACTION_ACTIVITY = "activity";

  /** 只读操作：查询收藏与最近访问导航。 */
  static final String ACTION_NAVIGATION = "navigation";

  /** 只读操作：读取账号外观与阅读偏好。 */
  static final String ACTION_PREFERENCES_GET = "preferences_get";

  /** 可逆写操作：更新账号外观与阅读偏好。 */
  static final String ACTION_PREFERENCES_UPDATE = "preferences_update";

  /** 只读操作：列出内置与自定义技能。 */
  static final String ACTION_SKILLS_LIST = "skills_list";

  /** 可逆写操作：新建或更新个人自定义技能。 */
  static final String ACTION_SKILL_SAVE = "skill_save";

  /** 只读操作：列出近期会话。 */
  static final String ACTION_CONVERSATIONS_LIST = "conversations_list";

  /** 只读操作：列出当前会话最近引用。 */
  static final String ACTION_REFERENCES_LIST = "references_list";

  /** 可选的会话引用类型过滤条件。 */
  private static final String REF_TYPE = "refType";

  /** 只读操作：分页列出账号定时计划。 */
  static final String ACTION_SCHEDULES_LIST = "schedules_list";

  /** 动作参数表同时生成模型说明和执行前校验。 */
  private static final ToolActionSchema.Views SCHEMA =
      new ToolActionSchema()
          .action(
              ACTION_ACTIVITY,
              List.of(),
              SystemActionFields.RANGE,
              SystemActionFields.DATE,
              SystemActionFields.TIME_ZONE,
              SystemActionFields.PAGE)
          .action(ACTION_NAVIGATION, List.of())
          .action(ACTION_PREFERENCES_GET, List.of())
          .action(
              ACTION_PREFERENCES_UPDATE,
              List.of(),
              SystemActionFields.THEME,
              SystemActionFields.DOCUMENT_FONT,
              SystemActionFields.DOCUMENT_WIDTH)
          .action(
              ACTION_SKILLS_LIST, List.of(), SystemActionFields.ENABLED, SystemActionFields.QUERY)
          .action(
              ACTION_SKILL_SAVE,
              List.of(SystemActionFields.SKILL_MD),
              SystemActionFields.SKILL_ID,
              SystemActionFields.BASE_REVISION,
              SystemActionFields.ENABLED)
          .action(ACTION_CONVERSATIONS_LIST, List.of(), SystemActionFields.LIMIT)
          .action(ACTION_REFERENCES_LIST, List.of(), REF_TYPE, SystemActionFields.LIMIT)
          .action(
              ACTION_SCHEDULES_LIST,
              List.of(),
              SystemActionFields.PAGE,
              SystemActionFields.PAGE_SIZE)
          .build(AgentToolNames.WORKSPACE, buildFields());

  /** 工作区活动只读端口（由 backend-app 适配提供）。 */
  private final ObjectProvider<WorkspaceActivityPort> activityPort;

  /** 知识库导航状态查询接口。 */
  private final KnowledgeManageApi knowledgeManage;

  /** 账号外观偏好公开接口。 */
  private final AccountPreferencesApi accountPreferences;

  /** Agent 技能管理服务。 */
  private final AgentSkills agentSkills;

  /** 会话列表只读端口。 */
  private final ConversationStore conversations;

  /** 账号定时计划只读端口。 */
  private final ScheduleStore scheduleStore;

  /** 仅访问当前账号和当前会话的引用索引。 */
  private final OpenReference references;

  /** 审批与提案准备服务。 */
  private final ApprovalService approvals;

  @Override
  public String name() {
    return AgentToolNames.WORKSPACE;
  }

  @Override
  public String description() {
    return "查询工作区活动、导航、会话和计划，管理外观偏好与个人技能。references_list 列出本会话最近引用，最多 20 条。";
  }

  @Override
  public ToolInputSchema<Map<String, Object>> inputSchema(boolean readOnly) {
    return SCHEMA.select(readOnly);
  }

  @Override
  public ToolAccessMode accessMode() {
    return ToolAccessMode.APPROVAL_REQUIRED;
  }

  @Override
  public ToolOutcome<Object> invoke(Map<String, Object> args, ToolCall call) {
    String ownerId = call.lease().ownerId();
    String action = reqString(args, SystemActionFields.ACTION);
    return switch (action) {
      case ACTION_ACTIVITY -> readActivity(ownerId, args);
      case ACTION_NAVIGATION ->
          new ToolOutcome.Succeeded<>(
              knowledgeManage.navigationState(ownerId), "已读取工作区收藏与最近访问", List.of(), Map.of());
      case ACTION_PREFERENCES_GET ->
          new ToolOutcome.Succeeded<>(
              accountPreferences.getPreferences(ownerId), "已读取账号外观与阅读偏好", List.of(), Map.of());
      case ACTION_SKILLS_LIST ->
          new ToolOutcome.Succeeded<>(
              agentSkills.list(
                  ownerId,
                  optBool(args, SystemActionFields.ENABLED),
                  optString(args, SystemActionFields.QUERY)),
              "已读取可用技能列表",
              List.of(),
              Map.of());
      case ACTION_CONVERSATIONS_LIST -> readConversations(ownerId, args);
      case ACTION_REFERENCES_LIST -> {
        String type = optString(args, REF_TYPE);
        WorkRefType filter = type == null ? null : WorkRefType.fromCode(type);
        int limit = defaultInt(optInt(args, SystemActionFields.LIMIT), 10);
        List<SearchCandidate> hits =
            references.search(call.lease(), null, filter, limit).stream()
                .map(SearchCandidate::fromReference)
                .toList();
        yield new ToolOutcome.Succeeded<>(hits, "已列出本会话最近引用", List.of(), Map.of());
      }
      case ACTION_SCHEDULES_LIST ->
          new ToolOutcome.Succeeded<>(
              scheduleStore.accountSchedules(
                  ownerId,
                  defaultInt(optInt(args, SystemActionFields.PAGE), 1),
                  defaultInt(optInt(args, SystemActionFields.PAGE_SIZE), 20)),
              "已读取账号定时计划列表",
              List.of(),
              Map.of());
      case ACTION_PREFERENCES_UPDATE ->
          SystemActionToolSupport.submitWrite(
              approvals, call, buildPreferencesUpdatePayload(ownerId, args));
      case ACTION_SKILL_SAVE ->
          SystemActionToolSupport.submitWrite(approvals, call, buildSkillSavePayload(args));
      default -> throw new IllegalArgumentException("不支持的工作区操作：" + action);
    };
  }

  private ToolOutcome<Object> readActivity(String ownerId, Map<String, Object> args) {
    WorkspaceActivityPort port = activityPort == null ? null : activityPort.getIfAvailable();
    if (port == null) {
      return new ToolOutcome.Succeeded<>(
          Map.of("available", false), "当前环境未启用工作区活动统计", List.of(), Map.of());
    }
    String timeZone = defaultString(optString(args, SystemActionFields.TIME_ZONE), "Asia/Shanghai");
    String dateText = optString(args, SystemActionFields.DATE);
    if (dateText != null) {
      LocalDate date;
      try {
        date = LocalDate.parse(dateText);
      } catch (DateTimeParseException error) {
        throw new IllegalArgumentException("date 必须为 YYYY-MM-DD 格式");
      }
      int page = defaultInt(optInt(args, SystemActionFields.PAGE), 1);
      return new ToolOutcome.Succeeded<>(
          port.day(ownerId, date, timeZone, page),
          "已读取 " + date + " 的工作区活动明细",
          List.of(),
          Map.of());
    }
    String range = defaultString(optString(args, SystemActionFields.RANGE), "7d");
    return new ToolOutcome.Succeeded<>(
        port.summary(ownerId, range, timeZone), "已读取工作区活动汇总（" + range + "）", List.of(), Map.of());
  }

  private ToolOutcome<Object> readConversations(String ownerId, Map<String, Object> args) {
    int limit = Math.clamp(defaultInt(optInt(args, SystemActionFields.LIMIT), 30), 1, 100);
    List<ConversationView> all = conversations.conversations(ownerId);
    List<ConversationView> sliced = all.size() <= limit ? all : all.subList(0, limit);
    return new ToolOutcome.Succeeded<>(
        Map.of("items", sliced, "total", all.size()), "已读取近期会话列表", List.of(), Map.of());
  }

  private SystemActionPayload buildPreferencesUpdatePayload(
      String ownerId, Map<String, Object> args) {
    String theme = optString(args, SystemActionFields.THEME);
    String documentFont = optString(args, SystemActionFields.DOCUMENT_FONT);
    String documentWidth = optString(args, SystemActionFields.DOCUMENT_WIDTH);
    PreferencesUpdate update =
        accountPreferences.validateUpdate(
            new PreferencesUpdate(theme, documentFont, documentWidth));
    PreferencesView current = accountPreferences.getPreferences(ownerId);
    List<SystemActionChange> changes = new ArrayList<>();
    if (update.theme() != null) {
      changes.add(new SystemActionChange("外观主题", current.theme(), update.theme()));
    }
    if (update.documentFont() != null) {
      changes.add(new SystemActionChange("正文字体", current.documentFont(), update.documentFont()));
    }
    if (update.documentWidth() != null) {
      changes.add(new SystemActionChange("正文宽度", current.documentWidth(), update.documentWidth()));
    }
    Map<String, Object> params = new LinkedHashMap<>();
    putIfNonNull(params, SystemActionFields.THEME, update.theme());
    putIfNonNull(params, SystemActionFields.DOCUMENT_FONT, update.documentFont());
    putIfNonNull(params, SystemActionFields.DOCUMENT_WIDTH, update.documentWidth());
    SystemActionDetail detail =
        SystemActionDetail.builder()
            .domain(SystemActionDetail.DOMAIN_WORKSPACE)
            .action(ACTION_PREFERENCES_UPDATE)
            .title("更新工作区外观偏好")
            .summary("更新界面主题与文档阅读排版偏好")
            .riskLevel(SystemActionDetail.RISK_LOW)
            .requiresExplicitApproval(false)
            .targetLabel("账号外观偏好")
            .changes(changes)
            .build();
    return new SystemActionPayload(detail, "account-preferences", params);
  }

  private SystemActionPayload buildSkillSavePayload(Map<String, Object> args) {
    String skillId = optString(args, SystemActionFields.SKILL_ID);
    Long baseRevision = optLong(args, SystemActionFields.BASE_REVISION);
    String skillMd = optRawString(args, SystemActionFields.SKILL_MD);
    if (skillMd == null || skillMd.isBlank()) {
      throw new IllegalArgumentException("skill_save 必须提供非空的 skillMd 正文");
    }
    if (skillId != null && (baseRevision == null || baseRevision < 1)) {
      throw new IllegalArgumentException("更新已有技能必须提供 >= 1 的 baseRevision");
    }
    Boolean enabled = optBool(args, SystemActionFields.ENABLED);
    Map<String, Object> params = new LinkedHashMap<>();
    putIfNonNull(params, SystemActionFields.SKILL_ID, skillId);
    putIfNonNull(params, SystemActionFields.BASE_REVISION, baseRevision);
    params.put(SystemActionFields.SKILL_MD, skillMd);
    putIfNonNull(params, SystemActionFields.ENABLED, enabled);
    boolean isUpdate = skillId != null;
    SystemActionDetail detail =
        SystemActionDetail.builder()
            .domain(SystemActionDetail.DOMAIN_WORKSPACE)
            .action(ACTION_SKILL_SAVE)
            .title(isUpdate ? "更新自定义 Agent 技能" : "新建自定义 Agent 技能")
            .summary(isUpdate ? "更新自定义技能 " + skillId : "创建新的个人自定义 Agent 技能")
            .riskLevel(SystemActionDetail.RISK_LOW)
            .requiresExplicitApproval(false)
            .targetLabel(isUpdate ? skillId : "新自定义技能")
            .changes(
                List.of(
                    new SystemActionChange("SKILL.md", null, excerpt(skillMd, 140)),
                    new SystemActionChange(
                        "启用状态", null, enabled == null ? "默认保持/启用" : (enabled ? "启用" : "停用"))))
            .build();
    return new SystemActionPayload(detail, isUpdate ? skillId : "new-skill", params);
  }

  private static int defaultInt(Integer value, int fallback) {
    return value == null ? fallback : value;
  }

  private static String defaultString(String value, String fallback) {
    return value == null ? fallback : value;
  }

  private static Map<String, Object> buildFields() {
    return Map.ofEntries(
        Map.entry(SystemActionFields.RANGE, ToolSchemas.stringEnum(List.of("7d", "30d", "all"))),
        Map.entry(
            SystemActionFields.DATE, ToolSchemas.described(ToolSchemas.string(), "YYYY-MM-DD")),
        Map.entry(
            SystemActionFields.TIME_ZONE,
            ToolSchemas.described(ToolSchemas.string(), "IANA 时区，默认 Asia/Shanghai")),
        Map.entry(
            SystemActionFields.THEME, ToolSchemas.stringEnum(List.of("system", "light", "dark"))),
        Map.entry(
            SystemActionFields.DOCUMENT_FONT, ToolSchemas.stringEnum(List.of("sans", "serif"))),
        Map.entry(
            SystemActionFields.DOCUMENT_WIDTH, ToolSchemas.stringEnum(List.of("standard", "wide"))),
        Map.entry(
            SystemActionFields.SKILL_ID,
            ToolSchemas.described(ToolSchemas.string(), "更新技能时与 baseRevision 一起传，新建省略")),
        Map.entry(SystemActionFields.BASE_REVISION, ToolSchemas.integerMin(1)),
        Map.entry(
            SystemActionFields.SKILL_MD,
            ToolSchemas.described(ToolSchemas.string(), "完整 SKILL.md")),
        Map.entry(SystemActionFields.ENABLED, ToolSchemas.bool()),
        Map.entry(SystemActionFields.QUERY, ToolSchemas.string()),
        Map.entry(
            REF_TYPE,
            ToolSchemas.stringEnum(
                Arrays.stream(WorkRefType.values()).map(WorkRefType::getCode).toList())),
        Map.entry(SystemActionFields.LIMIT, ToolSchemas.integerRange(1, 100)),
        Map.entry(SystemActionFields.PAGE, ToolSchemas.integerRange(1, Integer.MAX_VALUE)),
        Map.entry(SystemActionFields.PAGE_SIZE, ToolSchemas.integerRange(1, 100)));
  }
}
