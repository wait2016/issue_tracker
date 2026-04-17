## Lighthouse 自动部署（方案3）

本方案使用 `GitHub Actions + SSH + Docker`，实现：
- 推送到 `main` 自动部署后端
- 手动触发工作流（`workflow_dispatch`）
- 服务器侧自动构建镜像、重建容器、健康检查

### 1) 已添加文件

- `.github/workflows/deploy-lighthouse.yml`
- `ops/deploy_ngpm_api.sh`

### 2) GitHub Secrets 配置

在仓库 `Settings -> Secrets and variables -> Actions` 中添加：

必填：
- `LIGHTHOUSE_HOST`：服务器公网 IP（如 `150.158.188.141`）
- `LIGHTHOUSE_USER`：SSH 用户（通常 `root`）
- `LIGHTHOUSE_SSH_KEY`：私钥内容

建议填：
- `LIGHTHOUSE_PORT`：SSH 端口（默认 `22`）
- `DEPLOY_PATH`：远程目录（默认 `/root/issue-tracker-ci`）
- `HOST_PORT`：API 对外端口（默认 `6002`）
- `APP_NAME`：容器名（默认 `ngpm-api`）
- `MYSQL_CONTAINER_NAME`：MySQL 容器名（默认 `ngpm-mysql`）

数据库（推荐显式配置）：
- `DB_HOST`
- `DB_PORT`
- `DB_USER`
- `DB_PASSWORD`
- `DB_NAME`

应用：
- `JWT_SECRET`
- `FRONTEND_ORIGIN`（如 `*`）
- `AUTO_REMINDER_INTERVAL_MS`（默认 `60000`）
- `AUTO_ESCALATE_AFTER_REMINDERS`（默认 `3`）

邮件（要启用真实催促邮件必须配置）：
- `SMTP_HOST`
- `SMTP_PORT`（常见 `465` 或 `587`）
- `SMTP_SECURE`（`true/false`）
- `SMTP_USER`
- `SMTP_PASS`
- `FROM_EMAIL`（如 `问题跟踪系统 <alert@example.com>`）


> 若不填 `DB_HOST/DB_PASSWORD`，脚本会尝试从 `ngpm-mysql` 容器自动探测。

### 3) 触发方式

- 自动：向 `main` push 且变更了 `server/**` 或部署脚本
- 手动：GitHub Actions 页面点击 `Deploy Backend To Lighthouse` 的 `Run workflow`

### 4) 验证

部署成功后，检查：
- `http://<LIGHTHOUSE_HOST>:<HOST_PORT>/api/health`

期望返回：
- `{ "ok": true }`

### 5) 回滚建议

如果新版本异常，可在服务器执行：

```bash
docker logs --tail 200 ngpm-api
docker ps -a --filter name=ngpm-api
```

必要时临时回滚到上一个镜像标签（建议后续将镜像标签改为 commit sha）。
