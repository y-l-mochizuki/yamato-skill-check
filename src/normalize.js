import path from "node:path";
import { readInputFile, writeOutputFileAtomically } from "./utils/file.js";
import { assertAsciiPrintable, COLON, formatTsv, parseTsv } from "./utils/tsv.js";

const MAX_COLUMNS = 5;
const MAX_VALUES_PER_CELL = 10;
const MAX_CELL_LENGTH = 10_000;

/**
 * 1行分の各セルを検証し、コロン区切りで分割した値配列の一覧を返す。
 *
 * @param {string[]} row 1行分のセル配列
 * @param {number} rowNumber 1始まりの行番号
 * @param {number} expectedColumnCount 先頭行から確定した列数
 * @returns {string[][]} 列ごとの値配列
 */
const parseAndValidateRow = (row, rowNumber, expectedColumnCount) => {
  if (row.length !== expectedColumnCount) {
    throw new Error(
      `${rowNumber}行目: 列数が一致しません（期待: ${expectedColumnCount}列、実際: ${row.length}列）。`,
    );
  }

  /** @type {string[][]} */
  const cellValueLists = [];

  // 各セルの文字数・文字種・コロン区切りの値数を検証して分割する
  for (let colIndex = 0; colIndex < row.length; colIndex += 1) {
    const cell = row[colIndex];
    const columnNumber = colIndex + 1;

    if (cell.length > MAX_CELL_LENGTH) {
      throw new Error(
        `${rowNumber}行目 ${columnNumber}列目: セルの文字数が上限（${MAX_CELL_LENGTH}文字）を超えています。`,
      );
    }

    assertAsciiPrintable(cell, rowNumber, columnNumber);

    const values = cell.split(COLON);
    if (values.length > MAX_VALUES_PER_CELL) {
      throw new Error(
        `${rowNumber}行目 ${columnNumber}列目: セル内の値数が上限（${MAX_VALUES_PER_CELL}個）を超えています。`,
      );
    }

    cellValueLists.push(values);
  }

  return cellValueLists;
};

/**
 * 列ごとの値配列から直積（すべての組み合わせ）を生成する。
 * 左側の列から順に展開することで、左側の列を優先した出力順を保つ。
 *
 * @param {string[][]} cellValueLists 列ごとの値配列
 * @returns {string[][]} 展開後の行配列
 */
const buildCartesianProduct = (cellValueLists) => {
  /** @type {string[][]} */
  let combinations = [[]];

  // 左の列から1列ずつ組み合わせを拡張し、右の列ほど速く切り替わる順序で直積を作る
  for (const values of cellValueLists) {
    /** @type {string[][]} */
    const nextCombinations = [];

    for (const prefix of combinations) {
      for (const value of values) {
        nextCombinations.push([...prefix, value]);
      }
    }

    combinations = nextCombinations;
  }

  return combinations;
};

/**
 * TSVの全行を検証し、1セル1値になるように第一正規化する。
 *
 * @param {string[][]} rows 解析済みのTSV行配列
 * @returns {string[][]} 第一正規化後の行配列
 */
const normalizeRows = (rows) => {
  if (rows.length === 0) {
    return [];
  }

  const expectedColumnCount = rows[0].length;
  if (expectedColumnCount > MAX_COLUMNS) {
    throw new Error(`1行目: 列数が上限（${MAX_COLUMNS}列）を超えています。`);
  }

  /** @type {string[][][]} */
  const validatedRows = [];

  // 後半行の制約違反で無駄な直積展開が走らないよう、まず全行の検証とセル分割を完了させる
  for (let rowIndex = 0; rowIndex < rows.length; rowIndex += 1) {
    const rowNumber = rowIndex + 1;
    validatedRows.push(parseAndValidateRow(rows[rowIndex], rowNumber, expectedColumnCount));
  }

  /** @type {string[][]} */
  const normalizedRows = [];

  // 入力行の順序を維持したまま、検証済みの各行を直積展開する
  for (const cellValueLists of validatedRows) {
    const expandedRows = buildCartesianProduct(cellValueLists);

    for (const expandedRow of expandedRows) {
      normalizedRows.push(expandedRow);
    }
  }

  return normalizedRows;
};

/**
 * 第一正規化CLIのエントリポイント。
 * 入力ファイルを検証・変換した後にのみ出力ファイルを更新する。
 *
 * @returns {void}
 */
const main = () => {
  const inputPath = path.join(process.cwd(), "input", "normalize", "input.tsv");
  const outputPath = path.join(process.cwd(), "output", "normalize", "output.tsv");

  try {
    const inputContent = readInputFile(inputPath);
    const rows = parseTsv(inputContent);
    const normalizedRows = normalizeRows(rows);
    const outputContent = formatTsv(normalizedRows);
    writeOutputFileAtomically(outputPath, outputContent);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`エラー: ${message}\n`);
    process.exitCode = 1;
  }
};

main();
