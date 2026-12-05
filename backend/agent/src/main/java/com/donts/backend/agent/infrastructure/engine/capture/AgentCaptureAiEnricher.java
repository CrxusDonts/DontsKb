package com.donts.backend.agent.infrastructure.engine.capture;

import com.donts.backend.agent.application.capture.CaptureEnrichmentParser;
import com.donts.backend.agent.application.model.port.ModelCredentials;
import com.donts.backend.agent.application.model.port.ModelProfileStore;
import com.donts.backend.agent.application.serviceconfig.port.ToolServiceConnections;
import com.donts.backend.agent.application.tavily.port.TavilyGateway;
import com.donts.backend.agent.infrastructure.engine.capture.CaptureModelRunner.ModelResolution;
import com.donts.backend.agent.infrastructure.engine.capture.CaptureModelRunner.RunOutcome;
import com.donts.backend.agent.infrastructure.engine.capture.CaptureWebLookup.ActiveLookup;
import com.donts.backend.agent.infrastructure.engine.observability.AgentTracer;
import com.donts.backend.agent.infrastructure.serviceconfig.ToolServiceOutboundProxyResolver;
import com.donts.backend.capture.api.CaptureAiEnricher;
import java.time.Duration;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

/**
 * 基于用户默认个人模型的收集卡片后台 AI 静默理解编排实现。
 *
 * <p>对外保持 {@link CaptureAiEnricher} SPI 契约以及独立超时、回退与脱敏策略，内部将提示词与结果解析、
 * 模型解析与回退调用、可选 Tavily 联网检索拆分为独立协作者。
 */
@Component
public class AgentCaptureAiEnricher implements CaptureAiEnricher {
  /**
   * 纯 Java 卡片上下文校验、提示词组装与结构化输出解析校验器。
   */
  private final CaptureEnrichmentParser parser;

  /**
   * 账号默认模型解析、凭据解密、超时控制与多策略降级运行器。
   */
  private final CaptureModelRunner modelRunner;

  /**
   * 账号 Tavily 联网检索连接解析与只读工具集适配器。
   */
  private final CaptureWebLookup webLookup;

  /**
   * 构造后台收集卡片 AI 理解编排器，并装配内部解析、联网、追踪与模型运行协作者。
   *
   * @param modelProfiles 账号模型目录与版本配置读取端口
   * @param credentials 模型凭据解密端口
   * @param toolServicesProvider 账号工具服务连接读取端口（可选）
   * @param tavilyGatewayProvider Tavily 网关端口（可选）
   * @param tracer Langfuse 追踪门面
   */
  @Autowired
  public AgentCaptureAiEnricher(
      ModelProfileStore modelProfiles,
      ModelCredentials credentials,
      ObjectProvider<ToolServiceConnections> toolServicesProvider,
      ObjectProvider<TavilyGateway> tavilyGatewayProvider,
      AgentTracer tracer) {
    this.parser = new CaptureEnrichmentParser();
    this.webLookup = new CaptureWebLookup(toolServicesProvider, tavilyGatewayProvider);
    this.modelRunner =
        new CaptureModelRunner(
            modelProfiles,
            credentials,
            this.parser,
            this.webLookup,
            owner ->
                ToolServiceOutboundProxyResolver.resolveFrom(
                    toolServicesProvider.getIfAvailable(), owner, false),
            tracer);
  }

  @Override
  public EnrichmentResult enrich(EnrichmentRequest request) {
    // 1. 校验可信归属与有效素材；无文本上下文且无图片样本时静默跳过，不触发模型或凭据访问。
    if (request == null || isBlank(request.ownerId())) {
      return EnrichmentResult.skipped();
    }
    boolean hasImages = !request.images().isEmpty();
    SummaryBasis textBasis = request.textBasis();
    boolean hasText = textBasis != null;
    ActiveLookup activeLookup = webLookup.resolve(request.ownerId()).orElse(null);
    boolean canLookupSource = activeLookup != null && !isBlank(request.sourceUrl());
    if (!hasImages && !hasText && !canLookupSource) {
      return EnrichmentResult.insufficientMaterial();
    }

    // 2. 解析账号当前默认启用模型与凭据；未配置/停用/纯图禁用视觉时跳过，凭据异常返回受控错误码。
    ModelResolution resolution =
        modelRunner.resolveModel(
            request.ownerId(), request.captureId(), hasImages, hasText || canLookupSource);
    ModelResolution.Ready readyModel;
    switch (resolution) {
      case ModelResolution.Skipped ignored -> {
        return EnrichmentResult.skipped();
      }
      case ModelResolution.Failed failed -> {
        return EnrichmentResult.failed(failed.errorCode());
      }
      case ModelResolution.Ready ready -> readyModel = ready;
    }

    // 在共享总截止时间内执行模型调用，最终结果只归因于成功尝试实际收到的材料。
    RunOutcome outcome =
        modelRunner.execute(request, readyModel, hasText, activeLookup, totalDeadline());
    return switch (outcome) {
      case RunOutcome.Completed completed -> parseGroundedOutput(completed, textBasis);
      case RunOutcome.InsufficientMaterial ignored -> EnrichmentResult.insufficientMaterial();
      case RunOutcome.Failed failed -> EnrichmentResult.failed(failed.errorCode());
    };
  }

  private EnrichmentResult parseGroundedOutput(RunOutcome.Completed completed, SummaryBasis basis) {
    if (completed.receivedWebContent()) {
      basis = SummaryBasis.WEB_LOOKUP;
    } else if (basis == null && completed.usedImages()) {
      basis = SummaryBasis.IMAGE;
    }
    if (basis == null) {
      return EnrichmentResult.insufficientMaterial();
    }
    return parser.parseAndValidate(
        completed.rawOutput(), completed.usedImages(), completed.modelName(), basis);
  }

  Duration totalDeadline() {
    return CaptureModelRunner.TOTAL_DEADLINE;
  }

  private static boolean isBlank(String value) {
    return value == null || value.isBlank();
  }
}
