package com.donts.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;

import cn.dev33.satoken.stp.StpUtil;
import com.donts.backend.agent.application.approval.dto.ProposalKind;
import com.donts.backend.agent.application.capability.port.CapabilityStore;
import com.donts.backend.agent.application.execution.dto.ToolFailureCategory;
import com.donts.backend.agent.application.execution.dto.ToolOutcome;
import com.donts.backend.agent.application.execution.tool.ToolDispatcher;
import com.donts.backend.agent.application.model.ModelProfiles;
import com.donts.backend.agent.application.model.ModelProviders;
import com.donts.backend.agent.application.task.dto.CapabilitySnapshot;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.domain.task.model.ApprovalMode;
import com.donts.backend.agent.domain.task.model.DeliveryAssessment;
import com.donts.backend.agent.domain.task.model.DeliveryVerdict;
import com.donts.backend.agent.domain.task.model.TaskBlockerCode;
import com.donts.backend.blog.api.BlogManageApi.PostDetail;
import com.donts.backend.blog.api.BlogManageApi.ShareSummary;
import com.donts.backend.blog.application.PreviewService;
import com.donts.backend.blog.application.PublicationService;
import com.donts.backend.blog.application.SiteService;
import com.donts.backend.blog.domain.model.SiteConfig;
import com.donts.backend.capture.api.dto.CaptureDetail;
import com.donts.backend.capture.api.dto.CaptureStatsSummary;
import com.donts.backend.identity.api.AccountPreferencesApi.PreferencesView;
import com.donts.backend.identity.api.IdentityApi;
import com.donts.backend.knowledge.api.KnowledgeApi;
import com.donts.backend.knowledge.api.KnowledgeApi.DocumentSnapshot;
import com.donts.backend.knowledge.api.dto.NavigationStateView;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

@Testcontainers
@DirtiesContext
@SpringBootTest(
    webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
    properties = {
      "backend.agent.worker-enabled=false",
      "backend.asset.enabled=false",
      "backend.agent.model-settings.master-keys.v1=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA="
    })
class AgentSystemToolsAcceptanceIT {
  private static final ObjectMapper JSON = new ObjectMapper();

  @Container
  static final PostgreSQLContainer POSTGRES =
      new PostgreSQLContainer(
          DockerImageName.parse("pgvector/pgvector:0.8.2-pg17")
              .asCompatibleSubstituteFor("postgres"));

  @Container
  static final GenericContainer<?> REDIS =
      new GenericContainer<>("redis:7.4.2-alpine").withExposedPorts(6379);

  @Autowired IdentityApi identity;
  @Autowired ModelProfiles profiles;
  @Autowired ModelProviders providers;
  @Autowired KnowledgeApi knowledge;
  @Autowired SiteService siteService;
  @Autowired PreviewService previewService;
  @Autowired PublicationService publicationService;
  @Autowired TaskStore tasks;
  @Autowired CapabilityStore capabilities;
  @Autowired ToolDispatcher dispatcher;
  @LocalServerPort int port;

  @DynamicPropertySource
  static void isolated(DynamicPropertyRegistry registry) {
    registry.add("spring.datasource.url", POSTGRES::getJdbcUrl);
    registry.add("spring.datasource.username", POSTGRES::getUsername);
    registry.add("spring.datasource.password", POSTGRES::getPassword);
    registry.add("spring.data.redis.host", REDIS::getHost);
    registry.add("spring.data.redis.port", () -> REDIS.getMappedPort(6379));
    registry.add("spring.data.redis.password", () -> "");
  }

  @Test
  void allFourSystemToolsSupportReadsDefaultConfirmRejectBypassAndNonBypassableBlogPublishAndShare()
      throws Exception {
    String owner =
        identity.initialize("systools-" + uuid().substring(0, 8), "systools-pass-2026").id();
    String token = StpUtil.getStpLogic().createLoginSession(owner);
    PersonalModelFixture.select(providers, profiles, owner);

    // 0. 准备一篇真实知识文档与已发布博客站点，用于验证 manage_doc 与 manage_blog 全链路。
    DocumentContent docContent =
        knowledge.parseMarkdown("# 系统工具验收\n\n真实正文内容。", List.of()).content();
    DocumentSnapshot doc = knowledge.createDocument(owner, uuid(), "系统工具验收文档", docContent, null, 0);
    var savedSite =
        siteService.saveSite(
            owner,
            0L,
            new SiteConfig("sys-blog", "系统测试博客", "副标题", "作者", "简介", docContent, null, List.of()));
    var sitePreview = previewService.prepareSite(owner, savedSite.revision());
    publicationService.publish(owner, sitePreview.id(), uuid());

    // 1. DEFAULT 模式会话与任务准入：核验 24 原语冻结目录含 4 大系统工具且不含 create_capture。
    String defaultConv = createConversation(token, "default");
    String defaultTaskId = postMessage(token, defaultConv, "整理收集箱与文档");
    RunLease defaultLease = claimTask(defaultTaskId);
    CapabilitySnapshot defaultSnap = capabilities.find(owner, defaultTaskId).orElseThrow();
    assertThat(defaultSnap.approvalMode()).isEqualTo(ApprovalMode.DEFAULT);
    assertThat(defaultSnap.toolNames())
        .contains(
            AgentToolNames.CAPTURE,
            AgentToolNames.MANAGE_DOC,
            AgentToolNames.MANAGE_BLOG,
            AgentToolNames.WORKSPACE)
        .doesNotContain(AgentToolNames.CREATE_CAPTURE);
    assertThat(defaultSnap.askToolNames())
        .contains(
            AgentToolNames.CAPTURE,
            AgentToolNames.MANAGE_DOC,
            AgentToolNames.MANAGE_BLOG,
            AgentToolNames.WORKSPACE);

    // 2. Phase 1 capture：DEFAULT 模式下创建收集挂起 SYSTEM_ACTION 提案 -> HTTP 读取详情 -> 确认落盘 -> 只读查询核验。
    ToolOutcome<?> createCapOutcome =
        dispatcher.dispatch(
            defaultLease,
            defaultSnap,
            "call-cap-create",
            AgentToolNames.CAPTURE,
            Map.of("action", "create", "title", "架构灵感", "rawText", "通过通用 system_action 统一审批"),
            () -> true,
            false);
    assertThat(createCapOutcome).isInstanceOf(ToolOutcome.AwaitingDecision.class);
    String capProposalId = ((ToolOutcome.AwaitingDecision<?>) createCapOutcome).proposalId();
    pauseForApproval(defaultLease);

    JsonNode capDetail = getProposalDetail(token, capProposalId);
    assertThat(capDetail.path("proposal").path("kind").asText())
        .isEqualTo(ProposalKind.SYSTEM_ACTION.getCode());
    assertThat(capDetail.path("systemAction").path("domain").asText()).isEqualTo("capture");
    assertThat(capDetail.path("systemAction").path("action").asText()).isEqualTo("create");
    assertThat(capDetail.path("systemAction").path("riskLevel").asText()).isEqualTo("low");
    assertThat(capDetail.path("systemAction").path("requiresExplicitApproval").asBoolean())
        .isFalse();
    assertThat(capDetail.path("systemAction").path("changes").size()).isGreaterThanOrEqualTo(2);

    JsonNode capConfirmed =
        confirmProposal(token, capProposalId, capDetail.path("proposal").path("digest").asText());
    assertThat(capConfirmed.path("status").asText()).isEqualTo("applied");
    assertThat(capConfirmed.path("receipt").path("action").asText())
        .isEqualTo(ProposalKind.SYSTEM_ACTION.getCode());
    String captureId = capConfirmed.path("receipt").path("targetId").asText();
    assertThat(captureId).isNotBlank();

    // 确认后任务重新入队，重新领取租约验证只读查询与拒绝分支。
    RunLease defaultLease2 = claimTask(defaultTaskId);
    ToolOutcome<?> statsOutcome =
        dispatcher.dispatch(
            defaultLease2,
            defaultSnap,
            "call-cap-stats",
            AgentToolNames.CAPTURE,
            Map.of("action", "stats"),
            () -> true,
            false);
    assertThat(statsOutcome).isInstanceOf(ToolOutcome.Succeeded.class);
    assertThat(((CaptureStatsSummary) ((ToolOutcome.Succeeded<?>) statsOutcome).value()).total())
        .isEqualTo(1);

    // Phase 1 manage_doc：DEFAULT 模式下收藏文档挂起提案 -> 确认 -> workspace(navigation) 看到收藏。
    ToolOutcome<?> favOutcome =
        dispatcher.dispatch(
            defaultLease2,
            defaultSnap,
            "call-doc-fav",
            AgentToolNames.MANAGE_DOC,
            Map.of("action", "favorite", "documentId", doc.id(), "favorite", true),
            () -> true,
            false);
    assertThat(favOutcome).isInstanceOf(ToolOutcome.AwaitingDecision.class);
    String favProposalId = ((ToolOutcome.AwaitingDecision<?>) favOutcome).proposalId();
    pauseForApproval(defaultLease2);
    JsonNode favDetail = getProposalDetail(token, favProposalId);
    assertThat(favDetail.path("systemAction").path("domain").asText()).isEqualTo("document");
    assertThat(favDetail.path("systemAction").path("targetRef").path("refType").asText())
        .isEqualTo("document");
    confirmProposal(token, favProposalId, favDetail.path("proposal").path("digest").asText());

    RunLease defaultLease3 = claimTask(defaultTaskId);
    // DEFAULT 模式下 capture(trash) 拒绝后不落盘。
    ToolOutcome<?> trashOutcome =
        dispatcher.dispatch(
            defaultLease3,
            defaultSnap,
            "call-cap-trash",
            AgentToolNames.CAPTURE,
            Map.of("action", "trash", "captureId", captureId),
            () -> true,
            false);
    assertThat(trashOutcome).isInstanceOf(ToolOutcome.AwaitingDecision.class);
    String trashProposalId = ((ToolOutcome.AwaitingDecision<?>) trashOutcome).proposalId();
    pauseForApproval(defaultLease3);
    JsonNode trashDetail = getProposalDetail(token, trashProposalId);
    JsonNode trashRejected =
        rejectProposal(
            token, trashProposalId, trashDetail.path("proposal").path("digest").asText());
    assertThat(trashRejected.path("status").asText()).isEqualTo("rejected");

    // 3. BYPASS 模式会话：验证可逆内部写操作自动批准，而 manage_blog(publish & share_create) 强制暂停！
    String bypassConv = createConversation(token, "bypass");
    String bypassTaskId = postMessage(token, bypassConv, "自动整理并发布博客");
    RunLease bypassLease = claimTask(bypassTaskId);
    CapabilitySnapshot bypassSnap = capabilities.find(owner, bypassTaskId).orElseThrow();
    assertThat(bypassSnap.approvalMode()).isEqualTo(ApprovalMode.BYPASS);

    // 3a. capture(add_tag) 在 BYPASS 下直接自动批准落盘。
    ToolOutcome<?> tagOutcome =
        dispatcher.dispatch(
            bypassLease,
            bypassSnap,
            "call-cap-tag",
            AgentToolNames.CAPTURE,
            Map.of("action", "add_tag", "captureId", captureId, "tagName", "系统工具"),
            () -> true,
            false);
    assertThat(tagOutcome).isInstanceOf(ToolOutcome.Succeeded.class);
    ToolOutcome<?> getCapOutcome =
        dispatcher.dispatch(
            bypassLease,
            bypassSnap,
            "call-cap-get",
            AgentToolNames.CAPTURE,
            Map.of("action", "get", "captureId", captureId),
            () -> true,
            false);
    CaptureDetail fetchedCap = (CaptureDetail) ((ToolOutcome.Succeeded<?>) getCapOutcome).value();
    assertThat(fetchedCap.trashedAt()).isNull();
    assertThat(fetchedCap.tags()).extracting(t -> t.name()).contains("系统工具");

    // 3b. manage_doc(tree / create_tag / checkpoint) 在 BYPASS 下自动执行。
    assertThat(
            dispatcher.dispatch(
                bypassLease,
                bypassSnap,
                "call-doc-tree",
                AgentToolNames.MANAGE_DOC,
                Map.of("action", "tree"),
                () -> true,
                false))
        .isInstanceOf(ToolOutcome.Succeeded.class);
    assertThat(
            dispatcher.dispatch(
                bypassLease,
                bypassSnap,
                "call-doc-tag",
                AgentToolNames.MANAGE_DOC,
                Map.of("action", "create_tag", "name", "架构"),
                () -> true,
                false))
        .isInstanceOf(ToolOutcome.Succeeded.class);
    assertThat(
            dispatcher.dispatch(
                bypassLease,
                bypassSnap,
                "call-doc-cp",
                AgentToolNames.MANAGE_DOC,
                Map.of("action", "checkpoint", "documentId", doc.id(), "summary", "首版里程碑"),
                () -> true,
                false))
        .isInstanceOf(ToolOutcome.Succeeded.class);

    // 3c. Phase 3 workspace：只读全套 + BYPASS 下 preferences_update 与 skill_save 自动执行。
    ToolOutcome<?> navOutcome =
        dispatcher.dispatch(
            bypassLease,
            bypassSnap,
            "call-ws-nav",
            AgentToolNames.WORKSPACE,
            Map.of("action", "navigation"),
            () -> true,
            false);
    NavigationStateView nav = (NavigationStateView) ((ToolOutcome.Succeeded<?>) navOutcome).value();
    assertThat(nav.favorites()).extracting(item -> item.id()).contains(doc.id());

    assertThat(
            dispatcher.dispatch(
                bypassLease,
                bypassSnap,
                "call-ws-activity",
                AgentToolNames.WORKSPACE,
                Map.of("action", "activity", "range", "7d", "timeZone", "Asia/Shanghai"),
                () -> true,
                false))
        .isInstanceOf(ToolOutcome.Succeeded.class);
    assertThat(
            dispatcher.dispatch(
                bypassLease,
                bypassSnap,
                "call-ws-convs",
                AgentToolNames.WORKSPACE,
                Map.of("action", "conversations_list"),
                () -> true,
                false))
        .isInstanceOf(ToolOutcome.Succeeded.class);
    assertThat(
            dispatcher.dispatch(
                bypassLease,
                bypassSnap,
                "call-ws-scheds",
                AgentToolNames.WORKSPACE,
                Map.of("action", "schedules_list"),
                () -> true,
                false))
        .isInstanceOf(ToolOutcome.Succeeded.class);

    assertThat(
            dispatcher.dispatch(
                bypassLease,
                bypassSnap,
                "call-ws-pref-upd",
                AgentToolNames.WORKSPACE,
                Map.of("action", "preferences_update", "theme", "dark", "documentFont", "serif"),
                () -> true,
                false))
        .isInstanceOf(ToolOutcome.Succeeded.class);
    ToolOutcome<?> prefGet =
        dispatcher.dispatch(
            bypassLease,
            bypassSnap,
            "call-ws-pref-get",
            AgentToolNames.WORKSPACE,
            Map.of("action", "preferences_get"),
            () -> true,
            false);
    PreferencesView prefs = (PreferencesView) ((ToolOutcome.Succeeded<?>) prefGet).value();
    assertThat(prefs.theme()).isEqualTo("dark");
    assertThat(prefs.documentFont()).isEqualTo("serif");

    String skillMd = "---\nname: weekly-review\ndescription: 每周知识回顾模板\n---\n\n# 每周回顾\n\n梳理本周文档与收集。";
    assertThat(
            dispatcher.dispatch(
                bypassLease,
                bypassSnap,
                "call-ws-skill-save",
                AgentToolNames.WORKSPACE,
                Map.of("action", "skill_save", "skillMd", skillMd),
                () -> true,
                false))
        .isInstanceOf(ToolOutcome.Succeeded.class);
    ToolOutcome<?> skillsList =
        dispatcher.dispatch(
            bypassLease,
            bypassSnap,
            "call-ws-skills-list",
            AgentToolNames.WORKSPACE,
            Map.of("action", "skills_list", "query", "weekly-review"),
            () -> true,
            false);
    assertThat(skillsList).isInstanceOf(ToolOutcome.Succeeded.class);
    assertThat((List<?>) ((ToolOutcome.Succeeded<?>) skillsList).value()).isNotEmpty();

    // 3d. Phase 2 manage_blog：BYPASS 模式下 publish 必须依然挂起（requiresExplicitApproval=true,
    // riskLevel=high）！
    ToolOutcome<?> publishOutcome =
        dispatcher.dispatch(
            bypassLease,
            bypassSnap,
            "call-blog-publish",
            AgentToolNames.MANAGE_BLOG,
            Map.of(
                "action",
                "publish",
                "documentId",
                doc.id(),
                "title",
                "公开系统工具验收",
                "slug",
                "sys-tools-acceptance",
                "tags",
                List.of("Agent")),
            () -> true,
            false);
    assertThat(publishOutcome).isInstanceOf(ToolOutcome.AwaitingDecision.class);
    String publishPropId = ((ToolOutcome.AwaitingDecision<?>) publishOutcome).proposalId();
    pauseForApproval(bypassLease);

    JsonNode publishDetail = getProposalDetail(token, publishPropId);
    assertThat(publishDetail.path("proposal").path("status").asText()).isEqualTo("pending");
    assertThat(publishDetail.path("systemAction").path("domain").asText()).isEqualTo("blog");
    assertThat(publishDetail.path("systemAction").path("action").asText()).isEqualTo("publish");
    assertThat(publishDetail.path("systemAction").path("riskLevel").asText()).isEqualTo("high");
    assertThat(publishDetail.path("systemAction").path("requiresExplicitApproval").asBoolean())
        .isTrue();

    // 人工确认后真正发布成功。
    JsonNode publishConfirmed =
        confirmProposal(
            token, publishPropId, publishDetail.path("proposal").path("digest").asText());
    assertThat(publishConfirmed.path("status").asText()).isEqualTo("applied");

    RunLease bypassLease2 = claimTask(bypassTaskId);
    ToolOutcome<?> blogGet =
        dispatcher.dispatch(
            bypassLease2,
            bypassSnap,
            "call-blog-get",
            AgentToolNames.MANAGE_BLOG,
            Map.of("action", "get", "documentId", doc.id()),
            () -> true,
            false);
    PostDetail postDetail = (PostDetail) ((ToolOutcome.Succeeded<?>) blogGet).value();
    assertThat(postDetail.post()).isNotNull();
    assertThat(postDetail.post().status()).isEqualTo("published");

    // 3e. BYPASS 模式下 share_create 同样必须强制挂起（requiresExplicitApproval=true, riskLevel=high）！
    ToolOutcome<?> shareOutcome =
        dispatcher.dispatch(
            bypassLease2,
            bypassSnap,
            "call-blog-share-create",
            AgentToolNames.MANAGE_BLOG,
            Map.of("action", "share_create", "documentId", doc.id()),
            () -> true,
            false);
    assertThat(shareOutcome).isInstanceOf(ToolOutcome.AwaitingDecision.class);
    String sharePropId = ((ToolOutcome.AwaitingDecision<?>) shareOutcome).proposalId();
    pauseForApproval(bypassLease2);

    JsonNode shareDetail = getProposalDetail(token, sharePropId);
    assertThat(shareDetail.path("proposal").path("status").asText()).isEqualTo("pending");
    assertThat(shareDetail.path("systemAction").path("action").asText()).isEqualTo("share_create");
    assertThat(shareDetail.path("systemAction").path("riskLevel").asText()).isEqualTo("high");
    assertThat(shareDetail.path("systemAction").path("requiresExplicitApproval").asBoolean())
        .isTrue();
    confirmProposal(token, sharePropId, shareDetail.path("proposal").path("digest").asText());

    RunLease bypassLease3 = claimTask(bypassTaskId);
    ToolOutcome<?> shareList =
        dispatcher.dispatch(
            bypassLease3,
            bypassSnap,
            "call-blog-share-list",
            AgentToolNames.MANAGE_BLOG,
            Map.of("action", "share_list", "documentId", doc.id()),
            () -> true,
            false);
    @SuppressWarnings("unchecked")
    List<ShareSummary> shares = (List<ShareSummary>) ((ToolOutcome.Succeeded<?>) shareList).value();
    assertThat(shares).hasSize(1);
    assertThat(shares.getFirst().enabled()).isTrue();

    // 3f. 可逆内部操作 unpublish 与 share_revoke 在 BYPASS 模式下直接自动批准执行。
    assertThat(
            dispatcher.dispatch(
                bypassLease3,
                bypassSnap,
                "call-blog-unpublish",
                AgentToolNames.MANAGE_BLOG,
                Map.of("action", "unpublish", "documentId", doc.id()),
                () -> true,
                false))
        .isInstanceOf(ToolOutcome.Succeeded.class);
    assertThat(
            dispatcher.dispatch(
                bypassLease3,
                bypassSnap,
                "call-blog-share-revoke",
                AgentToolNames.MANAGE_BLOG,
                Map.of("action", "share_revoke", "documentId", doc.id()),
                () -> true,
                false))
        .isInstanceOf(ToolOutcome.Succeeded.class);

    // 4. 安全红线：物理永久删除、清空回收站、切换审批模式一律在参数边界硬拒绝。
    for (Map.Entry<String, String> forbidden :
        Map.of(
                AgentToolNames.CAPTURE, "permanent_delete",
                AgentToolNames.MANAGE_DOC, "empty_trash",
                AgentToolNames.WORKSPACE, "set_approval_mode")
            .entrySet()) {
      ToolOutcome<?> rejected =
          dispatcher.dispatch(
              bypassLease3,
              bypassSnap,
              "call-forbidden-" + forbidden.getKey(),
              forbidden.getKey(),
              Map.of("action", forbidden.getValue()),
              () -> true,
              false);
      assertThat(rejected).isInstanceOf(ToolOutcome.Failed.class);
      assertThat(((ToolOutcome.Failed<?>) rejected).category())
          .isEqualTo(ToolFailureCategory.INVALID_ARGUMENTS);
    }
  }

  private void pauseForApproval(RunLease lease) {
    tasks.finish(
        lease,
        DeliveryAssessment.builder()
            .verdict(DeliveryVerdict.AWAITING_DECISION)
            .blockerCode(TaskBlockerCode.APPROVAL_REQUIRED.getCode())
            .items(List.of())
            .build(),
        null);
  }

  private RunLease claimTask(String expectedTaskId) {
    for (int i = 0; i < 10; i++) {
      RunLease claimed = tasks.claim().orElseThrow();
      if (expectedTaskId.equals(claimed.taskId())) {
        return claimed;
      }
      pauseForApproval(claimed);
    }
    throw new IllegalStateException("Expected task not claimed: " + expectedTaskId);
  }

  private String createConversation(String token, String approvalMode) throws Exception {
    JsonNode resp =
        httpJson(
            "POST",
            "/api/v1/agent/conversations",
            token,
            "{\"operationId\":\"" + uuid() + "\",\"initialApprovalMode\":\"" + approvalMode + "\"}",
            201);
    return resp.path("data").path("id").asText();
  }

  private String postMessage(String token, String conversationId, String content) throws Exception {
    JsonNode resp =
        httpJson(
            "POST",
            "/api/v1/agent/conversations/" + conversationId + "/messages",
            token,
            "{\"operationId\":\"" + uuid() + "\",\"content\":\"" + content + "\"}",
            200);
    return resp.path("data").path("task").path("id").asText();
  }

  private JsonNode getProposalDetail(String token, String proposalId) throws Exception {
    return httpJson("GET", "/api/v1/agent/proposals/" + proposalId, token, null, 200).path("data");
  }

  private JsonNode confirmProposal(String token, String proposalId, String digest)
      throws Exception {
    return httpJson(
            "POST",
            "/api/v1/agent/proposals/" + proposalId + "/confirm",
            token,
            "{\"operationId\":\"" + uuid() + "\",\"digest\":\"" + digest + "\"}",
            200)
        .path("data");
  }

  private JsonNode rejectProposal(String token, String proposalId, String digest) throws Exception {
    return httpJson(
            "POST",
            "/api/v1/agent/proposals/" + proposalId + "/reject",
            token,
            "{\"operationId\":\"" + uuid() + "\",\"digest\":\"" + digest + "\"}",
            200)
        .path("data");
  }

  private JsonNode httpJson(
      String method, String path, String token, String body, int expectedStatus) throws Exception {
    HttpRequest.Builder req =
        HttpRequest.newBuilder()
            .uri(URI.create("http://localhost:" + port + path))
            .header("Authorization", "Bearer " + token);
    if ("GET".equals(method)) {
      req.GET();
    } else {
      req.header("Content-Type", "application/json")
          .method(method, HttpRequest.BodyPublishers.ofString(body == null ? "" : body));
    }
    HttpResponse<String> response =
        HttpClient.newHttpClient().send(req.build(), HttpResponse.BodyHandlers.ofString());
    assertThat(response.statusCode())
        .as("HTTP %s %s body=%s", method, path, response.body())
        .isEqualTo(expectedStatus);
    return JSON.readTree(response.body());
  }

  private static String uuid() {
    return UUID.randomUUID().toString();
  }
}
