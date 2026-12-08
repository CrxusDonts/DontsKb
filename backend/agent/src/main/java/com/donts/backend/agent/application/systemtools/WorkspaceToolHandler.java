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
import com.donts.backend.agent.application.conversation.dto.ConversationView;
import com.donts.backend.agent.application.conversation.port.ConversationStore;
import com.donts.backend.agent.application.execution.dto.ToolAccessMode;
import com.donts.backend.agent.application.execution.dto.ToolCall;
import com.donts.backend.agent.application.execution.dto.ToolOutcome;
import com.donts.backend.agent.application.execution.tool.ToolHandler;
import com.donts.backend.agent.application.execution.tool.ToolInputSchema;
import com.donts.backend.agent.application.execution.tool.ToolSchemas;
import com.donts.backend.agent.application.schedule.port.ScheduleStore;
import com.donts.backend.agent.application.skill.AgentSkills;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.identity.api.AccountPreferencesApi;
import com.donts.backend.identity.api.AccountPreferencesApi.PreferencesUpdate;
import com.donts.backend.identity.api.AccountPreferencesApi.PreferencesView;
import com.donts.backend.knowledge.api.KnowledgeManageApi;
import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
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

  /** 只读操作：分页列出账号定时计划。 */
  static final String ACTION_SCHEDULES_LIST = "schedules_list";

  /** 全部合法动作有序清单。 */
  private static final List<String> ALL_ACTIONS =
      List.of(
          ACTION_ACTIVITY,
          ACTION_NAVIGATION,
          ACTION_PREFERENCES_GET,
          ACTION_PREFERENCES_UPDATE,
          ACTION_SKILLS_LIST,
          ACTION_SKILL_SAVE,
          ACTION_CONVERSATIONS_LIST,
          ACTION_SCHEDULES_LIST);

  /** 合法动作白名单集合。 */
  private static final Set<String> VALID_ACTIONS = Set.copyOf(ALL_ACTIONS);

  /** 工具 JSON Schema 属性映射。 */
  private static final Map<String, Object> FIELDS = buildFields();

  /** 参数解码与校验 Schema。 */
  private static final ToolInputSchema<Map<String, Object>> SCHEMA = new WorkspaceInputSchema();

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

  /** 审批与提案准备服务。 */
  private final ApprovalService approvals;

  @Override
  public String name() {
    return AgentToolNames.WORKSPACE;
  }

  @Override
  public String description() {
    return "查询或管理工作区状态与外观偏好：只读查询 activity/navigation/preferences_get/skills_list/conversations_list/schedules_list 直接返回；可逆写操作 preferences_update（仅外观主题/字体/宽度）与 skill_save（保存个人自定义技能）生成系统操作提案。不支持修改认证、密钥、模型配置或审批模式。";
  }

  @Override
  public ToolInputSchema<Map<String, Object>> schema(boolean sandboxEnabled) {
    return SCHEMA;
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
    Map<String, Object> map = new LinkedHashMap<>();
    map.put(SystemActionFields.ACTION, ToolSchemas.stringEnum(ALL_ACTIONS));
    map.put(
        SystemActionFields.RANGE,
        ToolSchemas.described(
            ToolSchemas.stringEnum(List.of("7d", "30d", "all")), "activity 汇总时间范围"));
    map.put(
        SystemActionFields.DATE,
        ToolSchemas.described(ToolSchemas.string(), "activity 按日明细日期（YYYY-MM-DD）"));
    map.put(
        SystemActionFields.TIME_ZONE,
        ToolSchemas.described(ToolSchemas.string(), "activity IANA 时区（默认 Asia/Shanghai）"));
    map.put(
        SystemActionFields.THEME,
        ToolSchemas.described(
            ToolSchemas.stringEnum(List.of("system", "light", "dark")), "preferences_update 外观主题"));
    map.put(
        SystemActionFields.DOCUMENT_FONT,
        ToolSchemas.described(
            ToolSchemas.stringEnum(List.of("sans", "serif")), "preferences_update 正文字体"));
    map.put(
        SystemActionFields.DOCUMENT_WIDTH,
        ToolSchemas.described(
            ToolSchemas.stringEnum(List.of("standard", "wide")), "preferences_update 正文宽度"));
    map.put(
        SystemActionFields.SKILL_ID,
        ToolSchemas.described(ToolSchemas.string(), "skill_save 更新已有自定义技能时的技能 ID（新建留空）"));
    map.put(
        SystemActionFields.BASE_REVISION,
        ToolSchemas.described(ToolSchemas.integerMin(1), "skill_save 更新已有技能时的乐观锁修订号"));
    map.put(
        SystemActionFields.SKILL_MD,
        ToolSchemas.described(ToolSchemas.string(), "skill_save 完整 SKILL.md 文本"));
    map.put(
        SystemActionFields.ENABLED,
        ToolSchemas.described(ToolSchemas.bool(), "skills_list 启用过滤或 skill_save 启用开关"));
    map.put(
        SystemActionFields.QUERY, ToolSchemas.described(ToolSchemas.string(), "skills_list 关键词过滤"));
    map.put(
        SystemActionFields.LIMIT,
        ToolSchemas.described(ToolSchemas.integerRange(1, 100), "conversations_list 返回条数"));
    map.put(
        SystemActionFields.PAGE,
        ToolSchemas.described(ToolSchemas.integerMin(1), "activity/schedules_list 页码"));
    map.put(
        SystemActionFields.PAGE_SIZE,
        ToolSchemas.described(ToolSchemas.integerRange(1, 100), "schedules_list 每页条数"));
    return Map.copyOf(map);
  }

  private static final class WorkspaceInputSchema implements ToolInputSchema<Map<String, Object>> {
    @Override
    public Map<String, Object> jsonSchema() {
      return ToolSchemas.object(FIELDS, List.of(SystemActionFields.ACTION));
    }

    @Override
    public Map<String, Object> decode(Map<String, Object> args) {
      if (args == null || !FIELDS.keySet().containsAll(args.keySet())) {
        throw new IllegalArgumentException("workspace 参数包含未知字段");
      }
      String action = reqString(args, SystemActionFields.ACTION);
      if (!VALID_ACTIONS.contains(action)) {
        throw new IllegalArgumentException("无效的 workspace 操作：" + action);
      }
      return args;
    }
  }
}
