# DSH Remote Mobile

在鸿蒙 DSHM 里联系其他 DeepSeek Harness 设备。手机和电脑向同一个 DSH Remote 中心建立出站连接。只有中心需要一个可达地址，支持复用 Sakura FRP 的 TCP 隧道。

```
电脑 A  ←→  中心 B  ←→  手机 C
                 ↕
            B 上的 DSH
```

## 手机安装

1. DSHM 的「设置 → 插件 → 安装插件」中粘贴 `https://github.com/jensentsts/dsh-remote-mobile`，安装后重新打开 DSHM。
2. 进入 DSH 内的「设置 → 远程互联」。将电脑给这台手机生成的整段配对码粘贴到输入框，选择「配对并连接」。
3. 点「检测连接」，然后点电脑名。可新建会话，继续已有的手机会话，读取最近对话，切换自动、排队、插话，回答对端提问。
4. 也可以在手机对话里让大肥鱼「用 mobile_remote 检测设备，再列出工作站上的手机会话」。电脑端用 `remote_worker_prompt`，peer 填手机节点名。发消息会由目标 DSH 的模型和工具处理。

每台设备拥有单独的身份。手机只能列出该手机发起的远端会话，初次连接时列表为空属正常现象。消息提交成功代表对端收到任务，生成仍可能在继续。发送后界面短时刷新，可随时手动刷新。系统冻结手机进程期间可能离线，回到前台后点「重新连接」。

## 自建中心与授权

需要支持 DSHR2、`relay.*`、`agent.note` 的 [DSH Remote](https://github.com/jensentsts/dsh-remote-plugin) 实例。先在电脑和中心上配置好各自的控制端与接收端。中心的服务器启用 `relayEnabled`，每台设备注册自己的 mesh 名字，`acceptInbound: true`，`targetPort` 设为本机 DSH Remote 服务器的环回端口。中心自身也要作为目标时，用自己的 mesh 身份连回本机中心。FRP 只转发中心的 DSH Remote TCP 端口。

在可信电脑上准备下述 JSON。每个公钥采用原始 32 字节的标准 Base64。hub.pin 是中心服务器的公钥，每台电脑的 server 是其接收服务公钥，controller 是该电脑发起会话的客户公钥。

```json
{
  "node": "DSHM",
  "hub": {"host":"hub.example.org","port":12345,"pin":"HUB_PUBLIC_KEY"},
  "peers":[
    {"name":"desktop","server":"DESKTOP_SERVER_PUBLIC","controller":"DESKTOP_CLIENT_PUBLIC"},
    {"name":"center","server":"CENTER_SERVER_PUBLIC","controller":"CENTER_CLIENT_PUBLIC"}
  ]
}
```

在仓库根目录运行 `node tools/pair-device.mjs public-input.json ../private-phone`，目标目录须为新目录。将 phone-private.txt 私下交给手机，保管好原件。phone-public.json 提供三个公钥，合并时保留原有配置中的其他设备。

- 中心的 `dsh-remote-server.config.authorizedPeers` 加入手机节点，`peerPublicKey` 用 mesh，`maxPermission` 设为 1，`allowedOps` 仅含 relay.register、relay.open、relay.accept、relay.write、relay.close、relay.status。其 relayTargets 列出可达的电脑名，各电脑对应的 mesh 授权行也要将手机节点加入 relayTargets。
- 目标电脑的 `authorizedPeers` 加入独立的 DSHM-controller，`peerPublicKey` 用 controller，`maxPermission` 设为 3，`allowedOps` 仅含 sysinfo、agent.sessions、agent.events、agent.ensure、agent.note、agent.prompt、agent.interrupt，`relayTargets` 为空。中心兼作目标时也执行这一步。
- 电脑的 `dsh-remote-client.config.peers` 新增手机节点。relayTarget 与手机节点名一致，peerPublicKey 用 server，privateKeyFile 指向本机控制端私钥，maxPermission 为 3。host/port 采用该电脑连接中心的地址。双方使用各自的配对密钥验证对端。

新配对允许驱动目标 Agent，Agent 可使用的资源由目标 DSH 会话权限决定。配对码包含手机身份私钥，请勿通过聊天、工单或公共仓库分享。解除配对会清除应用本地记录。旧码泄露或手机丢失时，请在中心和各目标移除对应的 mesh 和 controller 授权与手机公钥后重新配对。

## 实现与验证范围

纯 JavaScript，使用 DSHM 内置 Node 和 DSH 服务。lib 复用 DSH Remote 0.5.3 的 link、mesh、server r29。手机接收服务仅监听 127.0.0.1，按固定列表收发会话。无独立应用、后台常驻服务或原生扩展。

鸿蒙 7 DSHM 实机已通过 FRP 中心检测到两台在线电脑。桌面发往模拟手机的反向连接也已通过。手机系统的后台保活取决于系统设置。

0.1.1 把首次建连（含鉴权）和复用通道后的请求往返时间分开显示。会话刷新采用增量读取，仅在本机内存保留最近的消息。更新时覆盖安装并重开 DSHM，保留现有配对。

MIT License
