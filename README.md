# TerraRush — 网站发布包

当前版本：1b8f3f98c841dac1

这是可直接发布的游戏前端，包含实际游戏、3D 地图和运行所需资源。游戏源文件原样复制；不包含编辑工程、历史备份、数据库管理凭据或开发截图。

正式网址：https://terrarush.vercel.app/

Vercel 已连接 MichaelWeng-Git/terrarush 的 main 分支，后续推送发布包即可自动部署。

## 发布

1. 解压 ZIP，把里面的内容放到 GitHub 仓库的根目录。根目录应直接看到 index.html、play.html、map.html 和 releases 文件夹。不要只上传 ZIP，也不要再套一层 github-pages 文件夹。
2. 在仓库 Settings → Pages 中，选择 Deploy from a branch，再选择 main 和 / (root)，保存。
3. 等待 GitHub 的发布完成，打开 Pages 显示的网址。网址根目录是游戏；map.html 是可旋转地图。

完整资源有 113 个文件，建议使用 GitHub Desktop 或 Git 上传，以免网页批量上传漏文件。代码无须安装依赖或运行构建。

## 后续更新

本地继续编辑 TerraRush 后，重新运行 tools/package-github-pages.mjs，上传新生成发布包的内容。所有运行文件位于带内容版本号的 releases/1b8f3f98c841dac1/ 内，避免新旧资源混用。更新根目录入口时保留完整 releases 文件夹。

游客最好成绩按浏览器保存，现有本机记录不会自动上传。启用在线账号后，登录玩家的新比赛可提交在线排行榜。

根目录 account-config.json 只允许放公开服务地址、公开 publishable/anon key 和登录方式；绝不可放 secret/service_role key。默认 enabled:false，接通独立账号服务并完成数据库及登录配置后才能启用。未启用时仍可游客游玩，界面会说明在线服务不可用，不显示虚构榜单。

资源来源和许可说明随 assets 保留。此包是完整游戏的发布文件，不是可自由转售的素材包。

GitHub 官方步骤：https://docs.github.com/en/pages/getting-started-with-github-pages/creating-a-github-pages-site
