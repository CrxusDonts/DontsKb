import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.message.Msg;
import io.agentscope.core.message.MsgRole;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.model.GenerateOptions;
import io.agentscope.core.model.ToolSchema;
import io.agentscope.core.tool.Toolkit;
import io.agentscope.extensions.model.gemini.GeminiChatModel;
import io.agentscope.harness.agent.tool.FilesystemTool;
import io.agentscope.harness.agent.tool.ShellExecuteTool;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.Set;

/** Probe the pinned SDK schemas and Gemini transport without registering an executable sandbox. */
class GeminiStrategyProbe {
  public static void main(String[] args) throws Exception {
    Path fixture = Path.of(args[1]);
    var options = GenerateOptions.builder().maxTokens(Integer.parseInt(args[2])).build();
    var model =
        GeminiChatModel.builder()
            .apiKey("isolated-strategy-fixture")
            .baseUrl(args[0])
            .modelName("gemini-test")
            .streamEnabled(true)
            .defaultOptions(options)
            .build();
    var toolkit = new Toolkit();
    toolkit.registerTool(new FilesystemTool(null));
    toolkit.registerTool(new ShellExecuteTool(null));
    var names = Set.of("write_file", "edit_file", "execute");
    List<ToolSchema> schemas =
        toolkit.getToolSchemas().stream()
            .filter(schema -> names.contains(schema.getName()))
            .toList();
    if (schemas.size() != names.size()) {
      throw new IllegalStateException("Expected all three SDK tool schemas");
    }
    var goal =
        Msg.builder().role(MsgRole.USER).textContent(Files.readString(fixture.resolve("goal.txt"))).build();
    for (String strategy : List.of("direct", "skeleton", "scripted")) {
      var instruction =
          Msg.builder()
              .role(MsgRole.SYSTEM)
              .textContent(Files.readString(fixture.resolve(strategy + ".txt")))
              .build();
      var result =
          model.stream(List.of(instruction, goal), schemas, options)
              .collectList()
              .block(Duration.ofSeconds(30));
      if (result == null
          || result.stream().noneMatch(response -> "STOP".equals(response.getFinishReason()))) {
        throw new IllegalStateException("Strategy stream did not finish: " + strategy);
      }
      var calls =
          result.stream()
              .flatMap(response -> response.getContent().stream())
              .filter(ToolUseBlock.class::isInstance)
              .map(ToolUseBlock.class::cast)
              .map(call -> Map.of("name", call.getName(), "args", call.getInput()))
              .toList();
      Files.writeString(fixture.resolve(strategy + "-returned.json"), JsonUtils.toJson(calls));
    }
  }
}
