package com.donts.backend.bootstrap;

import static org.assertj.core.api.Assertions.assertThat;

import com.sun.source.tree.CompilationUnitTree;
import com.sun.source.tree.ExpressionTree;
import com.sun.source.tree.MemberSelectTree;
import com.sun.source.tree.MethodInvocationTree;
import com.sun.source.tree.NewClassTree;
import com.sun.source.tree.ParenthesizedTree;
import com.sun.source.util.JavacTask;
import com.sun.source.util.TreeScanner;
import com.sun.source.util.Trees;
import java.io.IOException;
import java.net.URI;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.stream.Stream;
import javax.tools.JavaCompiler;
import javax.tools.JavaFileObject;
import javax.tools.SimpleJavaFileObject;
import javax.tools.StandardJavaFileManager;
import javax.tools.ToolProvider;
import org.junit.jupiter.api.Test;

/**
 * 构造与执行分别表达，防止长 Builder 再次嵌入其他调用参数。
 */
class ProductionExpressionStyleTest {
  @Test
  void productionCallsReceiveNamedBuildersOrBuiltObjects() throws IOException {
    Path root = repositoryRoot();
    List<Path> sources = new ArrayList<>();
    try (Stream<Path> modules = Files.list(root)) {
      for (Path module : modules.filter(Files::isDirectory).toList()) {
        Path sourceRoot = module.resolve("src/main/java");
        if (!Files.isDirectory(sourceRoot)) {
          continue;
        }
        try (Stream<Path> files = Files.walk(sourceRoot)) {
          sources.addAll(files.filter(file -> file.toString().endsWith(".java")).toList());
        }
      }
    }
    assertThat(sources).isNotEmpty();
    JavaCompiler compiler = ToolProvider.getSystemJavaCompiler();
    assertThat(compiler).as("源码规范检查需要项目要求的 JDK 25").isNotNull();
    try (StandardJavaFileManager files = compiler.getStandardFileManager(null, null, null)) {
      Iterable<? extends JavaFileObject> units = files.getJavaFileObjectsFromPaths(sources);
      assertThat(inlineBuilderArguments(compiler, files, units))
          .as("先用具名局部变量构造请求，再传给业务、存储、SDK或集合操作")
          .isEmpty();
    }
  }

  @Test
  void guardRejectsNestedConstructionAndAllowsIndependentOrDeferredMapping() throws IOException {
    String invalid =
        """
        class Example {
          void execute() {
            search("owner", Query.builder().limit(10).build());
            new Envelope(Query.builder().build());
            client.httpClientBuilder(HttpClient.newBuilder().version(HTTP_2));
          }
        }
        """;
    String valid =
        """
        class Example {
          Object execute() {
            Query query = Query.builder().limit(10).build();
            Object result = search("owner", query);
            return result;
          }
          Object projection() {
            return items.stream().map(item -> View.builder().id(item.id()).build()).toList();
          }
          Object factory() {
            return View.builder().id("id").build();
          }
        }
        """;
    JavaCompiler compiler = ToolProvider.getSystemJavaCompiler();
    try (StandardJavaFileManager files = compiler.getStandardFileManager(null, null, null)) {
      List<String> violations =
          inlineBuilderArguments(compiler, files, List.of(new MemorySource(invalid)));
      assertThat(violations).hasSize(3);
      assertThat(inlineBuilderArguments(compiler, files, List.of(new MemorySource(valid))))
          .isEmpty();
    }
  }

  private static Path repositoryRoot() {
    Path root = Path.of("").toAbsolutePath();
    while (root != null && !Files.isRegularFile(root.resolve("agent/pom.xml"))) {
      root = root.getParent();
    }
    assertThat(root).as("应从当前仓库读取生产源码").isNotNull();
    return root;
  }

  private static List<String> inlineBuilderArguments(
      JavaCompiler compiler,
      StandardJavaFileManager files,
      Iterable<? extends JavaFileObject> sources)
      throws IOException {
    JavacTask task =
        (JavacTask)
            compiler.getTask(
                null, files, null, List.of("-proc:none", "--release", "25"), null, sources);
    Trees trees = Trees.instance(task);
    List<String> violations = new ArrayList<>();
    for (CompilationUnitTree unit : task.parse()) {
      new TreeScanner<Void, Void>() {
        @Override
        public Void visitMethodInvocation(MethodInvocationTree call, Void ignored) {
          inspect(call.getArguments());
          return super.visitMethodInvocation(call, ignored);
        }

        @Override
        public Void visitNewClass(NewClassTree creation, Void ignored) {
          inspect(creation.getArguments());
          return super.visitNewClass(creation, ignored);
        }

        private void inspect(List<? extends ExpressionTree> arguments) {
          for (ExpressionTree argument : arguments) {
            if (isBuilderExpression(argument)) {
              long position = trees.getSourcePositions().getStartPosition(unit, argument);
              long line = unit.getLineMap().getLineNumber(position);
              violations.add(unit.getSourceFile().getName() + ":" + line);
            }
          }
        }
      }.scan(unit, null);
    }
    return violations;
  }

  private static boolean isBuilderExpression(ExpressionTree expression) {
    ExpressionTree cursor = expression;
    while (cursor instanceof ParenthesizedTree parentheses) {
      cursor = parentheses.getExpression();
    }
    while (cursor instanceof MethodInvocationTree call
        && call.getMethodSelect() instanceof MemberSelectTree member) {
      String method = member.getIdentifier().toString();
      if (method.equals("builder") || method.equals("newBuilder") || method.equals("build")) {
        return true;
      }
      cursor = member.getExpression();
    }
    return false;
  }

  private static final class MemorySource extends SimpleJavaFileObject {
    /**
     * 仅供语法反例使用的内存源码，不解析类型、不运行处理器或生成文件。
     */
    private final String source;

    private MemorySource(String source) {
      super(URI.create("string:///Example.java"), Kind.SOURCE);
      this.source = source;
    }

    @Override
    public CharSequence getCharContent(boolean ignoreEncodingErrors) {
      return source;
    }
  }
}
