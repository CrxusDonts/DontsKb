package com.donts.backend.agent.infrastructure.content.render;

import com.donts.backend.agent.application.content.artifact.dto.*;
import com.donts.backend.common.json.JsonUtils;
import com.microsoft.playwright.*;
import com.microsoft.playwright.options.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * 仅容器入口；没有Spring、数据库、密钥或接受任意JS的接口。
 */
public final class RenderWorker {
  /**
   * 固定渲染协议字段。
   */
  private static final String OUTPUT_ERROR = "error";

  private RenderWorker() {}

  public static void main(String[] ignored) throws IOException {
    byte[] input = System.in.readNBytes(20 * 1024 * 1024 + 1);
    Map<String, Object> result;
    try {
      if (input.length > 20 * 1024 * 1024) {
        throw new IllegalArgumentException();
      }
      Map<?, ?> request = JsonUtils.fromJson(new String(input, StandardCharsets.UTF_8), Map.class);
      result = render(request);
    } catch (ArtifactSourceException invalid) {
      result = Map.of(OUTPUT_ERROR, invalid.getIssue().code());
    } catch (RuntimeException invalid) {
      result = Map.of(OUTPUT_ERROR, "RENDER_CONTENT_FAILED");
    }
    System.out.print(JsonUtils.toJson(result));
  }

  private static Map<String, Object> render(Map<?, ?> request) {
    String kind = (String) request.get("kind");
    if (!Set.of("mermaid", "drawio").contains(kind)) {
      throw new IllegalArgumentException();
    }
    try (Playwright playwright = runtime()) {
      BrowserType.LaunchOptions launch =
          new BrowserType.LaunchOptions()
              .setHeadless(true)
              .setChromiumSandbox(true)
              .setTimeout(15000);
      try (Browser browser = browser(playwright, launch)) {
        Browser.NewContextOptions options =
            new Browser.NewContextOptions()
                .setOffline(true)
                .setServiceWorkers(ServiceWorkerPolicy.BLOCK)
                .setAcceptDownloads(false)
                .setViewportSize(1600, 1200)
                .setDeviceScaleFactor(1);
        try (BrowserContext context = browser.newContext(options)) {
          context.setDefaultTimeout(15000);
          AtomicBoolean network = new AtomicBoolean();
          context.route(
              "**/*",
              route -> {
                network.set(true);
                route.abort();
              });
          Page page = context.newPage();
          page.setContent(
              "<!doctype html><html><head><style>body{margin:0;font-family:Arial,'Noto Sans CJK SC',sans-serif}#output{display:inline-block;padding:8px}</style></head><body><div id='output'></div></body></html>");
          List<Map<String, Object>> pages = new ArrayList<>();
          if (kind.equals("mermaid")) {
            load(page, "mermaid-11.17.2.min.js");
            page.evaluate(
                """
       () => mermaid.initialize({startOnLoad:false,securityLevel:'strict',htmlLabels:false,maxTextSize:50000,maxEdges:500,flowchart:{htmlLabels:false},secure:['secure','securityLevel','startOnLoad','maxTextSize','maxEdges','htmlLabels','flowchart','themeCSS']})
       """);
            Map<?, ?> parsed =
                (Map<?, ?>)
                    page.evaluate(
                        """
              async source => {try {await mermaid.parse(source);return {ok:true};}catch(error){const loc=error?.hash?.loc;return {ok:false,line:Number.isInteger(loc?.first_line)?Math.max(1,Math.min(50000,loc.first_line)):1,column:Number.isInteger(loc?.first_column)?Math.max(0,Math.min(50000,loc.first_column)):0};}}
              """,
                        request.get("source"));
            if (!Boolean.TRUE.equals(parsed.get("ok"))) {
              return Map.of(
                  OUTPUT_ERROR,
                  "MERMAID_PARSE_FAILED",
                  "line",
                  parsed.get("line"),
                  "column",
                  parsed.get("column"));
            }
            page.evaluate(
                """
              async source => {const result=await mermaid.render('dontskb_fixed_diagram',source);document.querySelector('#output').innerHTML=result.svg;await document.fonts.ready;}
              """,
                request.get("source"));
            pages.add(capture(page, "Mermaid"));
          } else {
            page.evaluate(
                "() => {window.isLocalStorage=false;window.mxLoadStylesheets=false;window.mxLoadResources=false;window.getUrlParam=()=>null;}");
            load(page, "app.min.js");
            load(page, "stencils.min.js");
            load(page, "shapes.min.js");
            page.evaluate(
                "() => {mxObjectCodec.allowEval=false;mxGraphView.prototype.allowEval=false;mxStencilRegistry.allowEval=false;}");
            for (Object item : (List<?>) request.get("pages")) {
              Map<?, ?> source = (Map<?, ?>) item;
              page.evaluate(
                  """
       xml => {const doc=mxUtils.parseXml(xml);if(doc.getElementsByTagName('parsererror').length)throw Error('xml');
       for(const cell of doc.getElementsByTagName('mxCell')){const style=cell.getAttribute('style')||'';for(const entry of style.split(';'))if(entry.startsWith('shape=')){const name=entry.slice(6);if(name&&!mxCellRenderer.defaultShapes[name]&&!mxStencilRegistry.getStencil(name))throw Error('unsupported shape');}}
       const host=document.createElement('div');document.body.appendChild(host);const graph=new Graph(host);graph.setEnabled(false);new mxCodec(doc).decode(doc.documentElement,graph.getModel());graph.view.validate();const svg=graph.getSvg('#ffffff',1,8);document.querySelector('#output').replaceChildren(svg);graph.destroy();host.remove();}
       """,
                  source.get("xml"));
              page.evaluate("() => document.fonts.ready");
              pages.add(capture(page, (String) source.get("name")));
            }
          }
          if (network.get()) {
            throw RenderLimits.failure("DIAGRAM_EXTERNAL_RESOURCE_FORBIDDEN", "作品尝试加载离线资源。");
          }
          return Map.of("pages", pages);
        }
      }
    }
  }

  private static Playwright runtime() {
    try {
      return Playwright.create();
    } catch (RuntimeException unavailable) {
      throw RenderLimits.failure("RENDERER_UNAVAILABLE", "固定浏览器驱动未就绪。");
    }
  }

  private static Browser browser(Playwright playwright, BrowserType.LaunchOptions launch) {
    try {
      return playwright.chromium().launch(launch);
    } catch (RuntimeException unavailable) {
      throw RenderLimits.failure("RENDERER_UNAVAILABLE", "浏览器沙箱启动失败。");
    }
  }

  private static void load(Page page, String file) {
    try (InputStream input =
        RenderWorker.class.getResourceAsStream("/agent-renderer/vendor/" + file)) {
      if (input == null) {
        throw new IOException();
      }
      String content = new String(input.readAllBytes(), StandardCharsets.UTF_8);
      Page.AddScriptTagOptions options = new Page.AddScriptTagOptions().setContent(content);
      page.addScriptTag(options);
    } catch (IOException missing) {
      throw new IllegalStateException("Frozen renderer missing", missing);
    }
  }

  private static Map<String, Object> capture(Page page, String name) {
    Locator output = page.locator("#output");
    BoundingBox bounds = output.boundingBox();
    if (bounds == null
        || bounds.width < 1
        || bounds.height < 1
        || bounds.width > 4096
        || bounds.height > 4096
        || bounds.width * bounds.height > 16000000) {
      throw RenderLimits.failure("RENDER_CONTENT_FAILED", "图形尺寸超过预算。");
    }
    Locator.ScreenshotOptions options =
        new Locator.ScreenshotOptions().setType(ScreenshotType.PNG).setTimeout(10000);
    byte[] png = output.screenshot(options);
    RenderLimits.check(png);
    return Map.of("name", name, "png", Base64.getEncoder().encodeToString(png));
  }
}
