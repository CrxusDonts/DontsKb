import { Catch, type ArgumentsHost, type ExceptionFilter } from '@nestjs/common';

import { AssetTooLargeError, InvalidAssetContentError, UnsupportedAssetTypeError } from '../../../assets/domain/asset';
import {
  ImportArchiveInvalidError,
  ImportFilesRequiredError,
  ImportLimitExceededError,
} from '../../application/workspace-import-parser';
import { ImportAssetUploadFailedError, ImportCommitFailedError } from '../../application/workspace-import-service';

type ImportHttpError =
  | ImportArchiveInvalidError
  | ImportLimitExceededError
  | ImportCommitFailedError
  | ImportAssetUploadFailedError
  | ImportFilesRequiredError
  | AssetTooLargeError
  | InvalidAssetContentError
  | UnsupportedAssetTypeError;

@Catch(
  ImportArchiveInvalidError,
  ImportLimitExceededError,
  ImportCommitFailedError,
  ImportAssetUploadFailedError,
  ImportFilesRequiredError,
  AssetTooLargeError,
  InvalidAssetContentError,
  UnsupportedAssetTypeError,
)
export class ImportProblemDetailsFilter implements ExceptionFilter<ImportHttpError> {
  catch(exception: ImportHttpError, host: ArgumentsHost): void {
    if (exception instanceof ImportFilesRequiredError)
      return this.respond(
        host,
        400,
        'import-files-required',
        '请选择导入文件',
        'IMPORT_FILES_REQUIRED',
        exception.message,
      );
    if (exception instanceof ImportLimitExceededError)
      return this.respond(host, 413, 'import-too-large', '导入内容超限', 'IMPORT_TOO_LARGE', exception.message);
    if (exception instanceof AssetTooLargeError)
      return this.respond(
        host,
        413,
        'import-too-large',
        '导入附件超限',
        'IMPORT_TOO_LARGE',
        '附件超过 20 MiB 单文件上限。',
      );
    if (exception instanceof UnsupportedAssetTypeError)
      return this.respond(
        host,
        415,
        'import-media-type',
        '不支持的附件格式',
        'IMPORT_MEDIA_TYPE_UNSUPPORTED',
        `附件格式不受支持：${exception.mimeType || '未知格式'}。`,
      );
    if (exception instanceof ImportCommitFailedError)
      return this.respond(host, 500, 'import-commit-failed', '导入提交失败', 'IMPORT_COMMIT_FAILED', exception.message);
    if (exception instanceof ImportAssetUploadFailedError)
      return this.respond(
        host,
        500,
        'import-asset-upload-failed',
        '导入附件失败',
        'IMPORT_ASSET_UPLOAD_FAILED',
        exception.message,
      );
    if (exception instanceof InvalidAssetContentError)
      return this.respond(
        host,
        422,
        'import-invalid',
        '附件内容无效',
        'IMPORT_INVALID',
        '附件内容与声明格式不匹配，或包含不允许的内容。',
      );
    return this.respond(host, 422, 'import-invalid', '导入内容无效', 'IMPORT_INVALID', exception.message);
  }

  private respond(
    host: ArgumentsHost,
    status: number,
    slug: string,
    title: string,
    code: string,
    detail: string,
  ): void {
    host
      .switchToHttp()
      .getResponse<{
        status(value: number): { type(value: string): { json(body: object): void } };
      }>()
      .status(status)
      .type('application/problem+json')
      .json({
        type: `https://dontskb.local/problems/${slug}`,
        title,
        status,
        code,
        detail,
      });
  }
}
