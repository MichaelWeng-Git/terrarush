# TerraRush — 网站发布包

当前版本：206737ba55b289cf

这是可直接发布的游戏前端，包含实际游戏、3D 地图和运行所需资源。选图和地图入口都需要登录。此包不包含编辑工程、历史备份、数据库管理凭据或开发截图。

正式网址：https://terrarush.vercel.app/

Vercel 已连接 MichaelWeng-Git/terrarush 的 main 分支，后续推送发布包即可自动部署。

## 发布

1. 发布前依次应用账号与排行榜迁移和 截至 202612220001_google_display_names.sql 的数据库更新。使用项目上传工具更新版本，旧版入口会跳转到受登录保护的当前版本。
2. 在仓库 Settings → Pages 中，选择 Deploy from a branch，再选择 main 和 / (root)，保存。
3. 等待 GitHub 的发布完成，打开 Pages 显示的网址。网址根目录是游戏；map.html 是可旋转地图。

完整资源有 149 个文件，建议使用 GitHub Desktop 或 Git 上传，以免网页批量上传漏文件。代码无须安装依赖或运行构建。

## 后续更新

本地继续编辑 TerraRush 后，重新运行 tools/package-github-pages.mjs，上传新生成发布包的内容。所有运行文件位于带内容版本号的 releases/206737ba55b289cf/ 内，避免新旧资源混用。更新根目录入口时保留完整 releases 文件夹。

新玩家首次登录时使用 Google 显示名。已注册的玩家沿用已有名字。浏览器保留本地最佳成绩和已装备的外观。Distance 排行榜与 Garage 共用每位玩家的历史累计里程。

根目录 account-config.json 只允许放公开服务地址、公开 publishable/anon key 和登录方式；绝不可放 secret/service_role key。默认 enabled:false，接通独立账号服务并完成数据库及登录配置后才能启用。未启用时无法进入选图和比赛。

资源来源和许可说明随 assets 保留。此包是完整游戏的发布文件，不是可自由转售的素材包。

GitHub 官方步骤：https://docs.github.com/en/pages/getting-started-with-github-pages/creating-a-github-pages-site
