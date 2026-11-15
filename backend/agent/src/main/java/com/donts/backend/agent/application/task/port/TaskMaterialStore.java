package com.donts.backend.agent.application.task.port;

import com.donts.backend.agent.application.material.dto.MaterialContent;
import com.donts.backend.agent.application.material.dto.MaterialView;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import java.util.List;
import java.util.Optional;

public interface TaskMaterialStore {
  void recordRead(ExecutionLease lease, String material, int offset, int end);

  /** 当前围栏下的冻结材料元数据，不读取其他任务或材料正文。 */
  List<MaterialView> materialViews(ExecutionLease lease);

  Optional<MaterialContent> material(ExecutionLease lease, String documentId);

  MaterialContent saveMaterial(ExecutionLease lease, MaterialContent material);

  MaterialContent materialBlob(ExecutionLease lease, String document, String asset);

  MaterialContent readMaterial(String owner, String taskId, String materialId);
}
