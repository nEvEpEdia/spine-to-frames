# 贡献指南 / Contributing

感谢愿意改进这个工具。仓库很小，规则也很短。

## 环境

- Windows 10 / 11
- 不需要安装 SDK：`build.ps1` 直接调用系统自带的 .NET Framework 编译器

## 本地构建

```powershell
powershell -ExecutionPolicy Bypass -File .\build.ps1
```

产物在 `dist/`：

- `dist/SpineToFrames/`：可直接运行的目录
- `dist/SpineToFrames-Portable_v<version>.zip`：发布用压缩包

只改前端时，可以用任意静态服务器托管 `src/web` 快速看效果，但
`index.html` 里的 `{{TOKEN}}` 需要被替换成一个字符串，否则界面里的
`/api/*` 请求会被启动器拒绝。

## 代码约定

- 前端：原生 HTML / CSS / ES Module，不引入构建工具、包管理器或框架。
- 启动器：`Launcher.cs` 必须保持 **C# 5** 语法（不用字符串内插、`?.`、
  表达式体成员、`nameof`），因为 Windows 自带的 csc 4.0.30319 只支持到 C# 5。
- 界面文案使用简体中文；代码注释和文档中的标识符使用英文。
- 不要提交 `dist/`、`outputs/`、`.zip` 或测试素材。

## 提交信息

使用 Conventional Commits 风格的简短前缀，例如：

```
feat: 支持 Spine 4.3 的物理约束
fix: 修正预乘 Alpha 下的边缘发灰
docs: 补充批量导出的目录结构说明
```

## 发布流程

1. 更新 `VERSION` 与 `docs/CHANGELOG.md`
2. 提交并打 tag：`git tag v1.3.0 && git push origin v1.3.0`
3. GitHub Actions 自动构建并附加压缩包到 Release
