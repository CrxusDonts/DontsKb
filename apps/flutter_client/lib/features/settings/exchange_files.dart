import 'dart:io';
import 'dart:typed_data';

import 'package:file_selector/file_selector.dart';

import 'workspace_exchange.dart';

Future<List<ExchangeFile>> readExchangeFiles(List<XFile> selection) {
  validateExchangeFileNames(selection.map((file) => file.name));
  return _readFiles(selection.map((file) => (name: file.name, file: file)));
}

Future<List<ExchangeFile>> readExchangeDirectory(String path) async {
  final root = Directory(await Directory(path).resolveSymbolicLinks());
  final rootName = root.uri.pathSegments
      .where((part) => part.isNotEmpty)
      .lastOrNull;
  if (rootName == null) throw const FormatException('请选择一个有名称的目录。');
  final directories = [(directory: root, relative: rootName)];
  final entries = <({String name, XFile file})>[];
  var visited = 0;
  while (directories.isNotEmpty) {
    final entry = directories.removeLast();
    await for (final child in entry.directory.list(followLinks: false)) {
      final name = child.uri.pathSegments.where((part) => part.isNotEmpty).last;
      if (name.startsWith('.') || name == '__MACOSX' || child is Link) continue;
      if (++visited > 300) {
        throw const FormatException('目录内容超过 300 项，请选择更小的目录。');
      }
      final relative = '${entry.relative}/$name';
      if (child is Directory) {
        directories.add((directory: child, relative: relative));
      } else if (child is File) {
        if (entries.length >= maxExchangeFiles) {
          throw const FormatException('一次最多导入 100 个文件。');
        }
        entries.add((name: relative, file: XFile(child.path)));
      }
    }
  }
  entries.sort((left, right) => left.name.compareTo(right.name));
  validateExchangeFileNames(
    entries.map((entry) => entry.name),
    directory: true,
  );
  return _readFiles(entries, root: root);
}

Future<List<ExchangeFile>> _readFiles(
  Iterable<({String name, XFile file})> entries, {
  Directory? root,
}) async {
  var total = 0;
  final files = <ExchangeFile>[];
  for (final entry in entries) {
    var file = entry.file;
    if (root != null) {
      final type = await FileSystemEntity.type(file.path, followLinks: false);
      if (type != FileSystemEntityType.file) {
        throw const FormatException('目录中的文件已变化，请重新选择。');
      }
      final canonical = await File(file.path).resolveSymbolicLinks();
      if (!canonical.startsWith('${root.path}${Platform.pathSeparator}')) {
        throw const FormatException('所选文件已移出目录，请重新选择。');
      }
      file = XFile(canonical);
    }
    if (await file.length() > maxExchangeInputBytes - total) {
      throw const FormatException('文件总计不能超过 6 MiB。');
    }
    final bytes = BytesBuilder();
    await for (final chunk in file.openRead()) {
      total += chunk.length;
      if (total > maxExchangeInputBytes) {
        throw const FormatException('文件总计不能超过 6 MiB。');
      }
      bytes.add(chunk);
    }
    files.add(ExchangeFile(entry.name, bytes.takeBytes()));
  }
  return files;
}
