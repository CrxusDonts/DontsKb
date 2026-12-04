package com.donts.backend.http;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.asyncDispatch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.request;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.donts.backend.agent.application.conversation.ConversationCompactionService;
import com.donts.backend.agent.application.conversation.ConversationMessageService;
import com.donts.backend.agent.application.conversation.dto.CompactConversationCommand;
import com.donts.backend.agent.application.conversation.dto.ConversationCompactionView;
import com.donts.backend.agent.application.task.AgentService;
import com.donts.backend.agent.interfaces.http.conversation.AgentController;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import java.time.Instant;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.http.converter.json.JacksonJsonHttpMessageConverter;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

class ConversationCompactionHttpContractTest {
  final AgentService agent = mock(AgentService.class);
  final ConversationMessageService messages = mock(ConversationMessageService.class);
  final ConversationCompactionService compactions = mock(ConversationCompactionService.class);
  final MockMvc mvc =
      MockMvcBuilders.standaloneSetup(new AgentController(agent, messages, compactions))
          .setMessageConverters(new JacksonJsonHttpMessageConverter(JsonUtils.sharedMapper()))
          .setControllerAdvice(new ApiErrors(), new RequestBodyLimit())
          .build();

  @Test
  void compactEndpointReturns201WithNoStoreHeaderAndWrappedCompactionView() throws Exception {
    String conversationId = UUID.randomUUID().toString();
    String opId = UUID.randomUUID().toString();
    ConversationCompactionView view =
        ConversationCompactionView.builder()
            .id(UUID.randomUUID().toString())
            .conversationId(conversationId)
            .messageId(UUID.randomUUID().toString())
            .anchorTaskId(UUID.randomUUID().toString())
            .compactedTurns(4)
            .sourceChars(12_000)
            .summaryChars(860)
            .instruction("保留架构与接口决策")
            .summary("## 交接摘要\n已锁定核心接口。")
            .createdAt(Instant.parse("2026-12-04T12:00:00Z"))
            .sequence(18L)
            .build();
    when(compactions.compact(eq(conversationId), any()))
        .thenReturn(CompletableFuture.completedFuture(view));

    MvcResult asyncResult =
        mvc.perform(
                post("/api/v1/agent/conversations/" + conversationId + "/compactions")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"operationId\":\"" + opId + "\",\"instruction\":\"保留架构与接口决策\"}"))
            .andExpect(request().asyncStarted())
            .andReturn();

    mvc.perform(asyncDispatch(asyncResult))
        .andExpect(status().isCreated())
        .andExpect(header().string("Cache-Control", "no-store"))
        .andExpect(jsonPath("$.code").value("success"))
        .andExpect(jsonPath("$.data.id").value(view.id()))
        .andExpect(jsonPath("$.data.conversationId").value(conversationId))
        .andExpect(jsonPath("$.data.messageId").value(view.messageId()))
        .andExpect(jsonPath("$.data.compactedTurns").value(4))
        .andExpect(jsonPath("$.data.instruction").value("保留架构与接口决策"))
        .andExpect(jsonPath("$.data.sequence").value(18));

    verify(compactions).compact(conversationId, new CompactConversationCommand(opId, "保留架构与接口决策"));
  }

  @Test
  void compactEndpointMapsAsyncConflictAndRejectsUnknownBodyFields() throws Exception {
    String conversationId = UUID.randomUUID().toString();
    String opId = UUID.randomUUID().toString();
    when(compactions.compact(eq(conversationId), any()))
        .thenReturn(
            CompletableFuture.failedFuture(new BusinessException(ErrorCode.OPERATION_CONFLICT)));

    MvcResult asyncResult =
        mvc.perform(
                post("/api/v1/agent/conversations/" + conversationId + "/compactions")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"operationId\":\"" + opId + "\"}"))
            .andExpect(request().asyncStarted())
            .andReturn();

    mvc.perform(asyncDispatch(asyncResult))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.code").value("operation_conflict"))
        .andExpect(jsonPath("$.data").doesNotExist());

    mvc.perform(
            post("/api/v1/agent/conversations/" + UUID.randomUUID() + "/compactions")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"operationId\":\"" + opId + "\",\"extra\":1}"))
        .andExpect(status().isBadRequest());
    verifyNoInteractions(agent, messages);
  }
}
