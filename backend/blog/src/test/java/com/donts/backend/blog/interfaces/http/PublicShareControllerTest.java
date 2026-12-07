package com.donts.backend.blog.interfaces.http;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.donts.backend.blog.application.dto.PublicMedia;
import com.donts.backend.blog.application.share.DocumentShareService;
import com.donts.backend.blog.application.share.dto.RenderedSharedDocument;
import com.donts.backend.blog.domain.model.Heading;
import com.donts.backend.blog.domain.model.MediaBinding;
import com.donts.backend.blog.domain.model.MediaRole;
import com.donts.backend.blog.interfaces.http.share.PublicShareController;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.http.SecurityHttpHeaders;
import java.time.Instant;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.context.support.GenericApplicationContext;
import org.springframework.http.HttpHeaders;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.ui.ExtendedModelMap;
import org.thymeleaf.context.Context;
import org.thymeleaf.spring6.SpringTemplateEngine;
import org.thymeleaf.spring6.templateresolver.SpringResourceTemplateResolver;

class PublicShareControllerTest {
  private static final String TOKEN = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmno_0";

  @Test
  void pageSetsSecurityHeadersAndRendersCleanShareTemplate() {
    DocumentShareService service = mock(DocumentShareService.class);
    RenderedSharedDocument doc =
        new RenderedSharedDocument(
            "<unsafe> 分享标题",
            "<p>正文内容</p>",
            List.of(new Heading("sec-1", "章节一", 2)),
            3,
            Instant.parse("2026-12-07T08:00:00Z"));
    when(service.readPage(TOKEN)).thenReturn(doc);

    PublicShareController controller = new PublicShareController(service, new BlogAssets());
    ExtendedModelMap model = new ExtendedModelMap();
    MockHttpServletResponse response = new MockHttpServletResponse();

    String view = controller.page(TOKEN, model, response);
    assertThat(view).isEqualTo("blog/share");
    assertThat(response.getHeader(HttpHeaders.CACHE_CONTROL))
        .isEqualTo(SecurityHttpHeaders.CACHE_CONTROL_NO_STORE);
    assertThat(response.getHeader(SecurityHttpHeaders.X_CONTENT_TYPE_OPTIONS))
        .isEqualTo(SecurityHttpHeaders.NOSNIFF);
    assertThat(response.getHeader("X-Robots-Tag")).isEqualTo("noindex, nofollow");
    assertThat(response.getHeader("Referrer-Policy")).isEqualTo("no-referrer");

    SpringTemplateEngine engine = templateEngine();
    Context ctx = new Context();
    ctx.setVariables(model);
    String html = engine.process(view, ctx);
    assertThat(html)
        .contains(
            "&lt;unsafe&gt; 分享标题",
            "<p>正文内容</p>",
            "noindex,nofollow",
            "name=\"referrer\" content=\"no-referrer\"",
            "data-cfasync=\"false\"",
            "/blog-assets/assets/blog.js")
        .doesNotContain("<unsafe>", "/blog/", "/login");
  }

  @Test
  void mediaSetsSecurityHeadersAndErrorTemplatesContainNoBlogLinks() throws Exception {
    DocumentShareService service = mock(DocumentShareService.class);
    String mediaKey = "a".repeat(32);
    MediaBinding binding =
        MediaBinding.of(
            mediaKey, "asset-1", "img.png", "image/png", 3L, false, false, MediaRole.IMAGE);
    when(service.readMedia(TOKEN, mediaKey))
        .thenReturn(new PublicMedia(binding, new byte[] {1, 2, 3}));

    PublicShareController controller = new PublicShareController(service, new BlogAssets());
    MockHttpServletResponse mediaResponse = new MockHttpServletResponse();
    controller.media(TOKEN, mediaKey, mediaResponse);
    assertThat(mediaResponse.getStatus()).isEqualTo(200);
    assertThat(mediaResponse.getContentAsByteArray()).containsExactly(1, 2, 3);
    assertThat(mediaResponse.getHeader(HttpHeaders.CACHE_CONTROL))
        .isEqualTo(SecurityHttpHeaders.CACHE_CONTROL_NO_STORE);
    assertThat(mediaResponse.getHeader("X-Robots-Tag")).isEqualTo("noindex, nofollow");
    assertThat(mediaResponse.getHeader("Referrer-Policy")).isEqualTo("no-referrer");

    ExtendedModelMap errorModel404 = new ExtendedModelMap();
    MockHttpServletResponse errorResponse = new MockHttpServletResponse();
    String view404 =
        controller.handleBusiness(
            new BusinessException(ErrorCode.NOT_FOUND), errorModel404, errorResponse);
    assertThat(view404).isEqualTo("blog/share-error");
    assertThat(errorResponse.getStatus()).isEqualTo(404);
    assertThat(errorResponse.getHeader("X-Robots-Tag")).isEqualTo("noindex, nofollow");
    assertThat(errorResponse.getHeader("Referrer-Policy")).isEqualTo("no-referrer");

    SpringTemplateEngine engine = templateEngine();
    Context ctx404 = new Context();
    ctx404.setVariables(errorModel404);
    String html404 = engine.process(view404, ctx404);
    assertThat(html404)
        .contains("分享链接无效或已过期", "404", "noindex, nofollow", "no-referrer")
        .doesNotContain("/blog/", "返回站点");

    ExtendedModelMap errorModel503 = new ExtendedModelMap();
    MockHttpServletResponse unavailableResponse = new MockHttpServletResponse();
    String view503 =
        controller.handleBusiness(
            new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE),
            errorModel503,
            unavailableResponse);
    assertThat(view503).isEqualTo("blog/share-error");
    assertThat(unavailableResponse.getStatus()).isEqualTo(503);
    Context ctx503 = new Context();
    ctx503.setVariables(errorModel503);
    String html503 = engine.process(view503, ctx503);
    assertThat(html503).contains("分享页暂时不可用", "503", "重新加载").doesNotContain("/blog/");
  }

  private static SpringTemplateEngine templateEngine() {
    GenericApplicationContext app = new GenericApplicationContext();
    app.registerBean("blogAssets", BlogAssets.class);
    app.refresh();
    SpringResourceTemplateResolver resolver = new SpringResourceTemplateResolver();
    resolver.setApplicationContext(app);
    resolver.setPrefix("classpath:/templates/");
    resolver.setSuffix(".html");
    SpringTemplateEngine engine = new SpringTemplateEngine();
    engine.setTemplateResolver(resolver);
    return engine;
  }
}
