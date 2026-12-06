package com.donts.backend.http;

import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.donts.backend.agent.application.skill.AgentSkills;
import com.donts.backend.agent.application.skill.dto.AgentSkillDetail;
import com.donts.backend.agent.application.skill.dto.AgentSkillFile;
import com.donts.backend.agent.application.skill.dto.AgentSkillFileSummary;
import com.donts.backend.agent.application.skill.dto.AgentSkillSummary;
import com.donts.backend.agent.application.skill.dto.AgentSkillUrlCandidate;
import com.donts.backend.agent.application.skill.dto.AgentSkillUrlInspection;
import com.donts.backend.agent.interfaces.http.skill.AgentSkillController;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.identity.api.ExecutionIdentity;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.http.converter.json.JacksonJsonHttpMessageConverter;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

class AgentSkillHttpContractTest {
  final ExecutionIdentity identity = mock(ExecutionIdentity.class);
  final AgentSkills skills = mock(AgentSkills.class);
  final MockMvc mvc;

  AgentSkillHttpContractTest() {
    when(identity.capture()).thenReturn(new ExecutionIdentity.SessionReference("owner", "digest"));
    mvc =
        MockMvcBuilders.standaloneSetup(new AgentSkillController(skills, identity))
            .setMessageConverters(new JacksonJsonHttpMessageConverter(JsonUtils.sharedMapper()))
            .setControllerAdvice(new ApiErrors(), new RequestBodyLimit())
            .build();
  }

  @Test
  void allSkillEndpointsEnforceNoStoreEnvelopeStrictJsonAndStatusCodes() throws Exception {
    Instant now = Instant.parse("2026-11-21T01:00:00Z");
    AgentSkillSummary summary =
        AgentSkillSummary.builder()
            .id("skill-1")
            .name("release-notes")
            .description("发布说明")
            .builtin(false)
            .enabled(true)
            .sourceKind("manual")
            .fileCount(1)
            .revision(1L)
            .createdAt(now)
            .updatedAt(now)
            .build();
    AgentSkillDetail detail =
        AgentSkillDetail.builder()
            .id("skill-1")
            .name("release-notes")
            .description("发布说明")
            .builtin(false)
            .enabled(true)
            .sourceKind("manual")
            .fileCount(1)
            .skillMd("---\nname: release-notes\ndescription: 发布说明\n---\n正文")
            .files(List.of(new AgentSkillFileSummary("references/a.md", 5, "a".repeat(64))))
            .revision(1L)
            .createdAt(now)
            .updatedAt(now)
            .build();

    when(skills.list("owner", true, "release")).thenReturn(List.of(summary));
    mvc.perform(get("/api/v1/agent/skills").param("enabled", "true").param("q", "release"))
        .andExpect(status().isOk())
        .andExpect(header().string("Cache-Control", "no-store"))
        .andExpect(jsonPath("$.code").value("success"))
        .andExpect(jsonPath("$.data[0].id").value("skill-1"))
        .andExpect(jsonPath("$.data[0].name").value("release-notes"));

    when(skills.get("owner", "skill-1")).thenReturn(detail);
    mvc.perform(get("/api/v1/agent/skills/skill-1"))
        .andExpect(status().isOk())
        .andExpect(header().string("Cache-Control", "no-store"))
        .andExpect(jsonPath("$.data.skillMd").isString())
        .andExpect(jsonPath("$.data.files[0].path").value("references/a.md"))
        .andExpect(jsonPath("$.data.files[0].size").value(5))
        .andExpect(jsonPath("$.data.files[0].sha256").value("a".repeat(64)))
        .andExpect(jsonPath("$.data.files[0].content").doesNotExist());

    AgentSkillFile skillFile = new AgentSkillFile("references/a.md", "hello", 5, "a".repeat(64));
    when(skills.getFile("owner", "skill-1", "references/a.md")).thenReturn(skillFile);
    mvc.perform(get("/api/v1/agent/skills/skill-1/files").param("path", "references/a.md"))
        .andExpect(status().isOk())
        .andExpect(header().string("Cache-Control", "no-store"))
        .andExpect(jsonPath("$.code").value("success"))
        .andExpect(jsonPath("$.data.path").value("references/a.md"))
        .andExpect(jsonPath("$.data.content").value("hello"))
        .andExpect(jsonPath("$.data.size").value(5))
        .andExpect(jsonPath("$.data.sha256").value("a".repeat(64)));

    // 缺少必填 path 参数返回 400
    mvc.perform(get("/api/v1/agent/skills/skill-1/files"))
        .andExpect(status().isBadRequest())
        .andExpect(header().string("Cache-Control", "no-store"))
        .andExpect(jsonPath("$.code").value("invalid_input"));

    when(skills.create(eq("owner"), any())).thenReturn(detail);
    mvc.perform(
            post("/api/v1/agent/skills")
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    "{\"skillMd\":\"---\\nname: release-notes\\ndescription: 发布说明\\n---\\n正文\",\"files\":[]}"))
        .andExpect(status().isCreated())
        .andExpect(header().string("Cache-Control", "no-store"))
        .andExpect(jsonPath("$.data.id").value("skill-1"));

    // 未知字段拒绝 400
    mvc.perform(
            post("/api/v1/agent/skills")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"skillMd\":\"x\",\"unexpected\":true}"))
        .andExpect(status().isBadRequest());

    when(skills.update(eq("owner"), eq("skill-1"), any()))
        .thenThrow(new BusinessException(ErrorCode.REVISION_CONFLICT));
    mvc.perform(
            put("/api/v1/agent/skills/skill-1")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"baseRevision\":1,\"skillMd\":\"x\"}"))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.code").value("revision_conflict"));

    when(skills.toggleEnabled("owner", "builtin:technical-writing", false))
        .thenReturn(
            summary.toBuilder()
                .id("builtin:technical-writing")
                .builtin(true)
                .enabled(false)
                .build());
    mvc.perform(
            patch("/api/v1/agent/skills/builtin:technical-writing/enabled")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"enabled\":false}"))
        .andExpect(status().isOk())
        .andExpect(header().string("Cache-Control", "no-store"))
        .andExpect(jsonPath("$.data.enabled").value(false));

    mvc.perform(delete("/api/v1/agent/skills/skill-1"))
        .andExpect(status().isOk())
        .andExpect(header().string("Cache-Control", "no-store"))
        .andExpect(jsonPath("$.data").doesNotExist());
    verify(skills).delete("owner", "skill-1");

    when(skills.importFile(eq("owner"), eq("SKILL.md"), any())).thenReturn(detail);
    MockMultipartFile file =
        new MockMultipartFile(
            "file",
            "SKILL.md",
            MediaType.TEXT_MARKDOWN_VALUE,
            "---\nname: release-notes\ndescription: 发布说明\n---\n正文"
                .getBytes(StandardCharsets.UTF_8));
    mvc.perform(multipart("/api/v1/agent/skills/import").file(file))
        .andExpect(status().isCreated())
        .andExpect(header().string("Cache-Control", "no-store"))
        .andExpect(jsonPath("$.data.id").value("skill-1"));

    MockMultipartFile oversized =
        new MockMultipartFile(
            "file",
            "huge.zip",
            MediaType.APPLICATION_OCTET_STREAM_VALUE,
            new byte
                [com.donts.backend.agent.application.skill.SkillArchiveReader.MAX_UPLOAD_BYTES
                    + 1]);
    mvc.perform(multipart("/api/v1/agent/skills/import").file(oversized))
        .andExpect(status().isContentTooLarge())
        .andExpect(header().string("Cache-Control", "no-store"))
        .andExpect(jsonPath("$.code").value("payload_too_large"));
    verify(skills, never()).importFile(any(), eq("huge.zip"), any());

    AgentSkillUrlInspection inspection =
        new AgentSkillUrlInspection(
            "github_repo",
            "https://github.com/cathrynlavery/diagram-design",
            List.of(
                AgentSkillUrlCandidate.builder()
                    .skillPath("skills/diagram-design")
                    .name("diagram-design")
                    .description("Create branded diagrams")
                    .fileCount(320)
                    .totalBytes(5857477L)
                    .skippedFileCount(0)
                    .alreadyInstalled(false)
                    .conflictWithBuiltIn(false)
                    .build()));
    when(skills.inspectUrl("owner", "cathrynlavery/diagram-design")).thenReturn(inspection);
    mvc.perform(
            post("/api/v1/agent/skills/inspect-url")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"url\":\"cathrynlavery/diagram-design\"}"))
        .andExpect(status().isOk())
        .andExpect(header().string("Cache-Control", "no-store"))
        .andExpect(jsonPath("$.data.sourceType").value("github_repo"))
        .andExpect(jsonPath("$.data.skills[0].name").value("diagram-design"))
        .andExpect(jsonPath("$.data.skills[0].fileCount").value(320));

    when(skills.importUrl("owner", "https://example.com/SKILL.md", null)).thenReturn(detail);
    mvc.perform(
            post("/api/v1/agent/skills/import-url")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"url\":\"https://example.com/SKILL.md\"}"))
        .andExpect(status().isCreated())
        .andExpect(header().string("Cache-Control", "no-store"))
        .andExpect(jsonPath("$.data.id").value("skill-1"));

    when(skills.importUrl(
            "owner", "https://github.com/cathrynlavery/diagram-design", "skills/diagram-design"))
        .thenReturn(detail);
    mvc.perform(
            post("/api/v1/agent/skills/import-url")
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    "{\"url\":\"https://github.com/cathrynlavery/diagram-design\",\"skillPath\":\"skills/diagram-design\"}"))
        .andExpect(status().isCreated())
        .andExpect(header().string("Cache-Control", "no-store"))
        .andExpect(jsonPath("$.data.id").value("skill-1"));

    // 严格 JSON：拒绝显式 null 字段或数组中的 null 元素。
    for (var payload :
        List.of(
            java.util.Map.entry("/api/v1/agent/skills", "{\"skillMd\":\"x\",\"files\":null}"),
            java.util.Map.entry("/api/v1/agent/skills", "{\"skillMd\":\"x\",\"files\":[null]}"),
            java.util.Map.entry(
                "/api/v1/agent/skills",
                "{\"skillMd\":\"x\",\"files\":[{\"path\":null,\"content\":\"y\"}]}"),
            java.util.Map.entry("/api/v1/agent/skills/inspect-url", "{\"url\":null}"),
            java.util.Map.entry(
                "/api/v1/agent/skills/import-url",
                "{\"url\":\"https://example.com\",\"skillPath\":null}"))) {
      mvc.perform(
              post(payload.getKey())
                  .contentType(MediaType.APPLICATION_JSON)
                  .content(payload.getValue()))
          .andExpect(status().isBadRequest())
          .andExpect(jsonPath("$.code").value("invalid_input"));
    }
    mvc.perform(
            patch("/api/v1/agent/skills/skill-1/enabled")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"enabled\":null}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.code").value("invalid_input"));
    mvc.perform(
            put("/api/v1/agent/skills/skill-1")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"baseRevision\":null,\"skillMd\":\"x\"}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.code").value("invalid_input"));
    // PUT 增量契约：拒绝旧 whole-bundle files 字段、显式 null 及数组 null 元素
    for (String badPut :
        List.of(
            "{\"baseRevision\":1,\"skillMd\":\"x\",\"files\":[]}",
            "{\"baseRevision\":1,\"skillMd\":\"x\",\"enabled\":null}",
            "{\"baseRevision\":1,\"skillMd\":\"x\",\"fileUpserts\":null}",
            "{\"baseRevision\":1,\"skillMd\":\"x\",\"fileUpserts\":[null]}",
            "{\"baseRevision\":1,\"skillMd\":\"x\",\"fileUpserts\":[{\"path\":null,\"content\":\"y\"}]}",
            "{\"baseRevision\":1,\"skillMd\":\"x\",\"fileDeletes\":null}",
            "{\"baseRevision\":1,\"skillMd\":\"x\",\"fileDeletes\":[null]}")) {
      mvc.perform(
              put("/api/v1/agent/skills/skill-1")
                  .contentType(MediaType.APPLICATION_JSON)
                  .content(badPut))
          .andExpect(status().isBadRequest())
          .andExpect(jsonPath("$.code").value("invalid_input"));
    }
  }
}
