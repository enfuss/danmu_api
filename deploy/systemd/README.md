# Node 部署的诊断数据与日志上限

为 `danmu-api.service` 启用独立的 systemd 日志命名空间。现有系统服务的定义和 Caddy 配置继续沿用。应用本地的三份诊断快照合计最多约 10.2 MB，另为原子写入保留约 10 MB 临时空间。独立 journal 将持久日志和启动阶段的临时日志预算分别设为 16 MiB 和 8 MiB，单份文件最多 1 MiB，留出日志轮转空间。收藏和本地弹幕属于业务数据。

在目标机器的 Git 仓库根目录安装配置并重启服务：

```sh
sudo install -D -m 0644 deploy/systemd/danmu-api.service.d/diagnostics.conf /etc/systemd/system/danmu-api.service.d/diagnostics.conf
sudo install -D -m 0644 deploy/systemd/journald@danmu-api.conf.d/diagnostics.conf /etc/systemd/journald@danmu-api.conf.d/diagnostics.conf
sudo systemctl daemon-reload
sudo systemctl restart systemd-journald@danmu-api.service
sudo systemctl restart danmu-api.service
```

查看新日志及占用：

```sh
sudo journalctl --namespace=danmu-api -u danmu-api -n 100 --no-pager
sudo journalctl --namespace=danmu-api --disk-usage
```

迁移前已进入系统默认 journal 的旧日志仍按系统自己的保留策略处理。
