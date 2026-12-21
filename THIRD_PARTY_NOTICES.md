# Third-party notices

The code of this project is under the MIT license in `LICENSE`. What follows comes from
others and keeps its own terms.

## Sample model

- File: `public/sample/marble_bust.glb`, the surface (positions and triangles, unchanged) of
  "Marble Bust 01" by Rico Cilliers, from <https://polyhaven.com/a/marble_bust_01>. The textures,
  normals and texture coordinates are left out.
- License: CC0 1.0 Universal, as all models on Poly Haven, <https://polyhaven.com/license>.

## meshoptimizer

- Its decoder reads glTF files with meshopt compression, in the page and on the command line.
- License: MIT, Copyright © 2016-2026 Arseny Kapoulkine. <https://github.com/zeux/meshoptimizer>

## Draco

- The decoder of the package `draco3d` reads glTF files with Draco compression, in the page and on
  the command line. Unchanged.
- License: Apache License 2.0, Copyright The Draco Authors. <https://github.com/google/draco>,
  <https://www.apache.org/licenses/LICENSE-2.0>

## client-zip

- Bundled into the built page to write archives of cameras and pictures.
- License: MIT, Copyright © David Junger. <https://github.com/Touffy/client-zip>

## fdlibm

- `src/core/trig.ts` is ported from fdlibm, <https://www.netlib.org/fdlibm/>: the sine, cosine
  and arc tangent, and the reduction of angles by π/2. It goes into the built page and the
  command line. Its notice:

```
Copyright (C) 1993 by Sun Microsystems, Inc. All rights reserved.

Developed at SunSoft, a Sun Microsystems, Inc. business.
Permission to use, copy, modify, and distribute this
software is freely granted, provided that this notice
is preserved.
```

## three.js

- Bundled into the built page to draw the 3D view.
- License: MIT, Copyright © 2010-2026 three.js authors. <https://github.com/mrdoob/three.js>
