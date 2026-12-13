import path from "node:path";
import { readInputFile, writeOutputFileAtomically } from "./utils/file.js";
import { assertAsciiPrintable, COLON, formatTsv, parseTsv } from "./utils/tsv.js";

const EXPECTED_COLUMNS = 2;
const MAX_ROWS = 1_000;
const MAX_VALUES_PER_KEY = 10;
const MAX_CELL_LENGTH = 100;

/**
 * 逆変換の1セル分の入力制約（文字数・ASCII印字可能文字・コロン禁止）を検証する。
 *
 * @param {string} cell 検証対象のセル文字列
 * @param {number} rowNumber 1始まりの行番号
 * @param {number} columnNumber 1始まりの列番号
 * @returns {void}
 */
const validateCell = (cell, rowNumber, columnNumber) => {
  if (cell.length > MAX_CELL_LENGTH) {
    throw new Error(
      `${rowNumber}行目 ${columnNumber}列目: セルの文字数が上限（${MAX_CELL_LENGTH}文字）を超えています。`,
    );
  }

  assertAsciiPrintable(cell, rowNumber, columnNumber);

  // 第一正規化へ再入力した際にコロンで分割され元データが復元できなくなるのを防ぐ（ADR-001）
  if (cell.includes(COLON)) {
    throw new Error(
      `${rowNumber}行目 ${columnNumber}列目: 逆変換の入力セルに半角コロン（:）は含められません。`,
    );
  }
};

/**
 * 2列TSVの全行を検証し、同一キーの値をグループ化してコロン連結した行配列を返す。
 * 出力行はキーのASCIIコード順昇順に並べ、同一キー内の値は入力順と重複を保持する。
 *
 * @param {string[][]} rows 解析済みのTSV行配列
 * @returns {string[][]} 逆変換後の行配列
 */
const denormalizeRows = (rows) => {
  if (rows.length === 0) {
    return [];
  }

  if (rows.length > MAX_ROWS) {
    throw new Error(`行数が上限（${MAX_ROWS}行）を超えています（実際: ${rows.length}行）。`);
  }

  // __proto__やtoStringなど任意のASCIIキーでプロトタイプ衝突が起きないようMapを使用する（ADR-005）
  /** @type {Map<string, string[]>} */
  const groups = new Map();

  // 全行の列数・セル制約を検証しつつ、キーごとに値を入力順で集約する
  for (let rowIndex = 0; rowIndex < rows.length; rowIndex += 1) {
    const row = rows[rowIndex];
    const rowNumber = rowIndex + 1;

    if (row.length !== EXPECTED_COLUMNS) {
      throw new Error(
        `${rowNumber}行目: 列数は${EXPECTED_COLUMNS}列固定です（実際: ${row.length}列）。`,
      );
    }

    const [key, value] = row;
    validateCell(key, rowNumber, 1);
    validateCell(value, rowNumber, 2);

    let values = groups.get(key);
    if (values === undefined) {
      values = [];
      groups.set(key, values);
    }

    if (values.length >= MAX_VALUES_PER_KEY) {
      throw new Error(
        `${rowNumber}行目: 同一キー（"${key}"）にグループ化される値数が上限（${MAX_VALUES_PER_KEY}個）を超えています。`,
      );
    }

    values.push(value);
  }

  // 全キーはASCII検証済みのため、引数なしsort()でロケール非依存のASCIIコード順昇順になる
  const sortedKeys = Array.from(groups.keys()).sort();
  /** @type {string[][]} */
  const resultRows = [];

  // ASCIIコード順のキーごとに、集約した値を半角コロンで連結して出力行を作る
  for (const key of sortedKeys) {
    const values = groups.get(key) ?? [];
    resultRows.push([key, values.join(COLON)]);
  }

  return resultRows;
};

/**
 * 第一正規化の逆変換CLIのエントリポイント。
 * 入力ファイルを検証・変換した後にのみ出力ファイルを更新する。
 *
 * @returns {void}
 */
const main = () => {
  const inputPath = path.join(process.cwd(), "input", "denormalize", "input.tsv");
  const outputPath = path.join(process.cwd(), "output", "denormalize", "output.tsv");

  try {
    const inputContent = readInputFile(inputPath);
    const rows = parseTsv(inputContent);
    const denormalizedRows = denormalizeRows(rows);
    const outputContent = formatTsv(denormalizedRows);
    writeOutputFileAtomically(outputPath, outputContent);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`エラー: ${message}\n`);
    process.exitCode = 1;
  }
};

main();
