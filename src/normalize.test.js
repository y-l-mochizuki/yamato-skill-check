import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";

const NORMALIZE_SCRIPT_PATH = path.resolve(import.meta.dirname, "normalize.js");

/**
 * テスト用の一時作業ディレクトリを作成し、CLI実行環境を整える。
 *
 * @param {object} [options] 初期化オプション
 * @param {string | null} [options.inputContent] input/normalize/input.tsv の内容（nullの場合は未作成）
 * @param {string | null} [options.existingOutput] 事前に配置する output/normalize/output.tsv の内容
 * @param {boolean} [options.createOutputDir] output/normalize ディレクトリを作成するか
 * @returns {{ workDir: string, outputDir: string, outputPath: string, cleanup: () => void }}
 */
const createWorkspace = ({
  inputContent = "",
  existingOutput = null,
  createOutputDir = true,
} = {}) => {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), "yamato-normalize-test-"));
  const inputDir = path.join(workDir, "input", "normalize");
  const outputDir = path.join(workDir, "output", "normalize");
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
 * 指定した作業ディレクトリをカレントディレクトリとして第一正規化CLIを実行する。
 *
 * @param {string} workDir 実行時のカレントディレクトリ
 * @returns {import("node:child_process").SpawnSyncReturns<string>}
 */
const runNormalizeCli = (workDir) => {
  return spawnSync(process.execPath, [NORMALIZE_SCRIPT_PATH], {
    cwd: workDir,
    encoding: "utf8",
  });
};

describe("第一正規化 CLI (src/normalize.js)", () => {
  describe("正常系", () => {
    it("課題サンプルの入力を第一正規化して期待どおりのTSVを出力する", () => {
      const input = ["apple\tfruit:sale", "banana:cherry\tfruit", "\tbeverage", ""].join("\n");
      const expected = [
        "apple\tfruit",
        "apple\tsale",
        "banana\tfruit",
        "cherry\tfruit",
        "\tbeverage",
        "",
      ].join("\n");

      const workspace = createWorkspace({ inputContent: input });
      try {
        const result = runNormalizeCli(workspace.workDir);

        assert.equal(result.status, 0);
        assert.equal(result.stderr, "");
        assert.equal(fs.readFileSync(workspace.outputPath, "utf8"), expected);
      } finally {
        workspace.cleanup();
      }
    });

    it("複数列に複数値がある場合、左側の列を優先して直積を展開する", () => {
      const input = "a:b\t1:2\tx:y\n";
      const expected = [
        "a\t1\tx",
        "a\t1\ty",
        "a\t2\tx",
        "a\t2\ty",
        "b\t1\tx",
        "b\t1\ty",
        "b\t2\tx",
        "b\t2\ty",
        "",
      ].join("\n");

      const workspace = createWorkspace({ inputContent: input });
      try {
        const result = runNormalizeCli(workspace.workDir);

        assert.equal(result.status, 0);
        assert.equal(fs.readFileSync(workspace.outputPath, "utf8"), expected);
      } finally {
        workspace.cleanup();
      }
    });

    it("最小列数（1列）と最大列数（5列）のTSVを正常に処理できる", () => {
      const singleColumnWorkspace = createWorkspace({ inputContent: "a:b\nc\n" });
      const fiveColumnWorkspace = createWorkspace({
        inputContent: "c1\tc2\tc3\tc4\tc5a:c5b\n",
      });
      try {
        const singleResult = runNormalizeCli(singleColumnWorkspace.workDir);
        assert.equal(singleResult.status, 0);
        assert.equal(fs.readFileSync(singleColumnWorkspace.outputPath, "utf8"), "a\nb\nc\n");

        const fiveResult = runNormalizeCli(fiveColumnWorkspace.workDir);
        assert.equal(fiveResult.status, 0);
        assert.equal(
          fs.readFileSync(fiveColumnWorkspace.outputPath, "utf8"),
          "c1\tc2\tc3\tc4\tc5a\nc1\tc2\tc3\tc4\tc5b\n",
        );
      } finally {
        singleColumnWorkspace.cleanup();
        fiveColumnWorkspace.cleanup();
      }
    });

    it("1セル内の値数が上限の10個ちょうどの場合に正常に処理できる", () => {
      const values = Array.from({ length: 10 }, (_, index) => `v${index + 1}`);
      const input = `key\t${values.join(":")}\n`;
      const expected = `${values.map((value) => `key\t${value}`).join("\n")}\n`;

      const workspace = createWorkspace({ inputContent: input });
      try {
        const result = runNormalizeCli(workspace.workDir);

        assert.equal(result.status, 0);
        assert.equal(fs.readFileSync(workspace.outputPath, "utf8"), expected);
      } finally {
        workspace.cleanup();
      }
    });

    it("1セルの文字数がコロン込みで上限の10,000文字ちょうどの場合に正常に処理できる", () => {
      const left = "a".repeat(4999);
      const right = "b".repeat(5000);
      const cell = `${left}:${right}`;
      assert.equal(cell.length, 10_000);

      const workspace = createWorkspace({ inputContent: `k\t${cell}\n` });
      try {
        const result = runNormalizeCli(workspace.workDir);

        assert.equal(result.status, 0);
        assert.equal(fs.readFileSync(workspace.outputPath, "utf8"), `k\t${left}\nk\t${right}\n`);
      } finally {
        workspace.cleanup();
      }
    });

    it("正常終了時は既存の出力ファイルを上書きし、一時ファイルを残さない", () => {
      const workspace = createWorkspace({
        inputContent: "k\tv1:v2\n",
        existingOutput: "old\tdata\n",
      });
      try {
        const result = runNormalizeCli(workspace.workDir);

        assert.equal(result.status, 0);
        assert.equal(fs.readFileSync(workspace.outputPath, "utf8"), "k\tv1\nk\tv2\n");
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
        const result = runNormalizeCli(workspace.workDir);

        assert.equal(result.status, 0);
        assert.equal(fs.readFileSync(workspace.outputPath, "utf8"), "");
      } finally {
        workspace.cleanup();
      }
    });

    it("タブのみの行や空セル、連続・先頭・末尾コロンに含まれる空文字を保持する", () => {
      const input = ["\t", "A::B\t:C", "D:\t:", ""].join("\n");
      const expected = [
        "\t",
        "A\t",
        "A\tC",
        "\t",
        "\tC",
        "B\t",
        "B\tC",
        "D\t",
        "D\t",
        "\t",
        "\t",
        "",
      ].join("\n");

      const workspace = createWorkspace({ inputContent: input });
      try {
        const result = runNormalizeCli(workspace.workDir);

        assert.equal(result.status, 0);
        assert.equal(fs.readFileSync(workspace.outputPath, "utf8"), expected);
      } finally {
        workspace.cleanup();
      }
    });

    it("NULL文字列・重複値・前後空白を変更や削除せずそのまま保持する", () => {
      const input = " NULL \ta:a: NULL : b \n";
      const expected = [" NULL \ta", " NULL \ta", " NULL \t NULL ", " NULL \t b ", ""].join("\n");

      const workspace = createWorkspace({ inputContent: input });
      try {
        const result = runNormalizeCli(workspace.workDir);

        assert.equal(result.status, 0);
        assert.equal(fs.readFileSync(workspace.outputPath, "utf8"), expected);
      } finally {
        workspace.cleanup();
      }
    });

    it("CRLF入力や末尾改行なしの入力を受け付け、出力の改行コードをLFに統一する", () => {
      const input = "a\tx:y\r\nb\tz";
      const expected = "a\tx\na\ty\nb\tz\n";

      const workspace = createWorkspace({ inputContent: input });
      try {
        const result = runNormalizeCli(workspace.workDir);

        assert.equal(result.status, 0);
        assert.equal(fs.readFileSync(workspace.outputPath, "utf8"), expected);
      } finally {
        workspace.cleanup();
      }
    });

    it("ASCII印字可能文字の境界（0x20スペース・0x7Eチルダ）を正常に処理できる", () => {
      const input = " \t~\n";

      const workspace = createWorkspace({ inputContent: input });
      try {
        const result = runNormalizeCli(workspace.workDir);

        assert.equal(result.status, 0);
        assert.equal(fs.readFileSync(workspace.outputPath, "utf8"), " \t~\n");
      } finally {
        workspace.cleanup();
      }
    });
  });

  describe("異常系", () => {
    it("行ごとの列数が一致しない場合はエラー終了し、既存出力を変更しない", () => {
      const workspace = createWorkspace({
        inputContent: "a\tb\nc\td\te\n",
        existingOutput: "keep\tme\n",
      });
      try {
        const result = runNormalizeCli(workspace.workDir);

        assert.notEqual(result.status, 0);
        assert.ok(result.stderr.length > 0);
        assert.equal(fs.readFileSync(workspace.outputPath, "utf8"), "keep\tme\n");
      } finally {
        workspace.cleanup();
      }
    });

    it("列数が5列を超える（6列）場合はエラー終了する", () => {
      const workspace = createWorkspace({
        inputContent: "1\t2\t3\t4\t5\t6\n",
        existingOutput: "keep\tme\n",
      });
      try {
        const result = runNormalizeCli(workspace.workDir);

        assert.notEqual(result.status, 0);
        assert.ok(result.stderr.length > 0);
        assert.equal(fs.readFileSync(workspace.outputPath, "utf8"), "keep\tme\n");
      } finally {
        workspace.cleanup();
      }
    });

    it("1セル内の値数が10個を超える（空文字のみの11個を含む）場合はエラー終了する", () => {
      const cases = [
        `k\t${Array.from({ length: 11 }, (_, index) => `v${index}`).join(":")}\n`,
        `k\t${":".repeat(10)}\n`,
      ];

      // 通常の11値と空文字11値（コロン10個）の両方がエラーになることを確認する
      for (const input of cases) {
        const workspace = createWorkspace({
          inputContent: input,
          existingOutput: "keep\tme\n",
        });
        try {
          const result = runNormalizeCli(workspace.workDir);

          assert.notEqual(result.status, 0);
          assert.ok(result.stderr.length > 0);
          assert.equal(fs.readFileSync(workspace.outputPath, "utf8"), "keep\tme\n");
        } finally {
          workspace.cleanup();
        }
      }
    });

    it("1セルの文字数が10,000文字を超える（10,001文字）場合はエラー終了する", () => {
      const input = `k\t${"a".repeat(10_001)}\n`;
      const workspace = createWorkspace({
        inputContent: input,
        existingOutput: "keep\tme\n",
      });
      try {
        const result = runNormalizeCli(workspace.workDir);

        assert.notEqual(result.status, 0);
        assert.ok(result.stderr.length > 0);
        assert.equal(fs.readFileSync(workspace.outputPath, "utf8"), "keep\tme\n");
      } finally {
        workspace.cleanup();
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
          const result = runNormalizeCli(workspace.workDir);

          assert.notEqual(result.status, 0);
          assert.ok(result.stderr.length > 0);
          assert.equal(fs.readFileSync(workspace.outputPath, "utf8"), "keep\tme\n");
        } finally {
          workspace.cleanup();
        }
      }
    });

    it("空行（先頭・中間・末尾連続改行・改行のみ・1列TSVでの空行）が含まれる場合はエラー終了する", () => {
      const invalidInputs = ["\na\tb\n", "a\tb\n\nc\td\n", "a\tb\n\n", "\n", "\r\n", "a\n\nb\n"];

      // すべての空行パターンでエラー終了し既存出力が維持されることを確認する
      for (const input of invalidInputs) {
        const workspace = createWorkspace({
          inputContent: input,
          existingOutput: "keep\tme\n",
        });
        try {
          const result = runNormalizeCli(workspace.workDir);

          assert.notEqual(result.status, 0);
          assert.ok(result.stderr.length > 0);
          assert.equal(fs.readFileSync(workspace.outputPath, "utf8"), "keep\tme\n");
        } finally {
          workspace.cleanup();
        }
      }
    });

    it("後半の行に制約違反がある場合でも不完全な出力を残さず既存出力を変更しない", () => {
      const input = ["ok1\tv1:v2", "ok2\tv3", "bad\t日本語", ""].join("\n");
      const workspace = createWorkspace({
        inputContent: input,
        existingOutput: "keep\tme\n",
      });
      try {
        const result = runNormalizeCli(workspace.workDir);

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
        const result = runNormalizeCli(workspace.workDir);

        assert.notEqual(result.status, 0);
        assert.ok(result.stderr.length > 0);
        assert.equal(fs.readFileSync(workspace.outputPath, "utf8"), "keep\tme\n");
      } finally {
        workspace.cleanup();
      }
    });

    it("出力ディレクトリが存在しない場合はエラー終了する", () => {
      const workspace = createWorkspace({
        inputContent: "a\tb\n",
        createOutputDir: false,
      });
      try {
        const result = runNormalizeCli(workspace.workDir);

        assert.notEqual(result.status, 0);
        assert.ok(result.stderr.length > 0);
        assert.equal(fs.existsSync(workspace.outputDir), false);
      } finally {
        workspace.cleanup();
      }
    });

    it("出力ファイルの置き換えに失敗した場合はエラー終了し一時ファイルを残さない", () => {
      const workspace = createWorkspace({ inputContent: "a\tb\n" });
      try {
        // 出力ファイルと同名のディレクトリを配置して rename を確実に失敗させる
        fs.mkdirSync(workspace.outputPath);

        const result = runNormalizeCli(workspace.workDir);

        assert.notEqual(result.status, 0);
        assert.ok(result.stderr.length > 0);
        assert.deepEqual(fs.readdirSync(workspace.outputDir), ["output.tsv"]);
      } finally {
        workspace.cleanup();
      }
    });
  });
});
