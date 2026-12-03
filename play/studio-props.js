import * as THREE from 'three';

export const standard = (color, metalness, roughness) => new THREE.MeshStandardMaterial({ color, metalness, roughness });

export function element(geometry, material, parent, x = 0, y = 0, z = 0) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

export function lathe(profile, material, parent, segments = 96) {
  return element(new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), segments), material, parent);
}

export function ring(radius, thickness, material, parent, y) {
  const mesh = element(new THREE.TorusGeometry(radius, thickness, 12, 96), material, parent, 0, y, 0);
  mesh.rotation.x = -Math.PI / 2;
  return mesh;
}

function canvasTexture(width, height, draw, color = true) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d'));
  const texture = new THREE.CanvasTexture(canvas);
  if (color) texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function fineGrain() {
  return canvasTexture(128, 128, ctx => {
    const pixels = ctx.createImageData(128, 128);
    let seed = 177;
    for (let i = 0; i < pixels.data.length; i += 4) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const grain = 102 + (seed >>> 26);
      pixels.data.set([grain, grain, grain, 255], i);
    }
    ctx.putImageData(pixels, 0, 0);
  }, false);
}

function woodFinish() {
  const map = canvasTexture(256, 256, ctx => {
    ctx.fillStyle = '#79492f';
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 130; i++) {
      const x = (i * 59) % 256;
      ctx.strokeStyle = i % 2 ? '#d19c7252' : '#39211552';
      ctx.lineWidth = 1 + i % 4;
      ctx.beginPath();
      ctx.moveTo(x, -4);
      ctx.bezierCurveTo(x + 7, 60, x - 13, 169, x + 4, 262);
      ctx.stroke();
    }
  });
  return new THREE.MeshPhysicalMaterial({ map, roughness: 0.50, clearcoat: 0.32, clearcoatRoughness: 0.43 });
}

function tube(points, radius, material, parent, closed = false, segments = 40) {
  const path = new THREE.CatmullRomCurve3(points.map(point => new THREE.Vector3(...point)), closed);
  return element(new THREE.TubeGeometry(path, segments, radius, 10, closed), material, parent);
}

function extrude(points, material, parent, thickness, bevel) {
  const shape = new THREE.Shape();
  shape.moveTo(...points[0]);
  for (const point of points.slice(1)) shape.lineTo(...point);
  shape.closePath();
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: thickness, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 4,
  });
  geometry.translate(0, 0, -thickness / 2);
  const mesh = element(geometry, material, parent);
  mesh.castShadow = true;
  return mesh;
}

export function buildCeramicPalette(parent) {
  const glazeMap = canvasTexture(512, 256, ctx => {
    const pixels = ctx.createImageData(512, 256);
    let seed = 851;
    for (let i = 0; i < pixels.data.length; i += 4) {
      const x = (i / 4) % 512, v = (i >>> 11) / 255;
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const marks = (seed >>> 24) < 8 ? -32 : (seed >>> 28) - 7;
      const bands = 6 * Math.sin(v * 81 + 0.42 * Math.sin(x * 0.047)) + 12 * Math.sin(Math.PI * v);
      pixels.data.set([205 + marks + bands, 181 + marks + bands, 147 + marks + bands, 255], i);
    }
    ctx.putImageData(pixels, 0, 0);
  });
  const glaze = new THREE.MeshPhysicalMaterial({
    map: glazeMap, bumpMap: fineGrain(), bumpScale: 0.014, roughness: 0.27,
    clearcoat: 0.90, clearcoatRoughness: 0.26,
  });
  const shell = lathe([
    [0.001,0.038],[1.31,0.038],[1.40,0.04],[1.45,0.087],[1.48,0.12],[1.56,0.159],
    [1.635,0.224],[1.704,0.321],[1.742,0.42],[1.758,0.495],[1.750,0.531],
    [1.729,0.546],[1.687,0.543],[1.649,0.527],[1.629,0.467],[1.582,0.356],
    [1.531,0.275],[1.454,0.207],[1.323,0.170],[1.10,0.157],[0.001,0.153],
  ], glaze, parent, 160);
  const position = shell.geometry.attributes.position;
  const uv = shell.geometry.attributes.uv;
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
    const azimuth = Math.atan2(z, x), rim = Math.max(0, y - 0.24) / 0.30;
    const irregularity = Math.sin(3 * azimuth + 0.3) * 0.013 + Math.sin(7 * azimuth) * 0.005;
    position.setXYZ(i, x * (1 + irregularity * rim), y + Math.sin(5 * azimuth) * 0.010 * rim, z * (1 + irregularity * rim));
    // Planar glaze coordinates avoid stretching the texture into long rays at the centre of the dish.
    uv.setXY(i, 0.5 + x * 0.275, 0.5 + z * 0.275);
  }
  position.needsUpdate = true;
  uv.needsUpdate = true;
  shell.geometry.computeVertexNormals();
  shell.castShadow = shell.receiveShadow = true;
  const clay = standard(0x9a7650, 0, 0.76);
  ring(1.392, 0.024, clay, parent, 0.054);
  return shell;
}

export function buildPaintJar(parent, pigment, index) {
  const pot = new THREE.Group();
  parent.add(pot);
  const pigmentFinish = new THREE.MeshPhysicalMaterial({
    color: pigment.hex, roughness: 0.20, clearcoat: 0.91, clearcoatRoughness: 0.27,
  });
  const glassFinish = new THREE.MeshPhysicalMaterial({
    color: 0xb5c6c7, roughness: 0.18, metalness: 0.07, clearcoat: 1,
    transparent: true, opacity: 0.42, depthWrite: false,
  });
  const label = canvasTexture(512, 128, ctx => {
    ctx.fillStyle = '#d4c5aa';
    ctx.fillRect(0, 0, 512, 128);
    for (const x of [128, 380]) {
      ctx.fillStyle = pigment.hex;
      ctx.fillRect(x - 65, 18, 130, 12);
      ctx.fillStyle = '#30241e';
      ctx.font = 'bold 22px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(pigment.name.toUpperCase(), x, 65);
      ctx.font = '700 15px monospace';
      ctx.fillText(`PIGMENT / 0${index + 1}`, x, 105);
    }
  });
  const wrap = new THREE.MeshStandardMaterial({ map: label, roughness: 0.85 });
  lathe([[0.001,0.026],[0.214,0.026],[0.236,0.045],[0.240,0.15],[0.234,0.24],
    [0.210,0.26],[0.182,0.275],[0.182,0.318],[0.001,0.318]], pigmentFinish, pot, 56);
  const caseMesh = lathe([[0.001,0.015],[0.24,0.015],[0.26,0.046],[0.263,0.216],
    [0.256,0.256],[0.226,0.294],[0.215,0.353],[0.221,0.367],[0.216,0.386],
    [0.188,0.389],[0.184,0.371],[0.185,0.332]], glassFinish, pot, 56);
  caseMesh.castShadow = true;
  const labelBand = element(new THREE.CylinderGeometry(0.264, 0.264, 0.126, 56, 1, true), wrap, pot, 0, 0.134, 0);
  labelBand.receiveShadow = true;
  for (const height of [0.311, 0.331, 0.351, 0.376]) ring(0.216, 0.007, glassFinish, pot, height);
  const inset = element(new THREE.SphereGeometry(1, 40, 20), pigmentFinish, pot, 0.012, 0.324, -0.009);
  inset.scale.set(0.176, 0.042, 0.174);
  inset.rotation.y = index * 1.35;
  return pot;
}

export function buildTools(parent) {
  const knife = new THREE.Group();
  const stick = new THREE.Group();
  parent.add(knife, stick);
  const wood = woodFinish();
  const steel = new THREE.MeshPhysicalMaterial({
    color: 0xd1ccc3, metalness: 0.96, roughness: 0.24,
    anisotropy: 0.6, anisotropyRotation: Math.PI * 0.5,
  });
  const ferrule = standard(0x9a9c9d, 0.87, 0.26);
  const handle = lathe([[0.001,0.29],[0.064,0.294],[0.083,0.33],[0.103,0.54],[0.114,0.77],
    [0.102,0.982],[0.071,1.109],[0.031,1.143],[0.001,1.144]], wood, knife, 64);
  handle.rotation.x = Math.PI * 0.5;
  handle.position.y = 0.181;
  handle.castShadow = true;
  const band = lathe([[0.063,0.21],[0.067,0.23],[0.071,0.28],[0.078,0.304],[0.078,0.325],[0.073,0.335]],
    ferrule, knife, 64);
  band.rotation.x = Math.PI * 0.5;
  band.position.y = 0.181;
  tube([[0,0.18,0.23],[0,0.18,0.125],[0,0.151,0.024],[0,0.097,-0.07],[0,0.092,-0.14]],0.022,steel,knife);
  const blade = extrude([[-0.034,-0.10],[0.035,-0.10],[0.105,-0.24],[0.138,-0.46],
    [0.071,-0.60],[0.021,-0.646],[-0.041,-0.618],[-0.105,-0.505],[-0.12,-0.30]], steel, knife, 0.013, 0.010);
  blade.rotation.x = Math.PI / 2;
  blade.position.y = 0.091;
  const paddle = extrude([[-0.054,-0.645],[-0.015,-0.687],[0.057,-0.673],[0.085,-0.62],
    [0.080,-0.12],[0.059,0.03],[0.064,0.74],[0.039,0.79],[-0.05,0.78],[-0.063,0.72],
    [-0.058,0.02],[-0.082,-0.17],[-0.077,-0.58]], wood, stick, 0.031, 0.014);
  paddle.rotation.x = Math.PI / 2;
  paddle.position.y = 0.078;
  const coat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.20, clearcoat: 1 });
  const carriedPaint = element(new THREE.SphereGeometry(1, 30, 18), coat, knife, 0, 0.116, -0.44);
  const stickPaint = element(new THREE.SphereGeometry(1, 30, 18), coat.clone(), stick, 0, 0.108, -0.485);
  carriedPaint.visible = stickPaint.visible = false;
  return { knife, stick, carriedPaint, stickPaint };
}

export function buildSprayer(stand) {
  const gun = new THREE.Group();
  stand.add(gun);
  const chrome = standard(0xb1b5b9, 0.96, 0.22);
  const aluminum = new THREE.MeshPhysicalMaterial({
    color: 0x457379, roughness: 0.26, metalness: 0.76, clearcoat: 0.49, clearcoatRoughness: 0.35,
  });
  const black = standard(0x242a2d, 0.06, 0.47);
  const brass = standard(0xaf7e32, 0.86, 0.27);
  const lid = standard(0x303b40, 0.35, 0.54);
  const cup = new THREE.MeshPhysicalMaterial({
    color: 0xcdd7d5, roughness: 0.20, clearcoat: 0.8, transparent: true, opacity: 0.29, depthWrite: false,
  });
  extrude([[-0.42,0.672],[-0.39,0.82],[-0.30,0.858],[0.191,0.843],[0.298,0.784],
    [0.314,0.707],[0.225,0.646],[0.201,0.528],[0.263,0.215],[0.224,0.122],[0.077,0.113],
    [0.023,0.179],[-0.013,0.374],[-0.061,0.543],[-0.125,0.633],[-0.306,0.641]],
    aluminum, gun, 0.168, 0.049);
  for (const z of [-0.126, 0.126]) {
    const panel = extrude([[0.079,0.203],[0.172,0.192],[0.191,0.231],[0.130,0.505],[0.054,0.538],
      [0.036,0.483],[0.058,0.365]], black, gun, 0.019, 0.021);
    panel.position.z = z;
    for (let i = 0; i < 7; i++) {
      const rib = element(new THREE.BoxGeometry(0.085, 0.011, 0.011), chrome, gun, 0.107+i*0.008, 0.46-i*0.032, z*1.29);
      rib.rotation.z = -0.24;
    }
  }
  const nozzle = (x, r, length, material) => {
    const part = element(new THREE.CylinderGeometry(r, r, length, 48), material, gun, x, 0.75, 0);
    part.rotation.z = Math.PI / 2;
    return part;
  };
  nozzle(-0.430,0.108,0.090,chrome);
  nozzle(-0.495,0.083,0.057,black);
  nozzle(-0.542,0.080,0.048,brass);
  nozzle(-0.571,0.034,0.020,black);
  nozzle(0.327,0.070,0.076,chrome);
  nozzle(0.394,0.091,0.067,aluminum);
  for (let i = 0; i < 22; i++) {
    const a = i * Math.PI / 11;
    const spline = element(new THREE.BoxGeometry(0.064,0.018,0.013),chrome,gun,0.398,0.75+0.087*Math.cos(a),0.087*Math.sin(a));
    spline.rotation.x = a;
  }
  for (const side of [-1, 1]) {
    const horn = extrude([[-0.58,0.711],[-0.505,0.70],[-0.488,0.735],[-0.501,0.792],[-0.574,0.803],[-0.596,0.773]],
      chrome, gun, 0.039, 0.012);
    horn.position.z = side * 0.072;
  }
  const trigger = new THREE.Group();
  trigger.position.set(-0.23,0.655,0);
  gun.add(trigger);
  extrude([[0,0],[-0.050,0.016],[-0.114,-0.037],[-0.113,-0.116],[-0.075,-0.208],
    [-0.056,-0.229],[-0.016,-0.222],[-0.010,-0.185],[-0.043,-0.126],[-0.050,-0.061]],
    chrome,trigger,0.071,0.014);
  const pin = element(new THREE.CylinderGeometry(0.039,0.039,0.237,32),chrome,gun,-0.215,0.665,0);
  pin.rotation.x = Math.PI / 2;
  tube([[0.025,0.292,0],[-0.07,0.32,0],[-0.166,0.425,0],[-0.236,0.567,0],[-0.247,0.648,0]],0.019,aluminum,gun);
  const cupOrigin = new THREE.Group();
  cupOrigin.position.set(-0.15,0.848,0);
  gun.add(cupOrigin);
  lathe([[0.033,0],[0.050,0.028],[0.060,0.066],[0.057,0.091]],brass,cupOrigin,48);
  lathe([[0.060,0.083],[0.099,0.093],[0.146,0.153],[0.170,0.248],[0.196,0.454],[0.200,0.477],
    [0.179,0.48],[0.170,0.448],[0.152,0.254]],cup,cupOrigin,64);
  const liquid = lathe([[0.001,0],[0.087,0],[0.122,0.063],[0.155,0.14],[0.177,0.282],[0.174,0.304],[0.001,0.304]],
    new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.23, clearcoat: 0.9 }),cupOrigin,64);
  liquid.position.y=0.10;
  const capPivot=new THREE.Group();
  capPivot.position.set(.196,.47,0);
  cupOrigin.add(capPivot);
  const cap=new THREE.Group();
  cap.position.x=-.196;
  capPivot.add(cap);
  lathe([[0.198,-0.008],[0.208,0.002],[0.209,0.025],[0.202,0.041],[0.190,0.051],[0.001,0.051]],lid,cap,64);
  ring(0.202,0.013,black,cap,0.011);
  element(new THREE.CylinderGeometry(0.035,0.042,0.036,24),chrome,cap,0,0.069,0);
  element(new THREE.CylinderGeometry(.022,.022,.070,24),chrome,cupOrigin,.196,.47,0).rotation.x=Math.PI/2;
  for (let i = 0; i < 5; i++) {
    const tick = element(new THREE.BoxGeometry(i%2===0?0.058:0.035,0.006,0.006),black,cupOrigin,0.048,0.273+i*0.030,0.163+i*0.004);
    tick.rotation.z = 0.035;
  }
  const inlet = new THREE.Group();
  inlet.position.set(0.153,0.106,0);
  gun.add(inlet);
  lathe([[0.04,-0.105],[0.041,-0.078],[0.059,-0.075],[0.059,-0.039],[0.066,-0.036],[0.066,0.005]],brass,inlet,36);
  ring(0.051,0.008,chrome,inlet,-0.052);
  tube([[0,-0.085,0],[0.04,-0.174,0.04],[0.169,-0.204,0.159],[0.342,-0.179,0.266]],0.031,black,inlet);
  gun.rotation.y = -0.15;
  return { gun, fluid: liquid, trigger, cup:cupOrigin, capPivot };
}

export function buildPigmentDispenser(parent) {
  const bottle=new THREE.Group();
  parent.add(bottle);
  const color=new THREE.MeshPhysicalMaterial({color:0xffffff,roughness:.26,clearcoat:.58});
  const collar=standard(0x77736d,.50,.33);
  const tip=standard(0x353842,.21,.42);
  lathe([[.001,-.285],[.12,-.285],[.15,-.26],[.16,-.20],[.16,.14],[.145,.195],[.083,.23],[.075,.262]],color,bottle,40);
  element(new THREE.CylinderGeometry(.083,.093,.087,36),collar,bottle,0,.288,0);
  lathe([[.082,.33],[.074,.35],[.023,.43],[.018,.49],[.003,.49]],tip,bottle,36);
  for(const height of [.264,.296,.316]) ring(.084,.005,tip,bottle,height);
  bottle.visible=false;
  return {bottle,color};
}
