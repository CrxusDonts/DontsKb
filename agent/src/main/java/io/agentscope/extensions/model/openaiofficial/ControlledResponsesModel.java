package io.agentscope.extensions.model.openaiofficial;

import com.openai.client.OpenAIClient;
import io.agentscope.core.model.GenerateOptions;

/**
 * 仅桥接固定 2.0.4 的包级客户端注入点，不覆盖第三方类或实现协议。升级时必须重新核对，见 ADR 0014。
 */
public final class ControlledResponsesModel extends OpenAIResponsesChatModel {
  public ControlledResponsesModel(OpenAIClient client, GenerateOptions options) {
    super(client, options, options.getApiKey(), options.getBaseUrl(), null, null, null);
    setContextWindowSize(-1);
    applyNativeStructuredOutputDefaults();
  }
}
