import * as THREE from 'three';

function texture(width, height, paint) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  paint(canvas.getContext('2d'));
  return new THREE.CanvasTexture(canvas);
}

function gloveGrain() {
  const map = texture(128, 128, ctx => {
    const pixels = ctx.createImageData(128, 128);
    let seed = 41;
    for (let i = 0; i < pixels.data.length; i += 4) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const grain = 110 + (seed >>> 27);
      pixels.data.set([grain, grain, grain, 255], i);
    }
    ctx.putImageData(pixels, 0, 0);
  });
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(4, 4);
  return map;
}

function residueMap(side) {
  // Stroke coordinates follow the back of the posed glove, with narrower traces where the fingers make contact.
  const strokes = side < 0 ? [
    [0.23, 0.73, 0.36, 0.57, 0.068, 0],
    [0.53, 0.67, 0.46, 0.51, 0.11, 0],
    [0.51, 0.58, 0.61, 0.44, 0.043, 1],
  ] : [
    [0.25, 0.71, 0.43, 0.62, 0.082, 0],
    [0.52, 0.70, 0.64, 0.41, 0.14, 0],
    [0.53, 0.56, 0.67, 0.33, 0.075, 1],
    [0.72, 0.54, 0.76, 0.43, 0.04, 1],
  ];
  return texture(192, 192, ctx => {
    const image = ctx.createImageData(192, 192);
    let seed = side < 0 ? 721 : 337;
    for (let i = 0; i < image.data.length; i += 4) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const grain = (seed >>> 24) / 255;
      const u = ((i / 4) % 192) / 191;
      const v = 1 - Math.floor(i / (192 * 4)) / 191;
      for (const [ax, ay, bx, by, width, channel] of strokes) {
        const dx = bx - ax, dy = by - ay;
        const length = Math.hypot(dx, dy);
        const offsetX = u - ax, offsetY = v - ay;
        const along = (offsetX * dx + offsetY * dy) / length ** 2;
        const across = (offsetY * dx - offsetX * dy) / length;
        const taper = Math.sin(Math.PI * THREE.MathUtils.clamp(along, 0, 1)) ** 0.48;
        const ridge = 0.024 * Math.sin(along * 9 + across * 31);
        const body = width * taper * (0.7 + 0.16 * Math.sin(along * 25)) - Math.abs(across - ridge);
        const broken = 0.12 + 0.61 * grain + 0.27 * Math.sin(across * 286 + along * 2) ** 2;
        const deposit = THREE.MathUtils.smoothstep(body + (grain - 0.72) * 0.033, 0, 0.033);
        image.data[i + channel] = Math.max(image.data[i + channel], 255 * deposit * broken * taper);
      }
      image.data[i + 3] = 255;
    }
    ctx.putImageData(image, 0, 0);
  });
}

function gloveFinish(side, bumpMap) {
  const material = new THREE.MeshPhysicalMaterial({
    color: 0x101214, roughness: 0.47, clearcoat: 0.17, clearcoatRoughness: 0.52,
    bumpMap, bumpScale: 0.0013,
  });
  const residue = { value: residueMap(side) };
  const mixed = { value: new THREE.Color(0x101214) };
  const pigment = { value: new THREE.Color(0x101214) };
  material.onBeforeCompile = shader => {
    shader.uniforms.gloveResidue = residue;
    shader.uniforms.mixedPaint = mixed;
    shader.uniforms.tracePigment = pigment;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 gloveResidueUv;\nvarying vec2 vGloveResidueUv;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGloveResidueUv = gloveResidueUv;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D gloveResidue;\nuniform vec3 mixedPaint;\nuniform vec3 tracePigment;\nvarying vec2 vGloveResidueUv;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec2 residueAmount = texture2D(gloveResidue, vGloveResidueUv).rg;
        diffuseColor.rgb = mix(diffuseColor.rgb, tracePigment, residueAmount.g * 0.50);
        diffuseColor.rgb = mix(diffuseColor.rgb, mixedPaint, residueAmount.r * 0.88);
      `)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.24, max(residueAmount.r, residueAmount.g * 0.55));
      `);
  };
  return {
    material,
    tint(mixColor, sourceColor) {
      mixed.value.set(mixColor);
      pigment.value.set(sourceColor);
    },
  };
}

function aimAt(joints, tip, destination) {
  const tipPosition = new THREE.Vector3(), jointPosition = new THREE.Vector3();
  const towardTip = new THREE.Vector3(), towardTarget = new THREE.Vector3(), axis = new THREE.Vector3();
  const twist = new THREE.Quaternion(), world = new THREE.Quaternion(), inverse = new THREE.Quaternion();
  for (let pass = 0; pass < 12; pass++) {
    for (const joint of joints) {
      joint.getWorldPosition(jointPosition);
      tip.getWorldPosition(tipPosition);
      if (tipPosition.distanceToSquared(destination) < 0.000015) return;
      towardTip.subVectors(tipPosition, jointPosition).normalize();
      towardTarget.subVectors(destination, jointPosition).normalize();
      axis.crossVectors(towardTip, towardTarget);
      if (axis.lengthSq() < 0.0000001) continue;
      twist.setFromAxisAngle(axis.normalize(), Math.min(towardTip.angleTo(towardTarget), 0.28));
      joint.parent.getWorldQuaternion(world);
      inverse.copy(world).invert().multiply(twist).multiply(world);
      joint.quaternion.premultiply(inverse);
    }
  }
}

function addCuff(group, wrist, along, material) {
  const sleeve = new THREE.Group();
  sleeve.position.copy(wrist).addScaledVector(along, -0.016);
  sleeve.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), along);
  group.add(sleeve);
  const clothMap = texture(96, 96, ctx => {
    ctx.fillStyle = '#777';
    ctx.fillRect(0, 0, 96, 96);
    for (let i = 0; i < 96; i += 3) {
      ctx.fillStyle = '#858585';
      ctx.fillRect(i, 0, 1, 96);
      ctx.fillStyle = '#737373';
      ctx.fillRect(0, i, 96, 1);
    }
  });
  clothMap.wrapS=clothMap.wrapT=THREE.RepeatWrapping;
  clothMap.repeat.set(4,12);
  const cloth = new THREE.MeshStandardMaterial({ color: 0x292a28, roughness: 0.91,
    bumpMap: clothMap, bumpScale: 0.002 });
  const profile = [[0.22,-0.98],[0.196,-0.78],[0.165,-0.52],[0.145,-0.31],[0.132,-0.08],[0.112,-0.045],[0.109,0],
    [0.112,0.026],[0.105,0.035],[0.092,0.026]];
  const wrap = new THREE.Mesh(new THREE.LatheGeometry(profile.map(p => new THREE.Vector2(...p)), 48), cloth);
  wrap.scale.z = 0.75;
  wrap.castShadow = true;
  sleeve.add(wrap);
  for (const [height, radius, thickness] of [[-0.045, 0.113, 0.006], [0.016, 0.108, 0.008]]) {
    const hem = new THREE.Mesh(new THREE.TorusGeometry(radius, thickness, 8, 48), material);
    hem.rotation.x = -Math.PI / 2;
    hem.scale.y = 0.75;
    hem.position.y = height;
    sleeve.add(hem);
  }
}

function prepareHand(card, gltf, side, finish, cuffFinish) {
  const hand = gltf.scene;
  const suffix = side < 0 ? 'L' : 'R';
  const bone = (id) => hand.getObjectByName(`${id}_${suffix}`);
  const along = new THREE.Vector3(-0.34 * side, 0.94, -0.08).normalize();
  const across = new THREE.Vector3(-0.94 * side, -0.34, 0.20);
  across.addScaledVector(along, -across.dot(along)).normalize();
  const back = along.clone().negate();
  const normal = across.clone().cross(back);
  hand.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(normal, across, back));
  hand.scale.setScalar(3.58);
  card.add(hand);
  const wrist = bone('Wrist');
  const wristAt = new THREE.Vector3(1.015 * side, -1.085, 0.124);
  const offset = card.worldToLocal(wrist.getWorldPosition(new THREE.Vector3()));
  hand.position.copy(wristAt).sub(offset);
  hand.traverse(child => {
    if (!child.isSkinnedMesh) return;
    child.material = finish;
    child.frustumCulled = false;
    child.castShadow = true;
    child.receiveShadow = true;
  });

  // Thumb pad goes onto the face; the four different finger lengths turn around the edge and support the back.
  const grip = [
    ['Thumb', 0.675, -0.715, 0.081, ['Distal', 'Proximal', 'Metacarpal']],
    ['Index', 0.78, -0.60, -0.066, ['Distal', 'Intermediate', 'Proximal']],
    ['Middle', 0.84, -0.68, -0.068, ['Distal', 'Intermediate', 'Proximal']],
    ['Ring', 0.88, -0.81, -0.066, ['Distal', 'Intermediate', 'Proximal']],
    ['Little', 0.91, -0.90, -0.028, ['Distal', 'Intermediate', 'Proximal']],
  ];
  for (const [name, x, y, z, joints] of grip) {
    const destination = card.localToWorld(new THREE.Vector3(side * x, y, z));
    aimAt(joints.map(joint => bone(`${name}_${joint}`)), bone(`${name}_Tip`), destination);
  }
  const point = new THREE.Vector3();
  card.updateWorldMatrix(true, false);
  hand.updateMatrixWorld(true);
  const worldToCard = card.matrixWorld.clone().invert();
  hand.traverse(mesh => {
    if (!mesh.isSkinnedMesh) return;
    const meshToCard = new THREE.Matrix4().multiplyMatrices(worldToCard, mesh.matrixWorld);
    const count = mesh.geometry.attributes.position.count;
    const uv = new Float32Array(count * 2);
    for (let i = 0; i < count; i++) {
      mesh.getVertexPosition(i, point).applyMatrix4(meshToCard);
      uv[i * 2] = (side * point.x - 0.59) / 0.66;
      uv[i * 2 + 1] = (point.y + 1.12) / 0.65;
    }
    mesh.geometry.setAttribute('gloveResidueUv', new THREE.BufferAttribute(uv, 2));
  });
  addCuff(card, wristAt, along, cuffFinish);
}

function paperStock() {
  const size = 384;
  const paper = texture(size, size, ctx => {
    const grain = ctx.createImageData(size, size);
    let seed = 351;
    const random = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < grain.data.length; i += 4) {
      const x = (i / 4) % size, y = Math.floor(i / (size * 4));
      const cloud = 3.5 * Math.sin(x * 0.061 + Math.cos(y * 0.056)) * Math.sin(y * 0.068)
        + 1.8 * Math.sin(x * 0.31 + y * 0.25);
      const tone = (random() - 0.5) * 28 + cloud;
      grain.data.set([211 + tone, 190 + tone, 156 + tone, 255], i);
    }
    ctx.putImageData(grain, 0, 0);
    for (let i = 0; i < 8500; i++) {
      const x = random() * size, y = random() * size;
      const length = 0.75 + random() * 4.4, angle = random() * Math.PI;
      ctx.strokeStyle = i % 3 ? 'rgba(130,103,73,0.20)' : 'rgba(255,248,225,0.55)';
      ctx.lineWidth = 0.55 + random() * 0.67;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + length * Math.cos(angle), y + length * Math.sin(angle));
      ctx.stroke();
    }
  });
  paper.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshStandardMaterial({map:paper, bumpMap:paper, bumpScale:0.018, roughness:0.94});
}

function roundedCard(w, h, r) {
  const path = new THREE.Shape();
  path.moveTo(-w + r, -h);
  path.lineTo(w - r, -h);
  path.quadraticCurveTo(w, -h, w, -h + r);
  path.lineTo(w, h - r);
  path.quadraticCurveTo(w, h, w - r, h);
  path.lineTo(-w + r, h);
  path.quadraticCurveTo(-w, h, -w, h - r);
  path.lineTo(-w, -h + r);
  path.quadraticCurveTo(-w, -h, -w + r, -h);
  path.closePath();
  return path;
}

function cardGeometry(shape) {
  const core = new THREE.ExtrudeGeometry(shape, {
    depth:0.053, bevelEnabled:true, bevelSize:0.009, bevelThickness:0.007, bevelSegments:3,
  }).translate(0, 0, -0.033);
  const face = new THREE.ShapeGeometry(shape);
  const {position, uv} = face.attributes;
  for (let i = 0; i < position.count; i++) {
    uv.setXY(i, (position.getX(i) / 0.83 + 1) / 2, (position.getY(i) / 0.95 + 1) / 2);
  }
  return {core, face};
}

function cardPrint(role) {
  const ink = texture(448, 68, () => {});
  ink.colorSpace = THREE.SRGBColorSpace;
  const ctx = ink.image.getContext('2d');
  const material = new THREE.MeshBasicMaterial({map:ink, transparent:true, depthWrite:false, toneMapped:false, fog:false});
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1.12, 0.19), material);
  mesh.position.set(0, -0.738, 0.031);
  return {
    mesh,
    update(hex) {
      ctx.clearRect(0, 0, 448, 68);
      ctx.fillStyle = '#826a4d';
      ctx.fillRect(0, 4, 448, 2);
      ctx.fillStyle = '#3e3022';
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      ctx.font = '600 45px sans-serif';
      ctx.fillText(role, 0, 44);
      ctx.textAlign = 'right';
      ctx.font = '600 46px monospace';
      ctx.fillText(hex, 448, 44);
      ink.needsUpdate = true;
    },
  };
}

export function buildHeldCards(scene, loader, onReady) {
  const group = new THREE.Group();
  scene.add(group);
  const geometry = cardGeometry(roundedCard(0.83, 0.95, 0.087));
  const stockFinish = paperStock();
  const edgeFinish = new THREE.MeshStandardMaterial({color:0xc5a77e, roughness:0.92});
  const pressFinish = new THREE.MeshStandardMaterial({color:0xc6a982, roughness:0.89});
  const pressGeometry = new THREE.ShapeGeometry(roundedCard(0.688, 0.703, 0.023));
  const swatchGeometry = new THREE.ShapeGeometry(roundedCard(0.675, 0.69, 0.015));
  const grain = gloveGrain();
  const cuffFinish = new THREE.MeshStandardMaterial({ color: 0x141618, roughness: 0.56 });
  const attachments = [];
  const cards = [-1, 1].map(side => {
    const finish = gloveFinish(side, grain);
    const label = cardPrint(side < 0 ? 'Target' : 'Your mix');
    const object = new THREE.Group();
    object.position.x = side * 1.13;
    group.add(object);
    const core = new THREE.Mesh(geometry.core, edgeFinish);
    core.castShadow = true;
    const stock = new THREE.Mesh(geometry.face, stockFinish);
    stock.position.z = 0.028;
    stock.receiveShadow = true;
    const pressedBorder = new THREE.Mesh(pressGeometry, pressFinish);
    pressedBorder.position.set(0, 0.122, 0.029);
    const surface = new THREE.Mesh(swatchGeometry,
      new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false, fog: false }));
    surface.position.set(0, 0.122, 0.030);
    object.add(core, stock, pressedBorder, surface, label.mesh);
    attachments.push(loader.loadAsync(side < 0 ? './models/hand-left.glb' : './models/hand-right.glb')
      .then(gltf => prepareHand(object, gltf, side, finish.material, cuffFinish)));
    return { object, surface, side, label, tintGlove: finish.tint };
  });
  Promise.allSettled(attachments).then(results => onReady(results.every(result => result.status === 'fulfilled')));
  return { group, cards };
}
