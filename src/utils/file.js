import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

/**
 * Node.js のシステムエラー（codeプロパティを持つError）かどうかを判定する。
 *
 * @param {unknown} error 判定対象の値
 * @returns {error is NodeJS.ErrnoException}
 */
const isNodeError = (error) => {
  return error instanceof Error && "code" in error;
};

/**
 * 例外発生時の後始末として一時ファイルを削除する。
 * 削除自体に失敗しても元のエラーを隠さないよう、ここでの例外は無視する。
 *
 * @param {string} filePath 削除対象のファイルパス
 * @returns {void}
 */
const removeFileQuietly = (filePath) => {
  try {
    fs.unlinkSync(filePath);
  } catch {
    // 削除自体に失敗しても元のエラーを隠さないよう無視する
  }
};

/**
 * 入力ファイルをUTF-8文字列として読み込む。
 * ファイルが存在しない場合や読み込めない場合は、理由が分かるエラーを投げる。
 *
 * @param {string} inputPath 読み込む入力ファイルのパス
 * @returns {string} ファイル内容
 */
export const readInputFile = (inputPath) => {
  try {
    return fs.readFileSync(inputPath, "utf8");
  } catch (error) {
    if (isNodeError(error) && error.code === "ENOENT") {
      throw new Error(`入力ファイルが存在しません: ${inputPath}`);
    }
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`入力ファイルの読み込みに失敗しました (${inputPath}): ${detail}`);
  }
};

/**
 * 出力ファイルに対応する出力ディレクトリが存在することを確認する。
 * ディレクトリが存在しない場合、またはディレクトリでない場合はエラーを投げる。
 *
 * @param {string} outputPath 書き出し先のファイルパス
 * @returns {void}
 */
const ensureOutputDirectoryExists = (outputPath) => {
  const outputDir = path.dirname(outputPath);

  let stats;
  try {
    stats = fs.statSync(outputDir);
  } catch (error) {
    if (isNodeError(error) && error.code === "ENOENT") {
      throw new Error(`出力ディレクトリが存在しません: ${outputDir}`);
    }
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`出力ディレクトリの確認に失敗しました (${outputDir}): ${detail}`);
  }

  if (!stats.isDirectory()) {
    throw new Error(`出力先がディレクトリではありません: ${outputDir}`);
  }
};

/**
 * 出力内容を同じディレクトリ内の一時ファイルへ書き出してから目的のファイルへ置き換える。
 * 書き込み途中の障害で既存の出力ファイルが破損したり不完全なファイルが残るのを防ぐため、
 * 一時ファイル経由のrenameを行う（ADR-003）。
 *
 * @param {string} outputPath 書き出し先のファイルパス
 * @param {string} content 書き出す文字列
 * @returns {void}
 */
export const writeOutputFileAtomically = (outputPath, content) => {
  ensureOutputDirectoryExists(outputPath);

  const outputDir = path.dirname(outputPath);
  const fileName = path.basename(outputPath);
  const uniqueSuffix = `${process.pid}.${crypto.randomBytes(6).toString("hex")}`;
  const tempPath = path.join(outputDir, `.${fileName}.tmp.${uniqueSuffix}`);

  // 一時ファイルを排他作成（wx）した直後に所有フラグを立て、書き込み途中やrename失敗でも確実に閉じて削除する
  let tempCreated = false;
  try {
    const fd = fs.openSync(tempPath, "wx");
    tempCreated = true;
    try {
      fs.writeFileSync(fd, content, "utf8");
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(tempPath, outputPath);
  } catch (error) {
    if (tempCreated) {
      removeFileQuietly(tempPath);
    }
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`出力ファイルの書き込みに失敗しました (${outputPath}): ${detail}`);
  }
};
