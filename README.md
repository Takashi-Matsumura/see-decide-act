# See Decide Act

iPhone を AI の「眼」にするデモアプリです。iPhone のカメラ映像を、Mac で動くローカルの VLM（画像を理解する AI モデル）が分析・判断し、声と画面で応答します。

フィジカル AI の「見る → 判断する → 動く」のループを、手元の iPhone と Mac だけで体験することを目的としています。

> [!NOTE]
> 試作段階のデモです。判断には数秒かかり、誤りもあります。安全に関わる用途や、実機ロボットの制御には使わないでください。

## できること

| 機能 | 指示の例 | 動作 |
|---|---|---|
| **見張る** | 机の上にコップがある | 書いた条件を監視し、新しく該当したときに声で知らせる（3 個まで） |
| **探す** | ハサミはどこ？ | 見つけた物を枠で示し、画面内の位置を声で答える |
| **見張って動く** | コップがある → 箱に運んで | 条件を見つけると、自分で行動計画を立てて仮想ロボットが動く |
| **動かす** | ペンを箱に入れて | 行動計画（移動・掴む・置く）を立て、画面上の仮想ロボットが動く |

上の指示は、文字のほか**声**でも出せます（「話しかける」をタップ。1 回 8 秒まで）。「止めて」と言うか「止める」を押すと、待っている自動の行動もすべて取り消します。

声で出した「動かす」と「見張って動く」は、聞き違えたまま動かないよう、**復唱して承諾を待ちます**。「実行して」と言うか画面のボタンを押すと実行し、20 秒返事がなければ取り消します。「はい」では動きません（音声認識が、物音を「はい」と聞き取ることが多いため）。

見張りは、一度見つけたあと続けて 2 回見えなくなるまで、同じ条件では再び動きません。

「動かす」の計画は、掴む前に置くなどの矛盾がないかをサーバ側で検証し、不正なものは却下します。位置は画面上の 2 次元で、奥行きは扱いません。

## しくみ

```text
iPhone（眼）                   Mac（脳）
┌──────────────┐  HTTPS   ┌───────────────┐      ┌────────────────────┐
│ /eye         │ ───────> │ HTTPS プロキシ │ ───> │ Next.js            │
│ カメラ       │  :3443   │ scripts/eye.mjs│      │ 127.0.0.1:3000     │
│ 変化の検知   │ <─────── │               │ <─── │ /console（Mac 用） │
│ 枠と音声     │   SSE    └───────────────┘      └─────────┬──────────┘
└──────────────┘                                           │
                                            ┌──────────────┴─────────────┐
                                            │ llama-server :8084（VLM）  │
                                            │ whisper      :8085（聞く） │
                                            │ VOICEVOX     :50021（音声）│
                                            └────────────────────────────┘
```

VLM は応答に数秒かかるため、動画を常時解析しません。見張りでは、iPhone のブラウザで映像の変化を検知したとき（変化がなくても約 10 秒ごと）に判断します。VLM への依頼は常に 1 件ずつです。

## 必要なもの

- macOS（開発は Apple M5 / メモリ 32GB）
- Node.js（v24 で開発）と npm、`openssl` コマンド
- iPhone（Mac と同じ LAN に接続）
- [llama.cpp](https://github.com/ggml-org/llama.cpp) の `llama-server` と、画像入力に対応したモデル
  - 開発では Qwen3-VL-8B-Instruct（Q4_K_M）を使用
- [whisper.cpp](https://github.com/ggml-org/whisper.cpp) の `whisper-server` とモデル（任意。無いときは声の指示だけが使えない）
  - 既定では `~/.local/share/whisper-models/ggml-large-v3-turbo-q5_0.bin` を使い、`npm run eye` が自動で起動
- [VOICEVOX](https://voicevox.hiroshiba.jp/) ENGINE（任意。使えないときは端末の音声合成で代用）

## セットアップ

```bash
npm install
```

VLM を起動します。パスは手元のモデルに合わせてください。

```bash
llama-server \
  -m /path/to/Qwen3VL-8B-Instruct-Q4_K_M.gguf \
  --mmproj /path/to/mmproj-Qwen3VL-8B-Instruct-F16.gguf \
  --host 127.0.0.1 --port 8084 -ngl 999 -c 16384
```

## 使い方

```bash
npm run eye
```

ビルドのあと、iPhone 用と Mac 用の URL、ペアリングコードがターミナルに表示されます。

1. Mac のブラウザで `http://127.0.0.1:3000/console` を開き、コードを入力する
2. iPhone の Safari で、表示された `https://<Mac の IP>:3443/eye` を開く
   - 自己署名証明書の警告が出るので、「詳細を表示」から進む
3. 同じコードを入力し、「眼をひらく」をタップしてカメラを許可する
4. iPhone か Mac のどちらかから指示を出す

- コードは起動のたびに変わります。
- 音声を聞くには、iPhone の消音モードを解除してください。
- 起動中は Mac のアイドルスリープを防ぎます。蓋は閉じないでください。
- `npm run dev` ではペアリングコードが設定されないため、端末をつなげません。

## 設定

環境変数で接続先を変えられます。

| 変数 | 既定値 | 内容 |
|---|---|---|
| `EYE_VLM_URL` | `http://127.0.0.1:8084` | OpenAI 互換 API を持つ VLM サーバ（画像入力と JSON Schema 出力への対応が必要） |
| `EYE_VOICE_URL` | `http://127.0.0.1:50021` | VOICEVOX ENGINE |
| `EYE_WHISPER_MODEL` | 上記のパス | whisper.cpp のモデル |
| `EYE_STT_URL` | 自動起動した whisper-server | 起動済みの whisper-server を使う場合に指定 |
| `EYE_PORT` / `EYE_TLS_PORT` | `3000` / `3443` | 待ち受けるポート |
| `EYE_HOST` | LAN の IP を自動検出 | HTTPS で待ち受けるアドレス |

`EYE_PAIRING_CODE` は、`npm run eye` が自動で設定します。

## プライバシーとセキュリティ

- 既定の設定では、映像の分析、声の認識、VOICEVOX の音声合成は Mac の中で行い、クラウドの AI には送りません。
- 声と映像はファイルに保存しません。直近の結果の画像だけが、開いている画面のメモリに残ります。
- LAN に公開するのは HTTPS の 3443 番だけで、iPhone が使うパス以外は中継しません。Next.js は 127.0.0.1 でのみ待ち受けます。
- `npm run eye` は本番ビルドで動きます。開発サーバ（`npm run dev`）は認証のない開発用の機能を持つため、LAN に公開しないでください。
- API の利用にはペアリングが必要です。コードの入力ミスが続くと、一時的に受け付けなくなります。
- 証明書と秘密鍵は `.eye/` に作られ、Git の管理対象外です。
- 信頼できる LAN での利用を想定しています。インターネットには公開しないでください。

## 開発

```bash
npm run typecheck
npm run lint
npm test
```

`npm test` は本番ビルドを行い、HTTPS の口から認可や遮断を確かめます（AI は偽のサーバに置き換えます）。`npm test` と `npm run build` は、`npm run eye` を止めてから実行してください。プルリクエストでは GitHub Actions が同じ確認をします。

| パス | 内容 |
|---|---|
| `app/eye`, `app/console` | iPhone 用と Mac 用の画面 |
| `app/api` | ペアリング、映像の中継、判断、音声の API |
| `components` | 画面の部品（カメラ、枠、仮想ロボット、操作） |
| `lib/server` | 認可、状態の共有、VLM への依頼と検証 |
| `lib/plan.ts`, `lib/watch.ts`, `lib/voice.ts` | 計画の検証、見張りの判定、音声の検査（AI を使わない部分） |
| `scripts/eye.mjs` | HTTPS プロキシ、Next.js、whisper の起動 |
| `scripts/public-path.mjs` | LAN に出すパスの許可リスト |
| `tests` | テスト |

使用技術: Next.js 16 / React 19 / Tailwind CSS 4 / TypeScript

## ライセンス

[MIT License](LICENSE)

AI モデルと VOICEVOX は本リポジトリに含まれず、それぞれの利用規約に従います。音声は「VOICEVOX:ずんだもん」を使用しています。

iPhone は Apple Inc. の商標です。本プロジェクトは Apple Inc. とは関係がなく、承認や後援を受けたものではありません。
