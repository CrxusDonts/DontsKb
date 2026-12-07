package com.donts.backend.blog.interfaces.http.share;

import com.donts.backend.blog.application.dto.PublicMedia;
import com.donts.backend.blog.application.share.DocumentShareService;
import com.donts.backend.blog.application.share.dto.RenderedSharedDocument;
import com.donts.backend.blog.interfaces.http.BlogAssets;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.http.SecurityHttpHeaders;
import com.donts.backend.knowledge.domain.content.editor.model.EditorMediaTypes;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Controller;
import org.springframework.ui.Model;
import org.springframework.web.ErrorResponse;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;

/** 匿名只读文章分享页面与媒体直出控制器（独立于个人博客站点，不泄露私站或用户凭据）。 */
@Controller
@RequiredArgsConstructor
public class PublicShareController {
  private static final String SHARE_VIEW = "blog/share";
  private static final String ERROR_VIEW = "blog/share-error";
  private static final String ROBOTS_HEADER = "X-Robots-Tag";
  private static final String ROBOTS_NOINDEX = "noindex, nofollow";
  private static final String REFERRER_HEADER = "Referrer-Policy";
  private static final String REFERRER_NONE = "no-referrer";

  private final DocumentShareService shares;
  private final BlogAssets assets;

  @GetMapping({
    "/s/{token}",
    "/s/{token}/",
    "/api/v1/public/shares/{token}",
    "/api/v1/public/shares/{token}/"
  })
  public String page(@PathVariable String token, Model model, HttpServletResponse response) {
    applySecurityHeaders(response);
    RenderedSharedDocument article = shares.readPage(token);
    model.addAttribute("blogAssets", assets);
    model.addAttribute("article", article);
    return SHARE_VIEW;
  }

  @GetMapping({"/s/{token}/media/{mediaKey}", "/api/v1/public/shares/{token}/media/{mediaKey}"})
  public void media(
      @PathVariable String token, @PathVariable String mediaKey, HttpServletResponse response)
      throws IOException {
    PublicMedia resolved = shares.readMedia(token, mediaKey);
    byte[] bytes = resolved.bytes();
    boolean inline =
        !resolved.binding().download()
            && EditorMediaTypes.SUPPORTED_IMAGE_MIME_TYPES.contains(resolved.binding().mimeType());
    String contentType =
        inline ? resolved.binding().mimeType() : MediaType.APPLICATION_OCTET_STREAM_VALUE;
    applySecurityHeaders(response);
    response.setContentType(contentType);
    response.setContentLengthLong(bytes.length);
    ContentDisposition.Builder disposition =
        inline ? ContentDisposition.inline() : ContentDisposition.attachment();
    ContentDisposition header =
        disposition.filename(resolved.binding().filename(), StandardCharsets.UTF_8).build();
    response.setHeader(HttpHeaders.CONTENT_DISPOSITION, header.toString());
    response.getOutputStream().write(bytes);
  }

  @ExceptionHandler(BusinessException.class)
  public String handleBusiness(BusinessException error, Model model, HttpServletResponse response) {
    int status = error.getCode().getStatus() == 404 ? 404 : 503;
    return renderError(status, model, response);
  }

  @ExceptionHandler(Exception.class)
  public String handleError(Exception error, Model model, HttpServletResponse response) {
    int status =
        error instanceof ErrorResponse responseError && responseError.getStatusCode().value() == 404
            ? 404
            : 503;
    return renderError(status, model, response);
  }

  private String renderError(int status, Model model, HttpServletResponse response) {
    applySecurityHeaders(response);
    response.setStatus(status);
    model.addAttribute("status", status);
    return ERROR_VIEW;
  }

  private static void applySecurityHeaders(HttpServletResponse response) {
    response.setHeader(HttpHeaders.CACHE_CONTROL, SecurityHttpHeaders.CACHE_CONTROL_NO_STORE);
    response.setHeader(SecurityHttpHeaders.X_CONTENT_TYPE_OPTIONS, SecurityHttpHeaders.NOSNIFF);
    response.setHeader(ROBOTS_HEADER, ROBOTS_NOINDEX);
    response.setHeader(REFERRER_HEADER, REFERRER_NONE);
  }
}
