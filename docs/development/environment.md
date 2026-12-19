# 开发环境

Node.js 24、npm、Git。J00 本机基线为 Windows x64、Node.js 24.22.3、npm 12.2.3、Git 2.56.1。TypeScript 6.0 和 typescript-eslint 8 由工作区锁定。主机工具安装到用户环境，项目依赖由根目录 npm Workspaces 管理。

```sh
node --version
npm --version
npm ci --ignore-scripts
npm run check
```

在 Windows PowerShell 脚本执行受限时可使用 `npm.cmd`。在有本地依赖改动时先留存改动，`npm ci` 会按锁文件重新安装。运行 [测试说明](testing.md) 中的单项命令定位失败。
