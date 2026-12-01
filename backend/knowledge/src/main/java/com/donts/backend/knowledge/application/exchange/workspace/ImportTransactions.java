package com.donts.backend.knowledge.application.exchange.workspace;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.application.exchange.batch.KnowledgeImportService;
import com.donts.backend.knowledge.application.exchange.dto.ImportDocument;
import com.donts.backend.knowledge.application.exchange.dto.ImportReservation;
import com.donts.backend.knowledge.domain.exchange.model.ImportOperation;
import com.donts.backend.knowledge.domain.exchange.model.ImportOperation.ImportedDocument;
import com.donts.backend.knowledge.domain.exchange.model.ImportPlan;
import com.donts.backend.knowledge.domain.exchange.model.ImportState;
import com.donts.backend.knowledge.domain.exchange.repository.ImportRepository;
import java.time.Clock;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 事务边界与远程上传显式分开，绝不持有数据库事务等待S3。
 */
@Service
@RequiredArgsConstructor
public class ImportTransactions {
  /**
   * 同账号互斥及持久化操作状态。
   */
  private final ImportRepository operations;

  /**
   * 完整新页面的原子写入。
   */
  private final KnowledgeImportService imports;

  /**
   * 登记真实操作时刻。
   */
  private final Clock clock;

  @Transactional
  public ImportReservation reserve(String owner, String id, ImportPlan plan) {
    lock(owner);
    Optional<ImportOperation> existing = operations.find(owner, id);
    if (existing.isPresent()) {
      ImportOperation operation = existing.get();
      if (!operation.digest().equals(plan.digest())) {
        throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
      }
      if (operation.state() != ImportState.COMPLETED) {
        throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
      }
      return new ImportReservation(false, operation);
    }
    ImportOperation operation =
        ImportOperation.start(id, plan.digest(), plan.warnings(), clock.instant());
    operations.insert(owner, operation);
    return new ImportReservation(true, operation);
  }

  @Transactional
  public void progress(String owner, String id, List<String> uploaded, boolean failed) {
    lock(owner);
    ImportOperation current = get(owner, id);
    ImportOperation updated = failed ? current.fail(uploaded) : current.progress(uploaded);
    operations.update(owner, updated);
  }

  @Transactional
  public ImportOperation complete(
      String owner, String id, ImportPlan plan, List<ImportDocument> input, List<String> uploaded) {
    lock(owner);
    ImportOperation current = get(owner, id);
    if (!current.digest().equals(plan.digest())) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    List<ImportedDocument> documents = new ArrayList<>();
    for (ImportPlan.PlannedDocument page : plan.documents()) {
      documents.add(new ImportedDocument(page.id(), page.path(), page.title()));
    }
    ImportOperation receipt = current.complete(uploaded, documents);
    // 页面、首个历史、树、标签与完成回执同事务提交；任一失败都回滚页面集合。
    imports.create(owner, input);
    operations.update(owner, receipt);
    return receipt;
  }

  public ImportOperation get(String owner, String id) {
    return operations.find(owner, id).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
  }

  private void lock(String owner) {
    if (!operations.lockOwner(owner)) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
  }
}
