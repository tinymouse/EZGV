# 《EZ 画像管理》

《EZ 画像管理》は、Windows デスクトップで使える「画像管理ツール」です。

![主画面](res/image/MainWin.png)

多量の画像ファイルをサムネイル一覧で確認しながら、ラベル設定、リネーム、リサイズ、移動や削除などできます。

## 主な特徴

《EZ 画像管理》は、以下のような特徴があります。

- 指定したフォルダおよび下層のフォルダにある画像ファイルを一覧表示する

- 「ファイル名」「ファイル日時」などの順に並替、さらにドラッグ＆ドロップで「手動」で任意の順に並替できる

- 予め用意した「ラベル（タグ）」を画像ごとに設定できる。ラベルを指定して一覧表示を絞込できる

- 選択したファイルを別フォルダに「移動」したり「削除」できる  
  複数のファイルを選択して「全画面表示」したとき、2 つの画像を左右に並べて表示して、比較しながら「移動」「削除」できる

- 選択したファイルに対して「リネーム」「分割」「リサイズ」「ウォーターマーク追加」できる

- 選択したファイルを FTP サーバに「アップロード」できる

## 動作環境

《EZ 画像管理》は、以下の環境で動作を確認しています。

- Windows 11 (64 ビット)

## 入手先

《EZ 画像管理》は、以下のウェブページからダウンロードできます。

- GitHub (https://github.com/tinymouse/EZGV/releases)

## インストール方法

配布ファイルは、インストーラになっています。実行して、指示に従ってインストールを進めて下さい。

## アンインストール

アンインストールするには、Windows の《設定》の《インストールされているアプリ》を使用して下さい。

## 連絡先

不具合などあれば、以下に発言して下さい。

- GitHub (https://github.com/tinymouse/KakeiboApp/issues) 

## ライセンス・免責

- 《EZ 画像管理》は《フリーソフトウェア》です。
- 著作権は Tiny Mouse が保有します。
- 《EZ 画像管理》の使用によって生じた損害について、Tiny Mouse は補償の義務を負わないこととします。
- 要望にはできる限り応えるつもりですが、必ずしも対応するとは限りません。

## 開発環境

《EZ 画像管理》は、以下の環境で開発しました。

- Visual Studio Code (https://code.visualstudio.com/)

- Electron (https://www.electronjs.org/)

併せて、以下のライブラリを使用しています。

- google/generative-ai (https://www.npmjs.com/package/@google/generative-ai)
- basic-ftp (https://www.npmjs.com/package/basic-ftp)
- electron-log (https://www.npmjs.com/package/electron-log)

配布ファイルを作成するために、以下のツールを利用しました。

- electron-builder (https://www.electron.build/)
- electron-updater (https://www.npmjs.com/package/electron-updater)
