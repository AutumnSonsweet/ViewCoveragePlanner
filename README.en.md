<div align="center">
  <img src="public/favicon.svg" width="96" alt="">
  <h1>View Coverage Planner</h1>
  <p>A ridge from the front, a peak from the side: it all depends on where you stand.</p>
  <p>
    <a href="https://autumnsonsweet.github.io/ViewCoveragePlanner/"><b>Try it</b></a> |
    <a href="README.md">简体中文</a>
  </p>
  <br>
  <img src="docs/en-desktop.png" width="720" alt="Twelve cameras cover 88.7% of the outside of a marble bust. The strip below shows what each camera sees">
</div>

<br>

Plans camera positions for a 3D model: as much of the surface as possible in as few pictures as possible, with a report of how much was covered and what was missed. Reads glTF/GLB, OBJ, PLY and STL, and exports cameras to Blender and COLMAP.

## Command line

You need Node 24. Run `npm ci` first.

```sh
# 12 cameras, written to model.vcp.json with a report in model.vcp.md
node src/cli/main.ts plan model.glb --views 12

# also export the cameras to model.vcp/
node src/cli/main.ts plan model.glb --export blender,colmap

node src/cli/main.ts --help
```

## Run locally

```sh
npm ci
npm run dev    # http://localhost:5173/
```

## License

The code is released under the [MIT License](LICENSE). See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for the sample model and third-party components.
