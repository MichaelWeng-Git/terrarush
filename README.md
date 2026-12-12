# TerraRush — GitHub Pages 发布包

当前版本：d104561ccb4f7e5b

这是可直接发布的静态游戏，包含实际游戏、3D 地图和运行所需资源。游戏源文件原样复制；不包含编辑工程、历史备份或开发截图。

## 发布

1. 解压 ZIP，把里面的内容放到 GitHub 仓库的根目录。根目录应直接看到 index.html、play.html、map.html 和 releases 文件夹。不要只上传 ZIP，也不要再套一层 github-pages 文件夹。
2. 在仓库 Settings → Pages 中，选择 Deploy from a branch，再选择 main 和 / (root)，保存。
3. 等待 GitHub 的发布完成，打开 Pages 显示的网址。网址根目录是游戏；map.html 是可旋转地图。

完整资源有 109 个文件，建议使用 GitHub Desktop 或 Git 上传，以免网页批量上传漏文件。代码无须安装依赖或运行构建。

## 后续更新

本地继续编辑 TerraRush 后，重新运行 tools/package-github-pages.mjs，上传新生成发布包的内容。所有运行文件位于带内容版本号的 releases/d104561ccb4f7e5b/ 内，避免新旧资源混用。更新根目录入口时保留完整 releases 文件夹。

现有电脑本地试玩记录不会自动同步到新域名；游戏仍按浏览器保存在本机。

资源来源和许可说明随 assets 保留。此包是完整游戏的发布文件，不是可自由转售的素材包。

GitHub 官方步骤：https://docs.github.com/en/pages/getting-started-with-github-pages/creating-a-github-pages-site
