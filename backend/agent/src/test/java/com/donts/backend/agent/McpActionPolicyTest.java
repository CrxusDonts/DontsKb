package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.donts.backend.agent.domain.mcp.model.ExternalReceipt;
import com.donts.backend.agent.domain.mcp.service.McpActionPolicy;
import com.donts.backend.common.error.BusinessException;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;

class McpActionPolicyTest {
  @Test
  void modelCannotSupplyOperationIdentityOrCredentials() {
    for (String field : List.of("operationId", "inputHash", "password", "authorization"))
      assertThatThrownBy(() -> McpActionPolicy.arguments(Map.of(field, "value")))
          .isInstanceOf(BusinessException.class);
    assertThatThrownBy(
            () -> McpActionPolicy.arguments(Map.of("payload", Map.of("apiKey", "private"))))
        .isInstanceOf(BusinessException.class);
    assertThatCode(
            () ->
                McpActionPolicy.arguments(
                    Map.of("resourceId", "note-1", "baseRevision", 3, "text", "新正文")))
        .doesNotThrowAnyException();
  }

  @Test
  void authoritativeReceiptMustMatchTheExactApprovedOperationAndResource() {
    String operation = UUID.randomUUID().toString(), hash = "a".repeat(64);
    var receipt = new ExternalReceipt(operation, "applied", hash, "note-1", 4L, "b".repeat(64));
    assertThatCode(() -> McpActionPolicy.receipt(receipt, operation, hash, "note-1", 3))
        .doesNotThrowAnyException();
    assertThatThrownBy(
            () -> McpActionPolicy.receipt(receipt, UUID.randomUUID().toString(), hash, "note-1", 3))
        .isInstanceOf(BusinessException.class);
    assertThatThrownBy(
            () -> McpActionPolicy.receipt(receipt, operation, "c".repeat(64), "note-1", 3))
        .isInstanceOf(BusinessException.class);
    assertThatThrownBy(() -> McpActionPolicy.receipt(receipt, operation, hash, "other", 3))
        .isInstanceOf(BusinessException.class);
    assertThatThrownBy(() -> McpActionPolicy.receipt(receipt, operation, hash, "note-1", 5))
        .isInstanceOf(BusinessException.class);
  }
}
