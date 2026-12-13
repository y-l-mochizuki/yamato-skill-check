import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";

const DENORMALIZE_SCRIPT_PATH = path.resolve(import.meta.dirname, "denormalize.js");
const NORMALIZE_SCRIPT_PATH = path.resolve(import.meta.dirname, "normalize.js");

/**
 * テスト用の一時作業ディレクトリを作成し、逆変換CLIの実行環境を整える。
 *
 * @param {object} [options] 初期化オプション
 * @param {string | null} [options.inputContent] input/denormalize/input.tsv の内容（nullの場合は未作成）
 * @param {string | null} [options.existingOutput] 事前に配置する output/denormalize/output.tsv の内容
 * @param {boolean} [options.createOutputDir] output/denormalize ディレクトリを作成するか
 * @returns {{ workDir: string, outputDir: string, outputPath: string, cleanup: () => void }}
 */
const createWorkspace = ({
  inputContent = "",
  existingOutput = null,
  createOutputDir = true,
} = {}) => {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), "yamato-denormalize-test-"));
  const inputDir = path.join(workDir, "input", "denormalize");
  const outputDir = path.join(workDir, "output", "denormalize");
  const inputPath = path.join(inputDir, "input.tsv");
  const outputPath = path.join(outputDir, "output.tsv");

  fs.mkdirSync(inputDir, { recursive: true });
  if (inputContent !== null) {
    fs.writeFileSync(inputPath, inputContent, "utf8");
  }

  if (createOutputDir) {
    fs.mkdirSync(outputDir, { recursive: true });
    if (existingOutput !== null) {
      fs.writeFileSync(outputPath, existingOutput, "utf8");
    }
  }

  return {
    workDir,
    outputDir,
    outputPath,
    cleanup: () => fs.rmSync(workDir, { recursive: true, force: true }),
  };
};

/**
 * 指定した作業ディレクトリをカレントディレクトリとして逆変換CLIを実行する。
 *
 * @param {string} workDir 実行時のカレントディレクトリ
 * @returns {import("node:child_process").SpawnSyncReturns<string>}
 */
const runDenormalizeCli = (workDir) => {
  return spawnSync(process.execPath, [DENORMALIZE_SCRIPT_PATH], {
    cwd: workDir,
    encoding: "utf8",
  });
};

/**
 * TSV文字列から各行の出現回数を集計したMapを返す。
 * ラウンドトリップテストで行順序に依存せず内容と重複数の完全一致を検証するために使用する。
 *
 * @param {string} tsvContent 末尾LF付きTSV文字列
 * @returns {Map<string, number>} 行文字列ごとの出現回数
 */
const countLineOccurrences = (tsvContent) => {
  /** @type {Map<string, number>} */
  const counts = new Map();
  if (tsvContent === "") {
    return counts;
  }

  const lines = tsvContent.replace(/\r?\n$/, "").split(/\r?\n/);
  // 各レコードの出現回数を集計する
  for (const line of lines) {
    counts.set(line, (counts.get(line) ?? 0) + 1);
  }

  return counts;
};

describe("第一正規化の逆変換 CLI (src/denormalize.js)", () => {
  describe("正常系", () => {
    it("課題サンプルの入力を逆変換して期待どおりのTSVを出力する", () => {
      const input = [
        "fruit\tapple",
        "fruit\tbanana",
        "beverage\t",
        "fruit\tbanana",
        "beverage\tcoke",
        "pet\tdog",
        "",
      ].join("\n");
      const expected = ["beverage\t:coke", "fruit\tapple:banana:banana", "pet\tdog", ""].join("\n");

      const workspace = createWorkspace({ inputContent: input });
      try {
        const result = runDenormalizeCli(workspace.workDir);

        assert.equal(result.status, 0);
        assert.equal(result.stderr, "");
        assert.equal(fs.readFileSync(workspace.outputPath, "utf8"), expected);
      } finally {
        workspace.cleanup();
      }
    });

    it("キーをASCIIコード順の昇順（大文字・小文字・記号区別）に並べ、値は入力順と重複を保持する", () => {
      const input = [
        "a\tv1",
        "Z\tz1",
        "!\texcl",
        "A\ta1",
        "_\tunder",
        "0\tzero",
        "a\tv2",
        "a\tv1",
        "",
      ].join("\n");
      const expected = ["!\texcl", "0\tzero", "A\ta1", "Z\tz1", "_\tunder", "a\tv1:v2:v1", ""].join(
        "\n",
      );

      const workspace = createWorkspace({ inputContent: input });
      try {
        const result = runDenormalizeCli(workspace.workDir);

        assert.equal(result.status, 0);
        assert.equal(fs.readFileSync(workspace.outputPath, "utf8"), expected);
      } finally {
        workspace.cleanup();
      }
    });

    it("行数が上限の1,000行ちょうどの場合に正常に処理できる", () => {
      const lines = Array.from(
        { length: 1_000 },
        (_, index) => `k${String(index).padStart(4, "0")}\tv${index}`,
      );
      const input = `${lines.join("\n")}\n`;

      const workspace = createWorkspace({ inputContent: input });
      try {
        const result = runDenormalizeCli(workspace.workDir);

        assert.equal(result.status, 0);
        assert.equal(fs.readFileSync(workspace.outputPath, "utf8"), input);
      } finally {
        workspace.cleanup();
      }
    });

    it("同一キーにグループ化される値数が上限の10個ちょうどの場合に正常に処理できる", () => {
      const values = Array.from({ length: 10 }, (_, index) => `v${index + 1}`);
      const input = `${values.map((value) => `same\t${value}`).join("\n")}\n`;
      const expected = `same\t${values.join(":")}\n`;

      const workspace = createWorkspace({ inputContent: input });
      try {
        const result = runDenormalizeCli(workspace.workDir);

        assert.equal(result.status, 0);
        assert.equal(fs.readFileSync(workspace.outputPath, "utf8"), expected);
      } finally {
        workspace.cleanup();
      }
    });

    it("キー・値それぞれの文字数が上限の100文字ちょうどの場合に正常に処理できる", () => {
      const key = "k".repeat(100);
      const value = "v".repeat(100);
      const input = `${key}\t${value}\n`;

      const workspace = createWorkspace({ inputContent: input });
      try {
        const result = runDenormalizeCli(workspace.workDir);

        assert.equal(result.status, 0);
        assert.equal(fs.readFileSync(workspace.outputPath, "utf8"), input);
      } finally {
        workspace.cleanup();
      }
    });

    it("正常終了時は既存の出力ファイルを上書きし、一時ファイルを残さない", () => {
      const workspace = createWorkspace({
        inputContent: "k\tv\n",
        existingOutput: "old\tdata\n",
      });
      try {
        const result = runDenormalizeCli(workspace.workDir);

        assert.equal(result.status, 0);
        assert.equal(fs.readFileSync(workspace.outputPath, "utf8"), "k\tv\n");
        assert.deepEqual(fs.readdirSync(workspace.outputDir), ["output.tsv"]);
      } finally {
        workspace.cleanup();
      }
    });
  });

  describe("準異常系・データ完全性・改行コード", () => {
    it("空ファイル（0バイト）を入力すると空の出力ファイル（0バイト）を生成する", () => {
      const workspace = createWorkspace({
        inputContent: "",
        existingOutput: "previous\tcontent\n",
      });
      try {
        const result = runDenormalizeCli(workspace.workDir);

        assert.equal(result.status, 0);
        assert.equal(fs.readFileSync(workspace.outputPath, "utf8"), "");
      } finally {
        workspace.cleanup();
      }
    });

    it("空キー・空値・複数空値を削除せず保持する", () => {
      const input = ["\tfirst", "emptyVals\t", "\t", "emptyVals\t", ""].join("\n");
      const expected = ["\tfirst:", "emptyVals\t:", ""].join("\n");

      const workspace = createWorkspace({ inputContent: input });
      try {
        const result = runDenormalizeCli(workspace.workDir);

        assert.equal(result.status, 0);
        assert.equal(fs.readFileSync(workspace.outputPath, "utf8"), expected);
      } finally {
        workspace.cleanup();
      }
    });

    it("NULL文字列・前後空白を変更やtrimせず保持する", () => {
      const input = [" NULL \t a ", " NULL \tNULL", " NULL \t b ", ""].join("\n");
      const expected = " NULL \t a :NULL: b \n";

      const workspace = createWorkspace({ inputContent: input });
      try {
        const result = runDenormalizeCli(workspace.workDir);

        assert.equal(result.status, 0);
        assert.equal(fs.readFileSync(workspace.outputPath, "utf8"), expected);
      } finally {
        workspace.cleanup();
      }
    });

    it("特殊な文字列（__proto__・constructor・toString・valueOf）をキーに含む場合でも通常の文字列として処理できる", () => {
      const input = [
        "toString\ta",
        "__proto__\tb",
        "constructor\tc",
        "valueOf\td",
        "__proto__\te",
        "",
      ].join("\n");
      const expected = ["__proto__\tb:e", "constructor\tc", "toString\ta", "valueOf\td", ""].join(
        "\n",
      );

      const workspace = createWorkspace({ inputContent: input });
      try {
        const result = runDenormalizeCli(workspace.workDir);

        assert.equal(result.status, 0);
        assert.equal(fs.readFileSync(workspace.outputPath, "utf8"), expected);
      } finally {
        workspace.cleanup();
      }
    });

    it("CRLF入力や末尾改行なしの入力を受け付け、出力の改行コードをLFに統一する", () => {
      const input = "b\t2\r\na\t1\r\nb\t3";
      const expected = "a\t1\nb\t2:3\n";

      const workspace = createWorkspace({ inputContent: input });
      try {
        const result = runDenormalizeCli(workspace.workDir);

        assert.equal(result.status, 0);
        assert.equal(fs.readFileSync(workspace.outputPath, "utf8"), expected);
      } finally {
        workspace.cleanup();
      }
    });

    it("ASCII印字可能文字の境界（0x20スペース・0x7Eチルダ）を正常に処理できる", () => {
      const input = "~\t \n \t~\n";
      const expected = " \t~\n~\t \n";

      const workspace = createWorkspace({ inputContent: input });
      try {
        const result = runDenormalizeCli(workspace.workDir);

        assert.equal(result.status, 0);
        assert.equal(fs.readFileSync(workspace.outputPath, "utf8"), expected);
      } finally {
        workspace.cleanup();
      }
    });
  });

  describe("異常系", () => {
    it("列数が2列以外（1列・3列）の場合はエラー終了し既存出力を変更しない", () => {
      const invalidInputs = ["onlyKey\n", "k\tv1\tv2\n"];

      // 1列・3列のいずれもエラーになることを確認する
      for (const input of invalidInputs) {
        const workspace = createWorkspace({
          inputContent: input,
          existingOutput: "keep\tme\n",
        });
        try {
          const result = runDenormalizeCli(workspace.workDir);

          assert.notEqual(result.status, 0);
          assert.ok(result.stderr.length > 0);
          assert.equal(fs.readFileSync(workspace.outputPath, "utf8"), "keep\tme\n");
        } finally {
          workspace.cleanup();
        }
      }
    });

    it("行数が1,000行を超える（1,001行）場合はエラー終了する", () => {
      const lines = Array.from({ length: 1_001 }, (_, index) => `k${index}\tv`);
      const workspace = createWorkspace({
        inputContent: `${lines.join("\n")}\n`,
        existingOutput: "keep\tme\n",
      });
      try {
        const result = runDenormalizeCli(workspace.workDir);

        assert.notEqual(result.status, 0);
        assert.ok(result.stderr.length > 0);
        assert.equal(fs.readFileSync(workspace.outputPath, "utf8"), "keep\tme\n");
      } finally {
        workspace.cleanup();
      }
    });

    it("同一キーにグループ化される値が10個を超える（重複・空文字含む11個）場合はエラー終了する", () => {
      const cases = [
        `${Array.from({ length: 11 }, () => "dup\tsame").join("\n")}\n`,
        `${Array.from({ length: 11 }, () => "empty\t").join("\n")}\n`,
      ];

      // 重複値11個と空値11個の両方でエラー終了することを確認する
      for (const input of cases) {
        const workspace = createWorkspace({
          inputContent: input,
          existingOutput: "keep\tme\n",
        });
        try {
          const result = runDenormalizeCli(workspace.workDir);

          assert.notEqual(result.status, 0);
          assert.ok(result.stderr.length > 0);
          assert.equal(fs.readFileSync(workspace.outputPath, "utf8"), "keep\tme\n");
        } finally {
          workspace.cleanup();
        }
      }
    });

    it("キーまたは値が100文字を超える（101文字）場合はエラー終了する", () => {
      const cases = [`${"k".repeat(101)}\tv\n`, `k\t${"v".repeat(101)}\n`];

      // キー側・値側それぞれの文字数上限超過がエラーになることを確認する
      for (const input of cases) {
        const workspace = createWorkspace({
          inputContent: input,
          existingOutput: "keep\tme\n",
        });
        try {
          const result = runDenormalizeCli(workspace.workDir);

          assert.notEqual(result.status, 0);
          assert.ok(result.stderr.length > 0);
          assert.equal(fs.readFileSync(workspace.outputPath, "utf8"), "keep\tme\n");
        } finally {
          workspace.cleanup();
        }
      }
    });

    it("キーまたは値に半角コロン（:）が含まれる場合はエラー終了する", () => {
      const cases = ["a:b\tval\n", "key\tv1:v2\n", ":\t\n", "\t:\n"];

      // キー・値のどちらにコロンが含まれても復元要件を守るためエラーになることを確認する
      for (const input of cases) {
        const workspace = createWorkspace({
          inputContent: input,
          existingOutput: "keep\tme\n",
        });
        try {
          const result = runDenormalizeCli(workspace.workDir);

          assert.notEqual(result.status, 0);
          assert.ok(result.stderr.length > 0);
          assert.equal(fs.readFileSync(workspace.outputPath, "utf8"), "keep\tme\n");
        } finally {
          workspace.cleanup();
        }
      }
    });

    it("ASCII印字可能文字以外（非ASCII・制御文字・単独CR・BOM）が含まれる場合はエラー終了する", () => {
      const invalidInputs = [
        "key\t日本語\n",
        "key\tval\x1f\n",
        "key\tval\x7f\n",
        "key\tval\rnext\n",
        "\uFEFFkey\tval\n",
      ];

      // 各種のASCII印字可能文字範囲外入力がいずれもエラーになることを確認する
      for (const input of invalidInputs) {
        const workspace = createWorkspace({
          inputContent: input,
          existingOutput: "keep\tme\n",
        });
        try {
          const result = runDenormalizeCli(workspace.workDir);

          assert.notEqual(result.status, 0);
          assert.ok(result.stderr.length > 0);
          assert.equal(fs.readFileSync(workspace.outputPath, "utf8"), "keep\tme\n");
        } finally {
          workspace.cleanup();
        }
      }
    });

    it("空行（先頭・中間・末尾連続改行・改行のみ）が含まれる場合はエラー終了する", () => {
      const invalidInputs = ["\na\tb\n", "a\tb\n\nc\td\n", "a\tb\n\n", "\n", "\r\n"];

      // すべての空行パターンでエラー終了することを確認する
      for (const input of invalidInputs) {
        const workspace = createWorkspace({
          inputContent: input,
          existingOutput: "keep\tme\n",
        });
        try {
          const result = runDenormalizeCli(workspace.workDir);

          assert.notEqual(result.status, 0);
          assert.ok(result.stderr.length > 0);
          assert.equal(fs.readFileSync(workspace.outputPath, "utf8"), "keep\tme\n");
        } finally {
          workspace.cleanup();
        }
      }
    });

    it("後半の行に制約違反がある場合でも不完全な出力を残さず既存出力を変更しない", () => {
      const input = ["k1\tv1", "k2\tv2", "k3\tbad:colon", ""].join("\n");
      const workspace = createWorkspace({
        inputContent: input,
        existingOutput: "keep\tme\n",
      });
      try {
        const result = runDenormalizeCli(workspace.workDir);

        assert.notEqual(result.status, 0);
        assert.ok(result.stderr.length > 0);
        assert.equal(fs.readFileSync(workspace.outputPath, "utf8"), "keep\tme\n");
        assert.deepEqual(fs.readdirSync(workspace.outputDir), ["output.tsv"]);
      } finally {
        workspace.cleanup();
      }
    });

    it("入力ファイルが存在しない場合はエラー終了し既存出力を変更しない", () => {
      const workspace = createWorkspace({
        inputContent: null,
        existingOutput: "keep\tme\n",
      });
      try {
        const result = runDenormalizeCli(workspace.workDir);

        assert.notEqual(result.status, 0);
        assert.ok(result.stderr.length > 0);
        assert.equal(fs.readFileSync(workspace.outputPath, "utf8"), "keep\tme\n");
      } finally {
        workspace.cleanup();
      }
    });

    it("出力ディレクトリが存在しない場合はエラー終了する", () => {
      const workspace = createWorkspace({
        inputContent: "k\tv\n",
        createOutputDir: false,
      });
      try {
        const result = runDenormalizeCli(workspace.workDir);

        assert.notEqual(result.status, 0);
        assert.ok(result.stderr.length > 0);
        assert.equal(fs.existsSync(workspace.outputDir), false);
      } finally {
        workspace.cleanup();
      }
    });
  });

  describe("逆変換と第一正規化の相互変換（ラウンドトリップ）", () => {
    it("逆変換の出力を第一正規化に入力したとき、元のデータの内容と重複数が復元される", () => {
      const originalInput = [
        "fruit\tapple",
        "fruit\tbanana",
        "beverage\t",
        "fruit\tbanana",
        "beverage\tcoke",
        "pet\tdog",
        "\t",
        " NULL \t value ",
        "__proto__\tprotoVal",
        "toString\tstrVal",
        "beverage\t",
        "",
      ].join("\n");

      const workspace = createWorkspace({ inputContent: originalInput });
      try {
        const denormalizeResult = runDenormalizeCli(workspace.workDir);
        assert.equal(denormalizeResult.status, 0);

        const denormalizedOutput = fs.readFileSync(workspace.outputPath, "utf8");

        // 逆変換の出力を第一正規化の入力ファイルへ配置し、第一正規化CLIを実行する
        const normalizeInputDir = path.join(workspace.workDir, "input", "normalize");
        const normalizeOutputDir = path.join(workspace.workDir, "output", "normalize");
        fs.mkdirSync(normalizeInputDir, { recursive: true });
        fs.mkdirSync(normalizeOutputDir, { recursive: true });
        fs.writeFileSync(path.join(normalizeInputDir, "input.tsv"), denormalizedOutput, "utf8");

        const normalizeResult = spawnSync(process.execPath, [NORMALIZE_SCRIPT_PATH], {
          cwd: workspace.workDir,
          encoding: "utf8",
        });
        assert.equal(normalizeResult.status, 0);

        const restoredOutput = fs.readFileSync(path.join(normalizeOutputDir, "output.tsv"), "utf8");

        assert.deepEqual(countLineOccurrences(restoredOutput), countLineOccurrences(originalInput));
      } finally {
        workspace.cleanup();
      }
    });
  });
});
