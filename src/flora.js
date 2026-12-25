// Rysowanie drzew i kamieni kontynentów. Blisko gracza stoją dokładne, dalej proste, a daleki las widać już tylko w kolorze terenu.
// Które drzewo jest dokładne, rozstrzyga shader z odległości od gracza, dlatego żadne nie znika ani nie rysuje się podwójnie.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { FLORA, OBSTACLES, OBSTACLE_VARIANTS, VIEW } from './config.js';
import { lowPolyMaterial, paint, rng } from './lowpoly.js';

const KINDS = Object.keys(OBSTACLES), SMALL = FLORA.tile, BLOCK = VIEW.treeBlock, TILE = SMALL * BLOCK;

// Te same bryły co w makePine(), makeOak() i makeRock(), ale z kilku ścianek.
function simpleShapes() {
  const random = rng(5), cone = (w, h, y, hex = '#3f6b3a') => paint(new THREE.ConeGeometry(w, h, 5, 1, true).translate(0, y, 0), hex, random);
  const ball = (r, x, y, z, hex, flat = 0.85) => paint(new THREE.IcosahedronGeometry(r, 0).scale(1, flat, 1).translate(x, y, z), hex, random);
  const trunk = (w, h) => paint(new THREE.CylinderGeometry(w * 0.7, w, h, 4, 1, true).translate(0, h / 2, 0), '#5b3a26', random);
  return {
    pine: mergeGeometries([trunk(0.24, 1), cone(1.25, 1.5, 1.5), cone(1, 1.4, 2.35), cone(0.7, 1.3, 3.15)]),
    oak: mergeGeometries([trunk(0.28, 1.7), ball(1.35, 0.05, 2.45, 0, '#6f8f3c'), ball(0.95, 0.1, 3.1, 0.05, '#6f8f3c')]),
    rock: ball(0.7, 0, 0.2, 0, '#7d8794', 0.65),
    snowPine: mergeGeometries([trunk(0.24, 1), ...[[1.25, 1.5, 1.5], [1, 1.4, 2.35], [0.7, 1.3, 3.15]].map(([w, h, y], i) => cone(w, h, y, i ? '#cfdbe6' : '#7f9a92'))]),
    deadTree: mergeGeometries([paint(new THREE.CylinderGeometry(0.08, 0.2, 2.6, 4, 1, true).translate(0, 1.3, 0), '#8a7257', random), paint(new THREE.CylinderGeometry(0.03, 0.07, 1.7, 3, 1, true).rotateZ(1).translate(0, 1.8, 0), '#8a7257', random)]),
    bush: ball(0.48, 0, 0.26, 0, '#9a8d4c', 0.7),
  };
}

export function createFlora(scene, shapes, tileAt) {
  const eye = { value: new THREE.Vector2() }, nearRange = { value: new THREE.Vector3(-1, VIEW.treeNear, VIEW.treeNear + 0.001) }, farRange = { value: new THREE.Vector3(VIEW.treeNear, 0, 1) };
  // Drzewo poza swoim zakresem odległości zwija się do punktu, a na skraju widoku wyrasta stopniowo.
  // range: od jakiej odległości drzewo widać, od jakiej maleje i gdzie znika. Oba materiały mają ten sam shader.
  const ranged = (material, range) => {
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, { treeEye: eye, treeRange: range });
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nuniform vec2 treeEye;\nuniform vec3 treeRange;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>\nfloat treeAway = distance(instanceMatrix[3].xz, treeEye);\ntransformed *= step(treeRange.x, treeAway) * (1.0 - smoothstep(treeRange.y, treeRange.z, treeAway));`);
    };
    material.customProgramCacheKey = () => 'flora';
    return material;
  };
  const nearMaterial = ranged(lowPolyMaterial(), nearRange);
  const farMaterial = ranged(lowPolyMaterial(), farRange);
  const simple = simpleShapes(), tiles = new Map(); // klucz -> { x, z, meshes }
  const matrix = new THREE.Matrix4(), position = new THREE.Vector3(), scale = new THREE.Vector3(), rotation = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  const placeOf = (o) => matrix.compose(position.set(o.x, o.base, o.z), rotation.setFromAxisAngle(up, o.turn), scale.setScalar(o.scale));

  const close = KINDS.flatMap((kind, k) => Array.from({ length: OBSTACLE_VARIANTS }, (_, variant) => {
    const mesh = new THREE.InstancedMesh(shapes[k][variant], nearMaterial, 256);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    mesh.count = 0;
    scene.add(mesh);
    return { kind, variant, mesh };
  }));

  const partsOf = (tx, tz) => Array.from({ length: BLOCK * BLOCK }, (_, k) => [tx * BLOCK + (k % BLOCK), tz * BLOCK + Math.floor(k / BLOCK)]);
  function openTile(tx, tz) {
    const list = partsOf(tx, tz).flatMap(([a, b]) => tileAt(a, b)), meshes = [];
    for (const kind of KINDS) {
      const own = list.filter((o) => o.kind === kind);
      if (!own.length) continue;
      const mesh = new THREE.InstancedMesh(simple[kind], farMaterial, own.length);
      own.forEach((o, i) => mesh.setMatrixAt(i, placeOf(o)));
      const heights = own.map((o) => o.base), low = Math.min(...heights), high = Math.max(...heights) + 6;
      mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3((tx + 0.5) * TILE, (low + high) / 2, (tz + 0.5) * TILE), Math.hypot(TILE * 0.72, (high - low) / 2));
      mesh.receiveShadow = false;
      scene.add(mesh);
      meshes.push(mesh);
    }
    return { tx, tz, meshes };
  }
  function closeTile(key) {
    for (const mesh of tiles.get(key).meshes) {
      scene.remove(mesh);
      mesh.dispose(); // zwalnia macierze, a wspólny kształt zostaje
    }
    tiles.delete(key);
  }

  let nearX = Infinity, nearZ = Infinity;
  function gatherClose(pos) {
    const reach = VIEW.treeNear + VIEW.treeRefresh + 1;
    if (Math.hypot(pos.x - nearX, pos.z - nearZ) < VIEW.treeRefresh) return;
    [nearX, nearZ] = [pos.x, pos.z];
    const found = close.map(() => []);
    for (let tz = Math.floor((pos.z - reach) / SMALL); tz <= Math.floor((pos.z + reach) / SMALL); tz++)
      for (let tx = Math.floor((pos.x - reach) / SMALL); tx <= Math.floor((pos.x + reach) / SMALL); tx++)
        for (const o of tileAt(tx, tz)) if (Math.hypot(o.x - pos.x, o.z - pos.z) < reach) found[KINDS.indexOf(o.kind) * OBSTACLE_VARIANTS + o.variant].push(o);
    close.forEach(({ mesh }, n) => {
      mesh.count = Math.min(found[n].length, 256);
      mesh.visible = mesh.count > 0;
      for (let i = 0; i < mesh.count; i++) mesh.setMatrixAt(i, placeOf(found[n][i]));
      mesh.instanceMatrix.clearUpdateRanges();
      mesh.instanceMatrix.addUpdateRange(0, mesh.count * 16);
      mesh.instanceMatrix.needsUpdate = true;
    });
  }

  let doneX = Infinity, doneZ = Infinity, doneReach = 0;
  return {
    get stats() { return { tiles: tiles.size, close: close.reduce((sum, { mesh }) => sum + mesh.count, 0) }; },
    update(pos, distance, budget) {
      const start = performance.now(), reach = Math.min(VIEW.treeMax, distance * VIEW.treeShare);
      eye.value.set(pos.x, pos.z);
      farRange.value.set(VIEW.treeNear, 0.82 * reach, reach);
      gatherClose(pos);
      if (reach === doneReach && Math.hypot(pos.x - doneX, pos.z - doneZ) < VIEW.treeRefresh) return;
      const gap = (tx, tz) => Math.max(0, Math.hypot((tx + 0.5) * TILE - pos.x, (tz + 0.5) * TILE - pos.z) - TILE * 0.71), wanted = [];
      for (let tz = Math.floor((pos.z - reach) / TILE) - 1; tz <= Math.floor((pos.z + reach) / TILE) + 1; tz++)
        for (let tx = Math.floor((pos.x - reach) / TILE) - 1; tx <= Math.floor((pos.x + reach) / TILE) + 1; tx++)
          if (!tiles.has(tx * 65536 + tz) && gap(tx, tz) < reach + VIEW.treeRefresh) wanted.push([gap(tx, tz), tx, tz]);
      wanted.sort((a, b) => a[0] - b[0]);
      for (const [, tx, tz] of wanted) {
        for (const [a, b] of partsOf(tx, tz)) { // las liczymy po kawałku, więc duży blok może powstawać przez kilka klatek
          if (performance.now() - start >= budget) return;
          tileAt(a, b);
        }
        if (performance.now() - start >= budget) return;
        tiles.set(tx * 65536 + tz, openTile(tx, tz));
      }
      [doneX, doneZ, doneReach] = [pos.x, pos.z, reach];
      for (const [key, { tx, tz }] of tiles) if (gap(tx, tz) > reach + TILE) closeTile(key);
    },
  };
}
