package com.donts.backend.knowledge.interfaces.http.exchange;

import com.donts.backend.common.dto.ApiResponse;
import com.donts.backend.common.http.SecurityHttpHeaders;
import com.donts.backend.identity.api.CurrentActor;
import com.donts.backend.knowledge.application.exchange.dto.ImportReceipt;
import com.donts.backend.knowledge.application.exchange.workspace.ImportTransactions;
import com.donts.backend.knowledge.application.exchange.workspace.WorkspaceExporter;
import com.donts.backend.knowledge.application.exchange.workspace.WorkspaceImporter;
import com.donts.backend.knowledge.application.exchange.workspace.planning.ImportPlanner;
import com.donts.backend.knowledge.domain.exchange.model.ExchangeLimits;
import com.donts.backend.knowledge.domain.exchange.model.ImportOperation;
import com.donts.backend.knowledge.domain.exchange.model.ImportPlan;
import com.donts.backend.knowledge.domain.exchange.model.SourceFile;
import com.donts.backend.knowledge.interfaces.http.exchange.dto.ExportInput;
import com.donts.backend.knowledge.interfaces.http.exchange.dto.ImportPreview;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

@RestController
@RequestMapping("/api/v1/exchange")
@RequiredArgsConstructor
@ConditionalOnProperty(name = "backend.asset.enabled", havingValue = "true")
public class WorkspaceExchangeController {
  /**
   * 不落业务数据的完整预检。
   */
  private final ImportPlanner planner;

  /**
   * 上传与原子提交的编排。
   */
  private final WorkspaceImporter importer;

  /**
   * 断线后按确切操作读取状态。
   */
  private final ImportTransactions operations;

  /**
   * 显式所选服务器快照的离线ZIP。
   */
  private final WorkspaceExporter exporter;

  /**
   * 服务端可信账号，不接受multipart中的owner。
   */
  private final CurrentActor actor;

  @ModelAttribute
  public void headers(HttpServletResponse response) {
    response.setHeader(HttpHeaders.CACHE_CONTROL, SecurityHttpHeaders.CACHE_CONTROL_NO_STORE);
    response.setHeader(SecurityHttpHeaders.X_CONTENT_TYPE_OPTIONS, SecurityHttpHeaders.NOSNIFF);
  }

  @PostMapping(value = "/imports/preview", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
  public ApiResponse<ImportPreview> preview(@RequestPart("files") List<MultipartFile> files)
      throws IOException {
    actor.requireUserId();
    List<SourceFile> sourceFiles = source(files);
    ImportPlan plan = planner.plan(sourceFiles);
    return ApiResponse.success(
        new ImportPreview(plan.digest(), plan.documents(), plan.assets().size(), plan.warnings()));
  }

  @PostMapping(value = "/imports/confirm", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
  @ResponseStatus(HttpStatus.CREATED)
  public ApiResponse<ImportReceipt> confirm(
      @RequestPart("files") List<MultipartFile> files,
      @RequestParam String digest,
      @RequestParam String operationId)
      throws IOException {
    String ownerId = actor.requireUserId();
    List<SourceFile> sourceFiles = source(files);
    ImportOperation operation = importer.confirm(ownerId, sourceFiles, digest, operationId);
    ImportReceipt receipt = ImportReceipt.from(operation);
    return ApiResponse.success(receipt);
  }

  @GetMapping("/imports/{operationId}")
  public ApiResponse<ImportReceipt> operation(@PathVariable String operationId) {
    ExchangeLimits.uuid(operationId);
    ImportOperation operation = operations.get(actor.requireUserId(), operationId);
    ImportReceipt receipt = ImportReceipt.from(operation);
    return ApiResponse.success(receipt);
  }

  @PostMapping("/exports")
  public void export(@RequestBody ExportInput input, HttpServletResponse response)
      throws IOException {
    if (input == null || input.includeDescendants() == null) {
      throw ExchangeLimits.invalid();
    }
    byte[] archive =
        exporter.export(actor.requireUserId(), input.documentIds(), input.includeDescendants());
    response.setContentType("application/zip");
    response.setHeader(
        HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"dontskb-export.zip\"");
    response.setContentLengthLong(archive.length);
    response.getOutputStream().write(archive);
  }

  private List<SourceFile> source(List<MultipartFile> files) throws IOException {
    if (files == null || files.isEmpty() || files.size() > 100) {
      throw ExchangeLimits.invalid();
    }
    long total = 0;
    List<SourceFile> result = new ArrayList<>();
    for (MultipartFile file : files) {
      if (file == null) {
        throw ExchangeLimits.invalid();
      }
      total += file.getSize();
      if (total > ExchangeLimits.INPUT_BYTES) {
        throw ExchangeLimits.tooLarge();
      }
      result.add(new SourceFile(file.getOriginalFilename(), file.getBytes()));
    }
    return result;
  }
}
