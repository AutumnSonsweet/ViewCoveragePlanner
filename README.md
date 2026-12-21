<div align="center">
  <img src="public/favicon.svg" width="96" alt="">
  <h1>视角覆盖规划器</h1>
  <p>横看成岭侧成峰，远近高低各不同。</p>
  <p>
    <a href="https://autumnsonsweet.github.io/ViewCoveragePlanner/"><b>在线使用</b></a> |
    <a href="README.en.md">English</a>
  </p>
  <br>
  <img src="docs/zh-desktop.png" width="720" alt="12 台相机拍到大理石胸像外表面的 88.7%，下面是每台相机看到的画面">
</div>

<br>

为三维模型规划相机位置：用尽量少的图拍到尽量多的表面，并报告拍到多少、哪里没有拍到。支持 glTF/GLB、OBJ、PLY 和 STL。相机参数可以导出给 Blender 和 COLMAP。

## 命令行

需要 Node 24，先执行 `npm ci`。

```sh
# 规划 12 台相机，写出 model.vcp.json 和报告 model.vcp.md
node src/cli/main.ts plan model.glb --views 12

# 另把相机参数导出到 model.vcp/
node src/cli/main.ts plan model.glb --export blender,colmap

node src/cli/main.ts --help
```

## 本地运行

```sh
npm ci
npm run dev    # http://localhost:5173/
```

## 许可

代码采用 [MIT 许可证](LICENSE)。示例模型和第三方组件的许可见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
