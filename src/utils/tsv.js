const ASCII_PRINTABLE_MIN = 0x20;
const ASCII_PRINTABLE_MAX = 0x7e;

const TAB = "\t";
export const COLON = ":";
const LF = "\n";

/**
 * TSV形式の文字列を行ごとのセル配列へ分解する。
 * 空ファイル（0バイト）は空配列として扱い、改行で区切られた空行はエラーにする。
 *
 * @param {string} content TSVファイルの内容
 * @returns {string[][]} 行ごとのセル配列
 */
export const parseTsv = (content) => {
  if (content === "") {
    return [];
  }

  // ファイル末尾の単一改行（LFまたはCRLF）はレコード終端として許容し、余分な空行とみなさない
  let body = content;
  if (body.endsWith("\r\n")) {
    body = body.slice(0, -2);
  } else if (body.endsWith("\n")) {
    body = body.slice(0, -1);
  }

  // CRLFとLFのみを改行として分割する（単独のCRはセル内に残し、文字種チェックでエラーにする）
  const lines = body.split(/\r?\n/);
  /** @type {string[][]} */
  const rows = [];

  // 各行が空行でないことを確認しながらタブ区切りでセルに分割する
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const rowNumber = index + 1;

    // 1列TSVの空セル行と空行は構文上区別できないため、空行エラーを優先する（ADR-004）
    if (line === "") {
      throw new Error(`${rowNumber}行目: 空行は許可されていません。`);
    }

    rows.push(line.split(TAB));
  }

  return rows;
};

/**
 * セル文字列がASCII印字可能文字（0x20〜0x7E）のみで構成されているかを検証する。
 * 範囲外の文字が含まれる場合は、該当位置を示すエラーを投げる。
 *
 * @param {string} cell 検証対象のセル文字列
 * @param {number} rowNumber 1始まりの行番号
 * @param {number} columnNumber 1始まりの列番号
 * @returns {void}
 */
export const assertAsciiPrintable = (cell, rowNumber, columnNumber) => {
  // セル内の全文字コードがASCII印字可能範囲（0x20〜0x7E）に収まるか確認する
  for (let index = 0; index < cell.length; index += 1) {
    const code = cell.charCodeAt(index);
    if (code < ASCII_PRINTABLE_MIN || code > ASCII_PRINTABLE_MAX) {
      throw new Error(
        `${rowNumber}行目 ${columnNumber}列目: ASCII印字可能文字（0x20〜0x7E）以外の文字が含まれています。`,
      );
    }
  }
};

/**
 * 行ごとのセル配列をLF改行のTSV文字列へ整形する。
 * 0行の場合は空ファイル（0バイト）とし、1行以上の場合は各行末にLFを付与する。
 *
 * @param {string[][]} rows 出力する行配列
 * @returns {string} TSV文字列
 */
export const formatTsv = (rows) => {
  if (rows.length === 0) {
    return "";
  }

  /** @type {string[]} */
  const lines = [];

  // 各行のセルをタブで連結して出力行を構築する
  for (const row of rows) {
    lines.push(row.join(TAB));
  }

  return `${lines.join(LF)}${LF}`;
};
