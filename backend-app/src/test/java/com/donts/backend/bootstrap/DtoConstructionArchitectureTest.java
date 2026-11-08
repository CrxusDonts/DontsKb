package com.donts.backend.bootstrap;

import static org.assertj.core.api.Assertions.assertThat;

import com.tngtech.archunit.core.domain.JavaClass;
import com.tngtech.archunit.core.domain.JavaConstructorCall;
import com.tngtech.archunit.core.importer.ClassFileImporter;
import com.tngtech.archunit.core.importer.ImportOption;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.Test;

/** 长参数数据对象在生产调用侧使用命名构造，防止位置参数重新堆积。 */
class DtoConstructionArchitectureTest {
  @Test
  void longDataTransfersAndSnapshotsAreConstructedByTheirBuilders() {
    List<String> violations = new ArrayList<>();
    for (JavaClass origin :
        new ClassFileImporter()
            .withImportOption(ImportOption.Predefined.DO_NOT_INCLUDE_TESTS)
            .importPackages("com.donts.backend")) {
      for (JavaConstructorCall call : origin.getConstructorCallsFromSelf()) {
        JavaClass target = call.getTargetOwner();
        if (!target.isRecord() || call.getTarget().getRawParameterTypes().size() < 6) continue;
        boolean data =
            target.getPackageName().contains(".dto")
                || target.getPackageName().contains(".api")
                || target.getSimpleName().endsWith("Snapshot")
                || (target.getPackageName().contains(".persistence")
                    && target.getSimpleName().endsWith("Row"));
        boolean canonicalDelegation = origin.getName().equals(target.getName());
        boolean builder =
            origin.getName().equals(target.getName() + "$" + target.getSimpleName() + "Builder");
        if (data && !canonicalDelegation && !builder) violations.add(call.getDescription());
      }
    }
    assertThat(violations).as("长参数DTO/快照应通过命名Builder构造").isEmpty();
  }
}
