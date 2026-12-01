package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.donts.backend.agent.domain.mcp.model.ExternalReceipt;
import com.donts.backend.agent.domain.mcp.model.McpToolResult;
import com.donts.backend.agent.domain.mcp.service.McpActionPolicy;
import com.donts.backend.common.error.BusinessException;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;

class McpActionPolicyTest {
  @Test
  void standardToolParametersDoNotNeedAProductContract() {
    assertThatCode(
            () -> McpActionPolicy.arguments(Map.of("owner", "org", "repo", "test", "title", "事项")))
        .doesNotThrowAnyException();
    assertThatCode(() -> McpActionPolicy.arguments(Map.of())).doesNotThrowAnyException();
    assertThatThrownBy(
            () -> McpActionPolicy.arguments(Map.of("payload", Map.of("apiKey", "private"))))
        .isInstanceOf(BusinessException.class);
  }

  @Test
  void authoritativeReceiptMustMatchTheExactApprovedOperationAndConnection() {
    String operation = UUID.randomUUID().toString(), hash = "a".repeat(64);
    var result = new McpToolResult(List.of("created"), List.of(), Map.of("id", 123));
    var receipt =
        ExternalReceipt.builder()
            .operationId(operation)
            .status("applied")
            .inputHash(hash)
            .targetId("connection")
            .revision(0L)
            .resultHash("b".repeat(64))
            .result(result)
            .build();
    assertThatCode(() -> McpActionPolicy.receipt(receipt, operation, hash, "connection"))
        .doesNotThrowAnyException();
    assertThatThrownBy(
            () ->
                McpActionPolicy.receipt(receipt, UUID.randomUUID().toString(), hash, "connection"))
        .isInstanceOf(BusinessException.class);
    assertThatThrownBy(
            () -> McpActionPolicy.receipt(receipt, operation, "c".repeat(64), "connection"))
        .isInstanceOf(BusinessException.class);
    assertThatThrownBy(() -> McpActionPolicy.receipt(receipt, operation, hash, "other"))
        .isInstanceOf(BusinessException.class);
  }
}
