# Revue Searcher · 少女☆歌剧台词搜索器

[在线搜索](https://2ertwo.github.io/revue-searcher/) · [TV 第 5 集歌词](https://2ertwo.github.io/revue-searcher/?ep=ep05&type=song) · [剧场版「列车」](https://2ertwo.github.io/revue-searcher/?ep=movie&q=列车)

收录 TV 第 1 至 12 集和 2021 年剧场版，不含总集篇及特典。所有搜索在浏览器本地完成，不需要连接视频目录。截图保留原画幅，并单独叠加当前条目的简体中文字幕。

| 作品 | 对白 | 歌词 | 字卡 | 合计 |
| --- | ---: | ---: | ---: | ---: |
| TV 全 12 集 | 3,018 | 412 | 112 | 3,542 |
| 2021 剧场版 | 1,383 | 230 | 73 | 1,686 |
| 总计 | 4,401 | 642 | 185 | 5,228 |

## 使用

在线版无需安装。若要在本地使用，克隆本仓库后用 Node.js 22.21 或兼容版本依次运行 `npm ci` 和 `npm run build`，然后直接打开 `dist/index.html`。如浏览器限制本地文件的图片复制，可运行 `npm run preview -- --port 4174` 并打开 <http://127.0.0.1:4174/>。

- “全部作品”可切换为 TV 全集、某一集、2021 剧场版。关键词、对白／歌词／字卡、排序、收藏页里的筛选和随机抽取均可搭配使用。
- 试搜“舞台少女”“我懂的”“再生产”或“列车”。用空格组合关键词。连续输入至少四个字符时也会匹配同一集、同一类型、间隔不超过三秒的相邻两句。
- 按 `/` 聚焦搜索框。点开截图后用左右键查看本集原剧情的上下句，按 Esc 退出。收藏保存在当前浏览器的站点数据中，旧版第 1 集收藏可自动沿用。
- 复制地址栏链接可分享关键词、集数和类型。`ep` 可取 `tv`、`ep01` 至 `ep12`、`movie`，`type` 可取 `line`、`song`、`title`。
- `npm run dev` 启动开发服务器，`npm test` 检查全部条目的时间轴、WebP 文件、分辨率与检索，`npm run build` 生成独立的 `dist/` 静态目录。构建时自动合并 13 个索引，资源路径支持子目录。

## 部署到 GitHub Pages

本项目使用相对路径，支持个人主页根目录和项目子目录。GitHub 只需要已生成的 `public/`、源代码、脚本、测试、锁文件和工作流，构建时无需片源、FFmpeg 或 GPU。原片、字幕源文件、缓存和本地 ZIP 均已加入忽略列表。

1. 在项目根目录运行 `npm ci` 和 `npm run check:pages`。检查会验证全部资源、相对路径和 1 GB 容量限制，拒绝意外文件。可运行 `npm run preview:pages`，在 [模拟的项目子目录](http://127.0.0.1:4175/revue-searcher/) 验证效果。
2. 确认可以公开分发截图、字幕和歌词后，将代码和 `public/` 一并放入目标仓库的默认分支。无需提交 `dist/`。在仓库 **Settings → Pages → Build and deployment → Source** 选择 **GitHub Actions**。
3. 在 **Actions → Publish Revue Searcher → Run workflow** 选择默认分支并运行。工作流仅手动触发，校验成功后上传 `dist/` 并在部署任务中显示站点地址。普通提交不会自动发布。

遵循 [GitHub Pages 用量限制](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits) 和 [自定义工作流说明](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages)。重新大量生成图片时留意 Git 历史体积，避免重复提交整批二进制资源。

若要离线备份或交给其他静态托管服务，在构建完成后用 PowerShell 7 运行 `./scripts/package-site.ps1`。它会校验并生成 `release/revue-searcher.zip` 及 SHA-256 校验文件。解压后根目录直接包含 `index.html`。

## 批量提取

使用本地 [DMG&MH&VCB-Studio] TV 和 [VCB-Studio] 剧场版的 24000/1001 帧率片源与配套 ASS 字幕。需要 Windows 的微软雅黑和带 libass、libwebp 的 FFmpeg，已验证 2025-08-25 full build。第 1 集的独立脚本还使用 FFV1。

```powershell
$root = 'D:\媒体\少女歌剧' # 替换为本地片源根目录
# 已有第 1 集时只需要运行下面的批处理
node scripts/batch.mjs $root
npm test
npm run build
```

- 批处理默认按顺序提取 TV 第 2 至 12 集及剧场版。可指定部分作品，例如 `node scripts/batch.mjs $root ep05 movie`。再次执行会检查索引和图片，跳过完整的作品，中断的作品从该集开头重新提取。更换片源或截图样式后追加 `--force`。只检查字幕用 `--plan`。
- 默认尝试 NVIDIA 硬件解码，失败后自动改用 CPU。追加 `--cpu` 可直接用 CPU。进度和日志分别保存在 `.cache/progress.json` 和 `.cache/batch.log`。
- 需要重新生成第 1 集和首页横幅时，单独运行 `node scripts/episode.mjs $root`。替换视频但保留原字幕时需先移走对应的 `.cache/ep01-*` 缓存。只更新该集人工选帧可追加 `--stills-only`。
- 每条字幕在四分之一、二分之一和四分之三处选取候选帧，结合亮度和边缘信息挑选。第 1 集部分画面单独调整。特效叠层去重，保留不同时刻的重复歌词。电影有 5 句对白及 2 句歌词仅提供英文字幕，沿用同片对应台词的中文译文并支持英文检索。
- TV 为 1920×1080，剧场版为 1920×804，WebP 质量 82。缩略图分别为 480×270 与 480×202，质量 75。索引时间单位是毫秒。原视频、声音和中间文件不会打包到网页。

本项目为非官方同人作品。动画、字幕和歌词的权利归各自权利人。标题字使用 Noto Serif SC 子集。第三方许可见 [字体许可](public/Font-LICENSE.txt) 和 [其他依赖许可](public/Third-party.txt)。
