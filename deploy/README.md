# 单机部署

公开发布前在构建环境设置 `SITE_URL` 为正式 HTTPS 站点根地址。解压后先核对 `frontend/dist/feed.xml` 和 `frontend/dist/sitemap.xml` 中的链接，包含本地回环地址的包仅供预验收。Windows 主机可从仓库根目录运行 `python release.py` 同时生成两种包。服务器只需要 Linux 包。

在本地或持续集成环境构建，目标主机为 Linux x86-64。前端目录运行 `npm ci` 和 `npm run build`。在后端目录用 Bash 运行 `CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -o bin/misaka-api .`。部署包保留 `frontend/dist`、`backend/bin/misaka-api`、`backend/catalog.json` 与 `deploy` 的相对目录，确保二进制有执行权限。

手动构建后，在仓库根目录执行 `python3 -c "from release import package_linux; package_linux('misaka-lab-linux-amd64.tar.gz')"` 生成含 `deploy/files.json` 的完整包。解压到新的独立目录。先从可信渠道核对压缩包的 SHA-256。包内清单用于发现漏解压、文件改动和旧资源混入，无法证明包的来源。

## 首次启动与核对

从解压后的 `deploy` 目录运行下列命令。首次安装使用独立项目名 `misaka-lab`。已有实例先用 `docker compose ls` 确认原项目名，后续所有 `-p` 参数沿用原值，以免切换到空卷。确认本机 18473 端口空闲后启动。

```bash
python3 check.py --files-only
docker compose -p misaka-lab config --quiet
docker compose -p misaka-lab up -d
docker compose -p misaka-lab ps
python3 check.py
```

检查脚本需要 Python 3.9 或更高版本，仅使用标准库。它通过本机 18473 端口读取目录、每篇详情、搜索索引和公开文件，与解压目录逐项比对。遇到 502 时先检查容器日志，等接口就绪后再运行。发布前用 `python3 check.py --origin https://lab.example.org` 核对 `robots.txt` 中的站点地图地址，把示例域名换成实际域名。此项不访问公网。另行核对公网证书、域名解析和实际页面。

宿主机现有 Nginx 负责证书和公网入口，仅在确认切换时让目标站点反代到本地端口。归档站保持独立。

## 更新与回退

1. 保留旧版本目录，将新包解压到新的独立目录。先核对包的校验和、正式域名和配置。记录当前项目名、镜像版本及数据卷，留出短暂停机时间。
2. 更新前备份并验证 SQLite 副本。接口启动会执行表结构迁移并补齐缺失的目录记录。已有标题会保留，若与新包不一致，先核对修改来源，再决定如何迁移。
3. 在新版 `deploy` 目录核对配置后运行 `docker compose -p misaka-lab up -d --force-recreate`，让容器重新挂载新版目录、接口程序和配置。运行 `python3 check.py` 并核对首页和文章直达链接。
4. 如果核对失败，暂停切换。数据库仍兼容时，在旧版 `deploy` 目录用相同项目名执行上一步的重建命令，再按旧包核对。若旧版不兼容新表结构，先停写并保留故障现场，验证备份后再安排恢复。不要执行 `down -v`。

前端和接口的内存限制是初始预算，发布前需实测。数据库放在独立的 `lab-data` 卷中，不使用其他应用的数据库。更新前用 SQLite 在线备份或停写后备份，不要删除持久卷。
