# Yamato Skill Check

大和株式会社のスキルチェック課題に取り組むためのリポジトリです。

## 概要

TSV形式のデータを対象に、次の2つの変換プログラムを実装します。

- **第一正規化:** 1つのセルに複数の値が含まれるTSVを、1セル1値の形式に変換します。
- **逆変換:** 同じキーを持つ値をグルーピングし、半角コロン（`:`）で連結します。

## 技術構成

- 言語: JavaScript（ES Modules）
- 実行環境: Node.js（v20.11 以上、動作確認: v24.24.0）
- テスト: Node.js 標準の `node:test` / `node:assert`
- コードフォーマット: Biome

JSDoc は技術構成ではなく、必要な型情報を記述するための実装ルールとして使用します。
変換プログラム本体およびテストは Node.js 標準モジュールのみで動作するため、変換の実行やテスト実行に `npm install` は不要です（コードフォーマットの実行時のみ `npm install` が必要です）。

## ディレクトリ構成

```text
.
├── input/
│   ├── normalize/
│   │   └── input.tsv
│   └── denormalize/
│       └── input.tsv
├── output/
│   ├── normalize/
│   │   └── output.tsv
│   └── denormalize/
│       └── output.tsv
├── src/
│   ├── normalize.js
│   ├── normalize.test.js
│   ├── denormalize.js
│   ├── denormalize.test.js
│   └── utils/
│       ├── tsv.js
│       └── file.js
├── docs/
│   ├── requirements.md
│   └── adr.md
├── biome.json
├── package.json
├── .gitignore
└── README.md
```

## 入出力ファイル

コマンドライン引数は使用しません。各プログラムは決められた入力ファイルを読み込み、対応する出力ファイルに結果を書き出します。

| 処理       | 入力                          | 出力                            |
| ---------- | ----------------------------- | ------------------------------- |
| 第一正規化 | `input/normalize/input.tsv`   | `output/normalize/output.tsv`   |
| 逆変換     | `input/denormalize/input.tsv` | `output/denormalize/output.tsv` |

## 実行方法

第一正規化:

```bash
npm run normalize
```

逆変換:

```bash
npm run denormalize
```

それぞれ独立した処理として実行します。両方を連続実行するためのコマンドは設けません。

## テスト

```bash
npm test
```

テストではCLIを実際に実行し、入出力ファイルや終了コードなど、利用者から観測できる振る舞いを検証します。

## コードフォーマット

```bash
# フォーマットを適用
npm run format

# フォーマットを確認
npm run format:check
```

Biomeはコードのインデントや改行などの書式を統一するために使用します。

## ドキュメント

詳細な機能要件や境界値・エラー挙動はテストコード（`src/*.test.js`）を正本（SSOT）としています。

- [要件定義](docs/requirements.md): 概要・入力制約・非機能要件
- [設計判断記録（ADR）](docs/adr.md): 技術選定・設計判断および仕様からの逸脱・制約事項
