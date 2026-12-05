package com.donts.backend.agent.application.content;

import com.donts.backend.agent.application.content.artifact.dto.ArtifactIssueCode;
import com.donts.backend.agent.application.content.artifact.dto.ArtifactKind;
import com.donts.backend.agent.application.content.artifact.dto.ArtifactSourceException;
import com.donts.backend.agent.application.content.artifact.dto.ValidatedSource;
import com.donts.backend.agent.application.content.artifact.port.ActiveRenderSession;
import com.donts.backend.agent.application.content.artifact.port.ArtifactRenderer;
import com.donts.backend.agent.application.content.artifact.port.ArtifactSources;
import com.donts.backend.agent.application.sandbox.port.SandboxFiles;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.api.draft.DraftIssue;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.CodeBlockNode;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CancellationException;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

/**
 * 校验文档直写或局部编辑引入的代码块：Mermaid 经 E2B 渲染校验（语法错硬拒绝、E2B 未配置或临时不可用软降级告警），
 * 受控富块（{@code dontskb-*}）委托 {@link RichBlockValidator} 同步校验。
 */
@Component
@RequiredArgsConstructor
public class DocumentBlockValidator {
  /** 错误码：Mermaid 语法解析失败。 */
  static final String CODE_MERMAID_PARSE_FAILED = "MERMAID_PARSE_FAILED";

  /** 告警码：E2B 临时不可用导致 Mermaid 未校验放行。 */
  static final String WARN_MERMAID_E2B_UNAVAILABLE = "mermaid_unverified_e2b_unavailable";

  /** 告警码：账号未配置 E2B 导致 Mermaid 未校验放行。 */
  static final String WARN_MERMAID_E2B_NOT_CONFIGURED = "mermaid_unverified_e2b_not_configured";

  /** 作品源码格式校验器。 */
  private final ArtifactSources artifactSources;

  /** E2B 固定离线渲染器（优先复用当前活跃健康沙箱）。 */
  private final ArtifactRenderer artifactRenderer;

  /**
   * 递归校验节点树中全部代码块（Mermaid 与受控富块）。
   *
   * @param lease 当前运行租约
   * @param root 待校验节点根
   * @param sandbox 可选沙箱句柄
   * @param warnings 累积的非阻断告警集合
   */
  public void validateIntroducedCodeBlocks(
      RunLease lease, EditorNode root, SandboxFiles sandbox, Set<String> warnings) {
    if (root == null) {
      return;
    }
    if (root instanceof CodeBlockNode codeBlock) {
      String lang =
          codeBlock.attributes() == null ? null : codeBlock.attributes().language().value();
      String code = extractCodeText(codeBlock);
      if ("mermaid".equalsIgnoreCase(lang)) {
        validateMermaidBlock(lease, code, sandbox, warnings);
      } else {
        RichBlockValidator.ValidationError richError = RichBlockValidator.validate(lang, code);
        if (richError != null) {
          throw new AuthoringRejection(
              RichBlockValidator.CODE_INVALID_RICH_BLOCK,
              richError.message(),
              null,
              Map.of("block", richError.block(), "location", richError.location()),
              List.copyOf(warnings));
        }
      }
      return;
    }
    for (EditorNode child : root.children()) {
      validateIntroducedCodeBlocks(lease, child, sandbox, warnings);
    }
  }

  private void validateMermaidBlock(
      RunLease lease, String source, SandboxFiles sandbox, Set<String> warnings) {
    ValidatedSource validated;
    try {
      validated = artifactSources.validate(ArtifactKind.MERMAID, source, false);
    } catch (ArtifactSourceException invalid) {
      throw AuthoringRejection.fromArtifactIssue(invalid);
    }
    if (!artifactRenderer.isConfigured(lease)) {
      warnings.add(WARN_MERMAID_E2B_NOT_CONFIGURED);
      return;
    }
    ActiveRenderSession activeSession = sandbox == null ? null : sandbox.activeRenderSession();
    try {
      artifactRenderer.renderOutcome(lease, ArtifactKind.MERMAID, validated, activeSession);
    } catch (ArtifactSourceException failed) {
      DraftIssue issue = failed.getIssue();
      ArtifactIssueCode code = ArtifactIssueCode.findByCode(issue.code()).orElse(null);
      if (code != null && code.isEnvironment()) {
        warnings.add(WARN_MERMAID_E2B_UNAVAILABLE);
        return;
      }
      String reportedCode =
          code == ArtifactIssueCode.MERMAID_PARSE_FAILED ? CODE_MERMAID_PARSE_FAILED : issue.code();
      Map<String, Object> details = AuthoringRejection.extractIssueDetails(issue);
      throw new AuthoringRejection(
          reportedCode, buildMermaidErrorMessage(issue), null, details, List.copyOf(warnings));
    } catch (CancellationException cancelled) {
      throw cancelled;
    } catch (BusinessException business) {
      if (business.getCode() == ErrorCode.UNAUTHENTICATED
          || business.getCode() == ErrorCode.AGENT_LEASE_LOST
          || business.getCode() == ErrorCode.AGENT_BUDGET_EXHAUSTED) {
        throw business;
      }
      warnings.add(WARN_MERMAID_E2B_UNAVAILABLE);
    } catch (RuntimeException transientFailure) {
      warnings.add(WARN_MERMAID_E2B_UNAVAILABLE);
    }
  }

  private static String buildMermaidErrorMessage(DraftIssue issue) {
    StringBuilder msg = new StringBuilder("Mermaid 语法校验失败");
    if (issue.path() != null && !issue.path().isBlank()) {
      msg.append("（").append(issue.path()).append("）");
    }
    if (issue.message() != null && !issue.message().isBlank()) {
      msg.append("：").append(issue.message());
    }
    return msg.toString();
  }

  private static String extractCodeText(CodeBlockNode codeBlock) {
    StringBuilder sb = new StringBuilder();
    for (EditorNode child : codeBlock.children()) {
      if (child.text() != null) {
        sb.append(child.text());
      }
    }
    return sb.toString();
  }
}
