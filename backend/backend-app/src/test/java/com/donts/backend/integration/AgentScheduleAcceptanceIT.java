package com.donts.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import cn.dev33.satoken.stp.StpUtil;
import com.donts.backend.agent.application.approval.ApprovalService;
import com.donts.backend.agent.application.capture.port.CaptureGrantStore;
import com.donts.backend.agent.application.conversation.dto.ForkAnchor;
import com.donts.backend.agent.application.conversation.port.ConversationStore;
import com.donts.backend.agent.application.execution.TaskDelivery;
import com.donts.backend.agent.application.execution.dto.EngineRunResult;
import com.donts.backend.agent.application.model.ModelProfiles;
import com.donts.backend.agent.application.model.ModelProviders;
import com.donts.backend.agent.application.schedule.AgentSchedules;
import com.donts.backend.agent.application.schedule.ScheduleDispatch;
import com.donts.backend.agent.application.schedule.dto.ScheduleChange;
import com.donts.backend.agent.application.task.dto.EnqueueTaskCommand;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.capture.api.CaptureAgentApi;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import com.donts.backend.identity.api.IdentityApi;
import java.net.URI;
import java.net.http.*;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.Executors;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

@SpringBootTest(
    webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
    properties = {
      "backend.agent.worker-enabled=false",
      "backend.asset.enabled=false",
      "backend.agent.model-settings.master-keys.v1=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA="
    })
class AgentScheduleAcceptanceIT {
  @Autowired AgentSchedules schedules;
  @Autowired ScheduleDispatch dispatch;
  @Autowired IdentityApi identity;
  @Autowired ModelProfiles profiles;
  @Autowired ModelProviders providers;
  @Autowired ConversationStore conversations;
  @Autowired TaskStore tasks;
  @Autowired TaskDelivery delivery;
  @Autowired ApprovalService approvals;
  @Autowired CaptureAgentApi captures;
  @Autowired CaptureGrantStore grants;
  @Autowired JdbcTemplate jdbc;
  @LocalServerPort int port;

  @DynamicPropertySource
  static void isolated(DynamicPropertyRegistry registry) {
    AgentModelHttpAcceptanceIT.isolated(registry);
  }

  @Test
  void concurrentDispatchLinksOneOrdinaryTaskAndManagementIsScopedAndVersioned() throws Exception {
    String owner = account();
    String outsider = account();
    String outsiderToken = login(outsider);
    String token = login(owner);
    SessionReference session = session(owner, token);
    PersonalModelFixture.select(providers, profiles, owner);
    String conversation = conversations.createConversation(session, uuid(), null, null).id();
    String path = "/api/v1/agent/conversations/" + conversation + "/schedules";
    var admitted =
        tasks.enqueue(
            EnqueueTaskCommand.builder()
                .session(session)
                .conversationId(conversation)
                .operationId(uuid())
                .goal("安排定时检查")
                .build());
    var lease = tasks.claim().orElseThrow();
    String future = Instant.now().plusSeconds(1800).toString();
    var schedule = schedules.create(lease, "create", "汇总资料", "once", future, null, "Asia/Shanghai");
    assertThat(schedule.createdByTaskId()).isEqualTo(admitted.id());
    assertThat(schedules.create(lease, "create", "汇总资料", "once", future, null, "Asia/Shanghai"))
        .isEqualTo(schedule);
    assertThatThrownBy(() -> schedules.create(lease, "create", "不同要求", "once", future, null, "UTC"))
        .isInstanceOf(BusinessException.class);
    assertThat(http(path, token, null, 200))
        .contains("汇总资料", "nextRunAt", "\"cron\":null")
        .doesNotContain(session.digest());
    String accountPath = "/api/v1/agent/schedules";
    assertThat(http(accountPath + "?page=1&pageSize=1", token, null, 200))
        .contains(conversation, admitted.id(), schedule.id(), "conversationTitle", "\"total\":1")
        .doesNotContain(session.digest());
    assertThat(http(accountPath + "?page=2&pageSize=1", token, null, 200))
        .contains("\"items\":[]", "\"total\":1");
    assertThat(http(accountPath, outsiderToken, null, 200)).contains("\"total\":0");
    http(accountPath + "?pageSize=101", token, null, 400);
    assertThat(scheduleEvents(owner, conversation)).isEqualTo(1);
    http(path, outsiderToken, null, 404);
    String changePath = path + "/" + schedule.id() + "/changes";
    http(changePath, outsiderToken, Map.of("action", "cancel", "expectedVersion", 1), 404);
    assertThat(http(changePath, token, Map.of("action", "pause", "expectedVersion", 1), 200))
        .contains("paused", "\"pauseReason\":\"user\"");
    http(changePath, token, Map.of("action", "resume", "expectedVersion", 1), 409);
    assertThat(
            http(
                changePath,
                token,
                Map.of(
                    "action",
                    "edit",
                    "expectedVersion",
                    2,
                    "instruction",
                    "返回检查结果",
                    "type",
                    "once",
                    "runAt",
                    future,
                    "timeZone",
                    "UTC"),
                200))
        .contains("paused", "返回检查结果", "\"pauseReason\":\"user\"");
    var resume = ScheduleChange.builder().action("resume").expectedVersion(3L).build();
    assertThat(schedules.change(lease, "resume", schedule.id(), resume).status())
        .isEqualTo("active");
    assertThat(schedules.change(lease, "resume", schedule.id(), resume).version()).isEqualTo(4);
    assertThat(scheduleEvents(owner, conversation)).isEqualTo(4);
    grants.grant(session, conversation, uuid(), 3600);
    due(schedule.id());
    try (var executor = Executors.newVirtualThreadPerTaskExecutor()) {
      var first = executor.submit(() -> dispatch.poll());
      var second = executor.submit(() -> dispatch.poll());
      first.get();
      second.get();
    }
    assertThat(tasks.claim()).isEmpty();
    var snapshot = conversations.snapshot(owner, conversation);
    assertThat(snapshot.tasks()).hasSize(2);
    var triggered =
        snapshot.tasks().stream().filter(t -> t.goal().equals("返回检查结果")).findFirst().orElseThrow();
    assertThat(triggered.status()).isEqualTo("queued");
    assertThat(
            jdbc.queryForObject(
                "SELECT payload->'task'->'scheduleTrigger'->>'scheduleId' FROM agent_events "
                    + "WHERE task_id=? AND kind='task' ORDER BY sequence LIMIT 1",
                String.class,
                triggered.id()))
        .isEqualTo(schedule.id());
    String runs = accountPath + "/runs?scheduleId=" + schedule.id();
    assertThat(http(runs, token, null, 200))
        .contains(
            triggered.id(),
            admitted.id(),
            "scheduledFor",
            "返回检查结果",
            "queued",
            "\"resultSummary\":null");
    assertThat(http(runs, outsiderToken, null, 200))
        .contains("\"total\":0")
        .doesNotContain(triggered.id());
    assertThat(http(accountPath + "/runs?scheduleId=" + uuid(), token, null, 200))
        .contains("\"total\":0");
    assertThat(triggered.scheduleTrigger().scheduleId()).isEqualTo(schedule.id());
    assertThat(triggered.scheduleTrigger().createdByTaskId()).isEqualTo(admitted.id());
    assertThat(triggered.scheduleTrigger().instruction()).isEqualTo("返回检查结果");
    assertThat(triggered.scheduleTrigger().scheduledFor()).isNotNull();
    assertThat(triggered.triggerMessageId()).isNull();
    assertThat(snapshot.messages()).noneMatch(m -> "返回检查结果".equals(m.content()));
    assertThat(snapshot.tasks())
        .filteredOn(t -> t.id().equals(admitted.id()))
        .allMatch(t -> t.scheduleTrigger() == null);
    assertThat(http(path, token, null, 200)).contains("completed");
    assertThat(scheduleEvents(owner, conversation)).isEqualTo(5);
    finish(lease);
    var child = tasks.claim().orElseThrow();
    assertThat(child.taskId()).isEqualTo(triggered.id());
    assertThat(grants.lockActive(child)).isEmpty();
    assertThatThrownBy(
            () -> schedules.create(child, "recursive", "递归", "once", future, null, "UTC"))
        .isInstanceOf(BusinessException.class);
    var note = captures.validateNote("定时检查", "本次检查已完成");
    var proposal = approvals.prepareCapture(child, "capture", note);
    assertThat(approvals.tryAutoCapture(child, proposal.id(), false)).isFalse();
    tasks.finish(child, null, "approval_required");
    assertThat(tasks.findView(owner, child.taskId()).orElseThrow().status())
        .isEqualTo("waiting_confirmation");
    assertThat(
            http(
                "/api/v1/agent/proposals/" + proposal.id() + "/confirm",
                token,
                Map.of("operationId", uuid(), "digest", proposal.digest()),
                200))
        .contains("capture_note");
    RunLease continued = tasks.claim().orElseThrow();
    assertThat(continued.taskId()).isEqualTo(child.taskId());
    finish(continued);
    var branch =
        conversations.forkConversation(
            session, conversation, uuid(), new ForkAnchor("task_answer", triggered.id(), 1L));
    assertThat(conversations.forkHistory(owner, branch.id()))
        .filteredOn(message -> message.content().equals("返回检查结果"))
        .singleElement()
        .satisfies(message -> assertThat(message.role()).isEqualTo("system"));
    assertThat(http(runs, token, null, 200))
        .contains("\"resultSummary\":\"已完成检查", "completed", triggered.id());
    assertThat(http(path.replace("schedules", "snapshot"), token, null, 200))
        .contains("已完成检查", triggered.id());
  }

  @Test
  void revokedDevicePausesAndOnlyExplicitResumeReauthorizesOverdueOnce() throws Exception {
    String owner = account();
    String token = login(owner);
    PersonalModelFixture.select(providers, profiles, owner);
    String conversation =
        conversations.createConversation(session(owner, token), uuid(), null, null).id();
    tasks.enqueue(
        EnqueueTaskCommand.builder()
            .session(session(owner, token))
            .conversationId(conversation)
            .operationId(uuid())
            .goal("安排通知")
            .build());
    var lease = tasks.claim().orElseThrow();
    var schedule =
        schedules.create(
            lease, "once", "通知", "once", Instant.now().plusSeconds(1800).toString(), null, "UTC");
    var recurring =
        schedules.create(lease, "cron", "反复通知", "cron", null, "*/5 * * * *", "Asia/Shanghai");
    finish(lease);
    StpUtil.getStpLogic().logoutByTokenValue(token);
    due(schedule.id());
    due(recurring.id());
    dispatch.poll();
    assertThat(scheduleEvents(owner, conversation)).isEqualTo(4);
    String fresh = login(owner);
    String path = "/api/v1/agent/conversations/" + conversation + "/schedules/";
    assertThat(http(path.substring(0, path.length() - 1), fresh, null, 200))
        .contains("\"pauseReason\":\"session_expired\"");
    assertThat(
            http(
                path + schedule.id() + "/changes",
                fresh,
                Map.of("action", "resume", "expectedVersion", 2),
                200))
        .contains("active");
    assertThat(
            http(
                path + recurring.id() + "/changes",
                fresh,
                Map.of("action", "cancel", "expectedVersion", 2),
                200))
        .contains("cancelled");
    assertThat(conversations.snapshot(owner, conversation).tasks()).hasSize(1);
    due(schedule.id());
    dispatch.poll();
    var resumed = tasks.claim().orElseThrow();
    assertThat(resumed.sessionDigest()).isEqualTo(session(owner, fresh).digest());
    finish(resumed);
  }

  @Test
  void failedOccurrenceRollsBackMessageAndTaskAndDoesNotStarveAnOverdueCron() throws Exception {
    String owner = account();
    String token = login(owner);
    PersonalModelFixture.select(providers, profiles, owner);
    String conversation =
        conversations.createConversation(session(owner, token), uuid(), null, null).id();
    tasks.enqueue(
        EnqueueTaskCommand.builder()
            .session(session(owner, token))
            .conversationId(conversation)
            .operationId(uuid())
            .goal("安排两项计划")
            .build());
    var lease = tasks.claim().orElseThrow();
    String upcoming = Instant.now().plusSeconds(3600).toString();
    var broken = schedules.create(lease, "a", "失败重试", "once", upcoming, null, "UTC");
    var recurring = schedules.create(lease, "b", "周期工作", "cron", null, "*/5 * * * *", "UTC");
    finish(lease);
    // 制造事务最后一步的失败，覆盖消息与任务均已写入后的真实 PostgreSQL 回滚。
    String constraint = "fail_schedule_" + UUID.randomUUID().toString().replace("-", "");
    jdbc.execute(
        "alter table agent_schedule_occurrences add constraint "
            + constraint
            + " check (schedule_id <> '"
            + UUID.fromString(broken.id())
            + "')");
    try {
      jdbc.update(
          "update agent_schedules set next_run_at=now()-interval '2 days' where id=?", broken.id());
      jdbc.update(
          "update agent_schedules set next_run_at=now()-interval '1 day' where id=?",
          recurring.id());
      dispatch.poll();
      dispatch.poll();
      var snapshot = conversations.snapshot(owner, conversation);
      assertThat(snapshot.tasks())
          .extracting(t -> t.goal())
          .containsExactlyInAnyOrder("安排两项计划", "周期工作");
      assertThat(snapshot.messages()).extracting(m -> m.content()).doesNotContain("失败重试");
      var stored =
          jdbc.queryForMap(
              "select status,next_run_at>now() as future,version from agent_schedules where id=?",
              recurring.id());
      assertThat(stored)
          .containsEntry("status", "active")
          .containsEntry("future", true)
          .containsEntry("version", 2L);
      assertThat(
              jdbc.queryForObject(
                  "select count(*) from agent_schedule_occurrences where schedule_id=?",
                  Integer.class,
                  recurring.id()))
          .isEqualTo(1);
    } finally {
      jdbc.execute("alter table agent_schedule_occurrences drop constraint " + constraint);
    }
    jdbc.update("update agent_schedules set retry_after=now() where id=?", broken.id());
    dispatch.poll();
    assertThat(conversations.snapshot(owner, conversation).tasks()).hasSize(3);
    assertThat(
            jdbc.queryForObject(
                "select count(*) from agent_schedule_occurrences where schedule_id=?",
                Integer.class,
                broken.id()))
        .isEqualTo(1);
    finish(tasks.claim().orElseThrow());
    finish(tasks.claim().orElseThrow());
    http(
        "/api/v1/agent/conversations/" + conversation + "/schedules/" + recurring.id() + "/changes",
        token,
        Map.of("action", "cancel", "expectedVersion", 2),
        200);
  }

  @Test
  void conversationAtTaskLimitPausesInsteadOfRetryingForever() throws Exception {
    String owner = account();
    String token = login(owner);
    PersonalModelFixture.select(providers, profiles, owner);
    String conversation =
        conversations.createConversation(session(owner, token), uuid(), null, null).id();
    tasks.enqueue(
        EnqueueTaskCommand.builder()
            .session(session(owner, token))
            .conversationId(conversation)
            .operationId(uuid())
            .goal("调度测试")
            .build());
    var lease = tasks.claim().orElseThrow();
    var schedule =
        schedules.create(
            lease, "full", "通知", "once", Instant.now().plusSeconds(3600).toString(), null, "UTC");
    finish(lease);
    jdbc.update(
        """
        insert into agent_tasks(id,conversation_id,owner_id,operation_id,session_digest,goal,status,model_id,model_version,original_goal)
        select gen_random_uuid()::text, conversation_id,owner_id,gen_random_uuid()::text,session_digest,goal,'cancelled',model_id,model_version,original_goal
        from agent_tasks cross join generate_series(1,99) where id=?
        """,
        lease.taskId());
    due(schedule.id());
    dispatch.poll();
    dispatch.poll();
    String path = "/api/v1/agent/conversations/" + conversation + "/schedules";
    assertThat(http(path, token, null, 200))
        .contains(
            "\"status\":\"paused\"", "\"pauseReason\":\"conversation_full\"", "\"version\":2");
    http(
        path + "/" + schedule.id() + "/changes",
        token,
        Map.of("action", "resume", "expectedVersion", 2),
        409);
    assertThat(conversations.messages(owner, conversation)).isEmpty();
    assertThat(scheduleEvents(owner, conversation)).isEqualTo(2);
  }

  private long scheduleEvents(String owner, String conversation) {
    var events =
        conversations.events(owner, conversation, 0).stream()
            .filter(event -> "schedule_changed".equals(event.kind()))
            .toList();
    assertThat(events)
        .allMatch(
            event ->
                event.taskId() == null
                    && conversation.equals(event.conversationId())
                    && "{}".equals(JsonUtils.toJson(event.payload())));
    return events.size();
  }

  private void finish(RunLease lease) {
    var report =
        delivery.assess(
            tasks.loadRunInput(lease), new EngineRunResult.Completed("已完成检查", List.of()));
    tasks.finish(lease, report, null);
  }

  private void due(String schedule) {
    jdbc.update(
        "update agent_schedules set next_run_at=clock_timestamp()-interval '1 minute' where id=?",
        schedule);
  }

  private String account() {
    return identity
        .initialize("sched-" + uuid().substring(0, 12), "synthetic-test-password-2026")
        .id();
  }

  private String http(String path, String token, Map<?, ?> body, int expected) throws Exception {
    var builder =
        HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + path))
            .header("Authorization", "Bearer " + token);
    if (body != null)
      builder
          .header("Content-Type", "application/json")
          .POST(HttpRequest.BodyPublishers.ofString(JsonUtils.toJson(body)));
    var response =
        HttpClient.newHttpClient().send(builder.build(), HttpResponse.BodyHandlers.ofString());
    assertThat(response.statusCode()).as(response.body()).isEqualTo(expected);
    return response.body();
  }

  private static SessionReference session(String owner, String token) throws Exception {
    return new SessionReference(
        owner,
        HexFormat.of()
            .formatHex(
                MessageDigest.getInstance("SHA-256")
                    .digest(token.getBytes(StandardCharsets.UTF_8))));
  }

  private static String login(String owner) {
    return StpUtil.getStpLogic().createLoginSession(owner);
  }

  private static String uuid() {
    return UUID.randomUUID().toString();
  }
}
