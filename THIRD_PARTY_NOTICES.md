# Third-party notices · 第三方许可

Janus uses the [MIT license](LICENSE). Each of the eight JavaScript Actions includes the following packages. Their full copyright and license notices are appended to each distributed `actions/<name>/dist/index.cjs` by the [bundler](scripts/build-actions.mjs).

Janus 自身采用 [MIT 许可](LICENSE)。八个 JavaScript Action 均打包下列依赖。[构建脚本](scripts/build-actions.mjs)会在每份 `actions/<name>/dist/index.cjs` 末尾附上各依赖完整的版权声明和许可原文。

| Package · 包名       | Version · 版本 | License · 许可 |
| -------------------- | -------------- | -------------- |
| ajv                  | 8.20.0         | MIT            |
| fast-deep-equal      | 3.1.3          | MIT            |
| fast-uri             | 3.1.9          | BSD-3-Clause   |
| json-schema-traverse | 1.0.0          | MIT            |
| yaml                 | 2.9.1          | ISC            |

This inventory covers bundled code. The [lockfile](package-lock.json) also lists tooling and dependencies outside the bundles. After upgrading dependencies, review the actual build inputs and notices before updating the table.

此表仅列入实际打包的代码。[锁文件](package-lock.json)还包含开发工具及未打包的依赖。升级依赖后，先核对实际构建输入和声明，再更新此表。
