import com.donts.backend.agent.application.approval.port.ApprovalStore;
import com.donts.backend.agent.application.memory.port.PersonalMemoryStore;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.domain.memory.service.PersonalMemoryPolicy;
import com.donts.backend.agent.infrastructure.engine.checkpoint.ApprovalResumption;
import com.donts.backend.agent.infrastructure.engine.memory.PersonalMemoryModel;
import com.donts.backend.agent.infrastructure.engine.model.StatelessResponsesModel;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.infrastructure.engine.TaskExecutionMiddleware;
import io.agentscope.core.ReActAgent;
import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.core.tool.*;
import com.donts.backend.common.json.JsonUtils;
import com.sun.net.httpserver.HttpServer;
import io.agentscope.core.message.*;
import io.agentscope.core.model.*;
import io.agentscope.core.state.*;
import io.agentscope.extensions.model.openaiofficial.OpenAIResponsesChatModel;
import java.lang.reflect.Proxy;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;
import reactor.core.publisher.*;
import reactor.core.scheduler.Schedulers;

/** Deterministic diagnostics only. No real provider, credential, database or sandbox. */
public class UsageAuditProbe {
  static void check(boolean value, String label) {
    if (!value) throw new AssertionError(label);
    System.out.println("CONFIRMED " + label);
  }
  static String event(String type, Map<String, Object> data) {
    var all = new LinkedHashMap<String,Object>(data);
    all.put("type", type); all.put("sequence_number", 1);
    return "event: " + type + "\ndata: " + JsonUtils.toJson(all) + "\n\n";
  }
  static Model fixed(java.util.function.Function<List<Msg>,Flux<ChatResponse>> action) {
    return new Model() {
      public String getModelName() { return "audit-local"; }
      public Flux<ChatResponse> stream(List<Msg> messages, List<ToolSchema> tools, GenerateOptions options) { return action.apply(messages); }
    };
  }
  @SuppressWarnings("unchecked")
  static <T> T port(Class<T> type, java.lang.reflect.InvocationHandler handler) {
    return (T) Proxy.newProxyInstance(type.getClassLoader(), new Class<?>[]{type}, handler);
  }
  static void gatedStream(boolean summary) throws Exception {
    String type = summary ? "response.reasoning_summary_text.delta" : "response.reasoning_text.delta";
    var sent = new CountDownLatch(1); var next = new CountDownLatch(1); var finish = new CountDownLatch(1);
    var first = new CountDownLatch(1); var answer = new CountDownLatch(1); var completed = new CountDownLatch(1);
    var failure = new AtomicReference<Throwable>(); var received = new CopyOnWriteArrayList<ChatResponse>();
    var server = HttpServer.create(new InetSocketAddress("127.0.0.1",0),0);
    server.createContext("/", exchange -> {
      exchange.getRequestBody().readAllBytes();
      exchange.getResponseHeaders().add("Content-Type", "text/event-stream");
      exchange.sendResponseHeaders(200,0);
      try (var out = exchange.getResponseBody()) {
        String index = summary ? "summary_index" : "content_index";
        out.write(event(type, Map.of("delta","first","item_id","rs_1","output_index",0,index,0)).getBytes(StandardCharsets.UTF_8));
        out.flush(); sent.countDown();
        if (!next.await(8,TimeUnit.SECONDS)) return;
        out.write(event("response.output_text.delta", Map.of("delta","answer","item_id","msg_1","output_index",1,"content_index",0)).getBytes(StandardCharsets.UTF_8));
        out.flush();
        if (!finish.await(8,TimeUnit.SECONDS)) return;
        out.write(event("response.completed",Map.of("response",Map.of("id","resp_local","object","response","created_at",1,"status","completed","model","audit-local","output",List.of(Map.of("type","reasoning","id","rs_1","summary",List.of(),"encrypted_content","opaque-local"))))).getBytes(StandardCharsets.UTF_8));
        out.flush();
      } catch (InterruptedException error) { Thread.currentThread().interrupt(); }
      finally { exchange.close(); }
    });
    server.start();
    Model nativeModel = OpenAIResponsesChatModel.builder().apiKey("synthetic-local-only").baseUrl("http://127.0.0.1:"+server.getAddress().getPort()+"/v1").modelName("audit-local").stream(true).build();
    var subscription = new StatelessResponsesModel(nativeModel).stream(List.of(new UserMessage("user","local probe")),List.of(),null)
      .subscribeOn(Schedulers.boundedElastic()).subscribe(r -> {
        received.add(r);
        for (var b:r.getContent()) {
          if (b instanceof ThinkingBlock t && "first".equals(t.getThinking())) first.countDown();
          if (b instanceof TextBlock t && "answer".equals(t.getText())) answer.countDown();
        }
      }, e -> { failure.set(e); completed.countDown(); }, completed::countDown);
    try {
      check(sent.await(5,TimeUnit.SECONDS),type+" upstream flushed first event");
      boolean visible = first.await(summary?3:1,TimeUnit.SECONDS);
      check(visible==summary,type+" preterminal thinking="+visible);
      next.countDown();
      check(answer.await(3,TimeUnit.SECONDS),type+" answer arrived before terminal");
      check(completed.getCount()==1,type+" stream remains open");
      finish.countDown();
      check(completed.await(3,TimeUnit.SECONDS) && failure.get()==null,type+" completed successfully");
      check(first.getCount()==0,type+" thinking eventually present");
      check(received.stream().flatMap(r->r.getContent().stream()).filter(ThinkingBlock.class::isInstance).map(ThinkingBlock.class::cast).anyMatch(t->t.getMetadata()!=null && "opaque-local".equals(t.getMetadata().get("openai.reasoning.encrypted_content"))),type+" encrypted reasoning retained");
    } finally { next.countDown();finish.countDown();subscription.dispose();server.stop(0); }
  }
  static void summaryRejected() {
    var called=new AtomicBoolean();
    var options=GenerateOptions.builder().additionalBodyParam("reasoning.summary","auto").build();
    Throwable error=null;
    try { new StatelessResponsesModel(fixed(m->{called.set(true);return Flux.empty();})).stream(List.of(),List.of(),options).blockLast(Duration.ofSeconds(2)); }
    catch(RuntimeException failure) {error=failure;}
    check(error!=null && !called.get(),"application rejects documented reasoning.summary before delegate");
  }
  static void bufferedTools() {
    var sink=Sinks.many().unicast().<ChatResponse>onBackpressureBuffer();
    var received=new ArrayList<ChatResponse>();
    var sub=new StatelessResponsesModel(fixed(m->sink.asFlux())).stream(List.of(),List.of(),null).subscribe(received::add);
    var call=ToolUseBlock.builder().id("call_local").name("search_documents").content("{\"q\":\"local\"}").input(Map.of()).build();
    sink.tryEmitNext(ChatResponse.builder().content(List.of(call)).build());
    check(received.stream().flatMap(r->r.getContent().stream()).noneMatch(ToolUseBlock.class::isInstance),"application hides tool argument fragment before completed");
    sink.tryEmitNext(ChatResponse.builder().content(List.of()).finishReason("completed").build());
    check(received.stream().flatMap(r->r.getContent().stream()).filter(ToolUseBlock.class::isInstance).count()==1,"application releases tool only at completed");
    sub.dispose();
  }
  static void memoryTruncation() {
    var text=new StringBuilder();
    for(int i=0;i<11;i++) {
      String memory=PersonalMemoryPolicy.content("条\n".repeat(200)+(i==10?"LAST_VALID_MEMORY":"end"));
      text.append("- ").append(memory).append('\n');
    }
    var captured=new AtomicReference<List<Msg>>();
    var memories=port(PersonalMemoryStore.class,(p,m,a)->m.getName().equals("context")?text.toString():null);
    new PersonalMemoryModel(fixed(m->{captured.set(m);return Flux.empty();}),memories,"owner").stream(List.of(new UserMessage("user","hello")),List.of(),null).blockLast(Duration.ofSeconds(3));
    check(text.toString().contains("LAST_VALID_MEMORY") && captured.get().stream().noneMatch(m->m.getTextContent().contains("LAST_VALID_MEMORY")),"11 legal multiline memories silently lose last valid memory");
  }
  static void pendingRecovery() {
    var store=new InMemoryAgentStateStore();
    var call=ToolUseBlock.builder().id("pending_read").name("search_documents").input(Map.of()).state(ToolCallState.PENDING).build();
    var saved=AgentState.builder().userId("owner").sessionId("run").context(List.of(new AssistantMessage("DontsKb",call))).build();
    store.save("owner","run","agent_state",saved);
    var approvals=port(ApprovalStore.class,(p,m,a)->m.getName().equals("resolutions")?List.of():null);
    var lease=ExecutionLease.builder().ownerId("owner").runId("run").goalRevision(1).build();
    boolean conflict=false;
    try {new ApprovalResumption(approvals).input(lease,store,List.of(new UserMessage("user","continue")));}
    catch(BusinessException error){conflict=true;}
    check(conflict,"PENDING unexecuted read checkpoint rejected as external-receipt conflict");
  }
  static void budgetCheckpoint() {
    var store=new InMemoryAgentStateStore();
    var executions=new AtomicInteger();
    var tasks=port(TaskStore.class,(p,m,a)->{
      if(m.getName().equals("reserveTool")) throw new BusinessException(ErrorCode.AGENT_BUDGET_EXHAUSTED);
      return null;
    });
    var lease=ExecutionLease.builder().ownerId("owner").runId("budget-run").goalRevision(1).kind("agent").build();
    var toolkit=new Toolkit();
    toolkit.registerTool(new ToolBase(ToolBase.builder().name("search_knowledge").description("local probe").readOnly(true).inputSchema(Map.of("type","object","properties",Map.of()))) {
      public Mono<ToolResultBlock> callAsync(ToolCallParam p) {executions.incrementAndGet();return Mono.just(ToolResultBlock.text("ok"));}
    });
    var call=ToolUseBlock.builder().id("before_dispatch").name("search_knowledge").input(Map.of()).content("{}").build();
    var model=fixed(m->Flux.just(ChatResponse.builder().content(List.of(call)).finishReason("tool_calls").build()));
    var scheduler=Schedulers.newBoundedElastic(1,10,"audit-budget");
    try(var agent=ReActAgent.builder().name("DontsKb").model(model).toolkit(toolkit).stateStore(store).middleware(new TaskExecutionMiddleware(tasks,lease,()->true,scheduler)).build()) {
      boolean failed=false;
      try {agent.streamEvents("test",RuntimeContext.builder().userId("owner").sessionId("budget-run").build()).blockLast(Duration.ofSeconds(5));}
      catch(RuntimeException failure){failed=true;}
      check(failed && executions.get()==0,"real core budget failure occurs before tool dispatch");
      var saved=store.get("owner","budget-run","agent_state",AgentState.class).orElseThrow();
      var pending=io.agentscope.core.util.MessageUtils.extractPendingToolCalls(saved.getContext(),"DontsKb");
      check(pending.size()==1 && pending.getFirst().getState()==ToolCallState.PENDING,"real core saves PENDING checkpoint after middleware budget failure");
      var approvals=port(ApprovalStore.class,(p,m,a)->m.getName().equals("resolutions")?List.of():null);
      boolean conflict=false;
      try{new ApprovalResumption(approvals).input(lease,store,List.of(new UserMessage("user","continue")));}
      catch(BusinessException failure){conflict=true;}
      check(conflict,"actual saved budget checkpoint fails application resume");
    } finally {scheduler.dispose();}
  }
  public static void main(String[] args) throws Exception {
    gatedStream(true);gatedStream(false);summaryRejected();bufferedTools();memoryTruncation();pendingRecovery();budgetCheckpoint();
    System.out.println("AUDIT PROBES COMPLETE (diagnostic reproduction, not repaired behavior)");
    Schedulers.shutdownNow();
  }
}
