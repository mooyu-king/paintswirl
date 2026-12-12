import * as THREE from 'three';
import { GLTFLoader } from './vendor/loaders/GLTFLoader.js';
import { RoomEnvironment } from './vendor/environments/RoomEnvironment.js';
import { mergeGeometries, toCreasedNormals } from './vendor/utils/BufferGeometryUtils.js';
import { buildHeldCards } from './card-grip.js';
import { pigments } from './pigments.js';
import { standard, element, ring, buildCeramicPalette, buildPaintJar, buildTools, buildSprayer, buildPigmentDispenser } from './studio-props.js';

const ease = amount => {
  const t=THREE.MathUtils.clamp(amount,0,1);
  return t*t*(3-2*t);
};
const sprayDuration=1700;

function marking(text, color, width, parent, x, y, z) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 96;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = color;
  ctx.font = '600 40px monospace';
  ctx.textAlign = 'center';
  ctx.fillText(text, 256, 60);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const label = element(new THREE.PlaneGeometry(width, width * 0.1875),
    new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false }), parent, x, y, z);
  label.rotation.x = -Math.PI / 2;
}

function contactShadow(parent, size, opacity, x, y, z) {
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=64;
  const ctx=canvas.getContext('2d');
  const fade=ctx.createRadialGradient(32,32,5,32,32,31);
  fade.addColorStop(0,'#080c15ee');
  fade.addColorStop(.63,'#080c1599');
  fade.addColorStop(1,'#080c1500');
  ctx.fillStyle=fade;
  ctx.fillRect(0,0,64,64);
  const shadow=element(new THREE.PlaneGeometry(size[0],size[1]),new THREE.MeshBasicMaterial({
    map:new THREE.CanvasTexture(canvas),transparent:true,opacity,depthWrite:false,
  }),parent,x,y,z);
  shadow.rotation.x=-Math.PI/2;
}

function mistTexture() {
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=48;
  const ctx=canvas.getContext('2d');
  const soft=ctx.createRadialGradient(24,24,0,24,24,24);
  soft.addColorStop(0,'rgba(255,255,255,.96)');
  soft.addColorStop(.48,'rgba(255,255,255,.45)');
  soft.addColorStop(1,'rgba(255,255,255,0)');
  ctx.fillStyle=soft;
  ctx.fillRect(0,0,48,48);
  return new THREE.CanvasTexture(canvas);
}

function tabletopTexture() {
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=256;
  const ctx=canvas.getContext('2d');
  const pixels=ctx.createImageData(256,256);
  let seed=21;
  for(let i=0;i<pixels.data.length;i+=4) {
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    const x=(i/4)%256,y=i>>>10;
    const mottling=5*Math.sin(x*.11+y*.045)+3*Math.sin(y*.32-x*.15);
    const grain=((seed>>>24)/255-.5)*20+mottling;
    pixels.data[i]=73+grain;
    pixels.data[i+1]=53+grain*.82;
    pixels.data[i+2]=42+grain*.70;
    pixels.data[i+3]=255;
  }
  ctx.putImageData(pixels,0,0);
  const texture=new THREE.CanvasTexture(canvas);
  texture.colorSpace=THREE.SRGBColorSpace;
  texture.anisotropy=4;
  return texture;
}

function surfaceMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    uniforms: {
      finalTint: { value: new THREE.Color() },
      tones: { value: pigments.map(p => new THREE.Color(p.hex)) },
      weights: { value: pigments.map(() => 0) },
      swirl: { value: 0 },
      flow: { value: 0 },
      strokeCount: { value: 0 },
      strokes: { value: Array.from({length: 10}, () => new THREE.Vector4()) },
    },
    vertexShader: `
      uniform float swirl, flow;
      varying vec2 vPoint;
      varying vec3 vWorld;
      void main() {
        vPoint = position.xy;
        float radius = length(position.xy) / 1.49;
        float spin = atan(position.y,position.x) + 6.4 * swirl * (1. - radius);
        float ridge = sin(spin*5. + radius*22. + flow*.42);
        float lift = (1. - smoothstep(.52,1.,radius)) * (.013 + .010 * ridge * (1. - .67 * swirl));
        vec3 surface = position + vec3(0.,0.,lift);
        vWorld = (modelMatrix * vec4(surface, 1.)).xyz;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(surface, 1.);
      }
    `,
    fragmentShader: `
      uniform vec3 finalTint, tones[6];
      uniform float weights[6], swirl, flow;
      uniform int strokeCount;
      uniform vec4 strokes[10];
      varying vec2 vPoint;
      varying vec3 vWorld;
      void main() {
        vec2 p = vPoint / 1.49;
        float r = length(p);
        vec2 dragged = p;
        float toolGroove = 0.;
        for (int i=0;i<10;i++) {
          if (i>=strokeCount) break;
          vec2 delta = strokes[i].zw - strokes[i].xy;
          vec2 offset = p - strokes[i].xy;
          float t = clamp(dot(offset, delta) / max(dot(delta,delta), .001), 0., 1.);
          float follow = length(offset - t * delta);
          float nearBlade = exp(-42. * follow * follow);
          dragged -= .39 * delta * nearBlade;
          toolGroove = max(toolGroove, nearBlade * (0.55 + 0.45 * sin(68. * follow)));
        }
        float a = atan(dragged.y, dragged.x);
        float foldRadius = length(dragged);
        float turn = a + swirl * 7.2 * (1. - foldRadius) + flow * .48
          + .61*sin(foldRadius*13. + a*2. + flow*.3)
          + .19*sin(foldRadius*32. - a*5.) + .058*sin(foldRadius*66. + a*9.);
        float total = 0.;
        for (int i=0;i<6;i++) total += weights[i];
        float stripe = fract(turn / 6.283185 + .16*sin(r*11. - a));
        vec3 color = finalTint;
        float spot = 0.;
        float cumulative = 0.;
        for (int i=0;i<6;i++) {
          if(weights[i] > 0.) {
            float portion = weights[i] / max(total, 1.);
            float mid = cumulative + portion*.5;
            float d = abs(fract(stripe - mid + .5) - .5);
            float mask = 1. - smoothstep(portion*.44, portion*.53, d);
            color = mix(color, tones[i], mask);
            vec2 center = .53 * vec2(cos(float(i)*1.85+.4), sin(float(i)*1.85+.4));
            float blob = 1.-smoothstep(.06, min(.34,.09+weights[i]*.033), length(p-center));
            if (swirl < .08 && blob > 0.) color = mix(color, tones[i], blob);
            spot = max(spot,blob);
            cumulative += portion;
          }
        }
        float spread = min(.99, .44 + .11*sqrt(total));
        float footprint = r + .023*sin(a*7. + flow*.18) + .019*sin(a*11. - r*9.);
        float film = (1. - smoothstep(spread-.025,spread+.018,footprint)) * smoothstep(.02,.20,swirl);
        float alpha = max(spot*(1.-smoothstep(.12,.36,swirl)), film);
        if (alpha < .01) discard;
        color = mix(color, finalTint, smoothstep(.29,1.,swirl));
        float ridge = sin(turn*7. + 12.*foldRadius + 1.15*sin(22.*foldRadius));
        float ripple = mix(.103,.024,swirl) * ridge;
        vec3 n = normalize(vec3(
          p.x * (.14+pow(r,8.)*.33) + ripple + .066*toolGroove, 1.,
          -p.y * (.20+pow(r,8.)*.42) + ripple * .75 - .045*toolGroove));
        vec3 viewDir = normalize(cameraPosition - vWorld);
        vec3 reflected = reflect(-viewDir, n);
        float panel = pow(max(0., dot(reflected, normalize(vec3(-.50,.74,-.48)))), 40.);
        float strip = pow(max(0., dot(reflected, normalize(vec3(.45,.81,-.37)))), 32.);
        float edge = pow(r, 9.);
        color *= .79 + .24 * (1.-r) + ripple - .24 * edge;
        float bright = pow(max(0., dot(reflected, normalize(vec3(-.13,.91,-.40)))), 85.);
        color += vec3(1.,.90,.78) * (.82*panel + .25*strip + .48*bright + .044*edge);
        gl_FragColor = vec4(color,alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

function buildBench(bench) {
  const plate = standard(0xffffff, 0.055, 0.72);
  plate.map = tabletopTexture();
  const block = element(new THREE.BoxGeometry(7.8,0.21,4.9), plate, bench, 0,-0.105,0.03);
  block.receiveShadow = true;
  const bowl = new THREE.Group();
  bowl.position.set(-0.31,0,-0.08);
  bench.add(bowl);
  contactShadow(bench,[4.25,3.7],0.88,-0.33,0.005,0);
  buildCeramicPalette(bowl);
  const paint = element(new THREE.RingGeometry(0.001,1.49,128,16), surfaceMaterial(), bowl, 0,0.20,0);
  paint.rotation.x = -Math.PI / 2;
  paint.visible = false;
  const drops = pigments.map((pigment, i) => {
    const finish = new THREE.MeshPhysicalMaterial({
      color: pigment.hex, roughness: 0.23, clearcoat: 0.95, clearcoatRoughness: 0.20,
    });
    const angle=i*1.85+0.4;
    const radius=i%2 ? 0.66 : 0.84;
    const blob=element(new THREE.SphereGeometry(1,48,28),finish,bowl,radius*Math.cos(angle),0.181,-radius*Math.sin(angle));
    blob.castShadow = true;
    blob.visible = false;
    return blob;
  });
  const pigmentRack = new THREE.Group();
  pigmentRack.position.set(-2.99,0.008,-1.29);
  bench.add(pigmentRack);
  const jars=pigments.map((pigment,i)=>{
    const pot=buildPaintJar(pigmentRack,pigment,i);
    pot.position.set(i%2*0.64-0.29,0,Math.floor(i/2)*0.65);
    pot.rotation.y = -0.20+i*0.13;
    pot.userData.pigment=i;
    contactShadow(pigmentRack,[0.58,0.61],0.74,pot.position.x,-0.002,pot.position.z);
    return pot;
  });
  return { paint, drops, bowl, jars, ...buildTools(bench) };
}

function studioFloor(scene) {
  const floor = element(new THREE.PlaneGeometry(180, 180), standard(0x202126, .14, .76), scene, 0, -.165);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  const hemi = new THREE.HemisphereLight(0xd8e7ff, 0x5f5368, .92);
  scene.add(hemi);
  const key = new THREE.DirectionalLight(0xffeee3, 2.38);
  key.position.set(-4, 8, 3);
  key.castShadow = true;
  key.shadow.mapSize.set(1536,1536);
  Object.assign(key.shadow.camera,{left:-5,right:5,top:5,bottom:-5,near:.1,far:22});
  key.shadow.normalBias = .026;
  key.shadow.bias = -.00018;
  scene.add(key);
  const rim = new THREE.DirectionalLight(0xaabfff, 1.86);
  rim.position.set(4,3,-5);
  scene.add(rim);
  return { hemi,key,rim };
}

const vehicles = {
  chiron: {
    path: './models/bugatti-chiron.glb', paint: 'Paint', yaw: 0,
    smooth: ['Paint', 'DarkBlue'],
    finishes: {
      DarkBlue: { color: 0x15243a, roughness: 0.26, metalness: 0.35 },
      Chrome: { color: 0xa8b2bd, roughness: 0.29, metalness: 0.79 },
      Carbon: { color: 0x151719, roughness: 0.39, metalness: 0.23 },
      Rubber: { color: 0x141516, roughness: 0.87 },
      Glass: { color: 0x4b5c68, roughness: 0.095, opacity: 0.37, depthWrite: false },
      LampHead: { color: 0xadcce1, emissive: 0x889eab, emissiveIntensity: 0.52 },
      LampTail: { color: 0xa21f23, emissive: 0x801218, emissiveIntensity: 0.5 },
    },
  },
  'g-class': {
    path: './models/mercedes-g-class.glb', paint: 'Material.001', yaw: Math.PI / 2,
    smooth: [],
    finishes: {
      'Material.002': { color: 0xc1c8ce, roughness: 0.31, metalness: 0.78 },
      'Material.003': { color: 0x141719, roughness: 0.48, metalness: 0.17 },
      'Material.004': { color: 0x404a53, roughness: 0.13, opacity: 0.82, depthWrite: false },
      'Material.005': { color: 0x546670, roughness: 0.13, opacity: 0.28, depthWrite: false },
      'Material.006': { color: 0x77828c, roughness: 0.31, metalness: 0.76 },
      'Material.008': { color: 0x31353a, roughness: 0.54, metalness: 0.58 },
      'Material.009': { color: 0x191b1e, roughness: 0.69 },
      'Material.014': { color: 0xa5bdca, roughness: 0.27, emissive: 0x697c88, emissiveIntensity: 0.28 },
    },
  },
};

function prepareVehicle(scene, spec, coat) {
  const model = new THREE.Group();
  const opaque = new Map();
  let paintPrimCount = 0;
  scene.updateMatrixWorld(true);
  scene.traverse(mesh => {
    if (!mesh.isMesh) return;
    const name = mesh.material.name;
    const match = name === spec.paint;
    if (match) paintPrimCount++;
    const material = match ? coat : mesh.material;
    if (!match && spec.finishes[name]) material.setValues(spec.finishes[name]);
    material.fog = false;
    if (name === 'Black' && spec.paint === 'Paint') {
      material.onBeforeCompile = shader => {
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\nvarying vec3 grillePosition;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\ngrillePosition = position;');
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', '#include <common>\nvarying vec3 grillePosition;')
          .replace('#include <color_fragment>', `#include <color_fragment>
            vec2 p = grillePosition.zy * 43.0;
            vec2 unit = vec2(1.0, 1.732);
            vec2 a = mod(p, unit) - unit * 0.5;
            vec2 b = mod(p - unit * 0.5, unit) - unit * 0.5;
            vec2 cell = abs(dot(a,a) < dot(b,b) ? a : b);
            float hex = max(cell.x, dot(cell, vec2(0.5, 0.866)));
            float grille = step(2.10, grillePosition.x) * (1.0 - step(0.26, abs(grillePosition.z)));
            diffuseColor.rgb *= mix(1.0, 0.58 + 1.9 * smoothstep(0.37, 0.47, hex), grille);
          `);
      };
    }
    const source = spec.smooth.includes(name) ? toCreasedNormals(mesh.geometry, 0.64) : mesh.geometry.clone();
    const geometry = source.applyMatrix4(mesh.matrixWorld);
    if (material.transparent || material.transmission > 0) {
      element(geometry, material, model);
      return;
    }
    // Batch opaque components while keeping glass and lamp covers separately sortable.
    const layout = Object.entries(geometry.attributes).sort(([a], [b]) => a.localeCompare(b))
      .map(([name, attr]) => `${name}:${attr.itemSize}:${attr.normalized}:${attr.array.constructor.name}`);
    const key = `${material.id}:${Boolean(geometry.index)}:${layout.join('/')}`;
    if (!opaque.has(key)) opaque.set(key, { material, geometry: [] });
    opaque.get(key).geometry.push(geometry);
  });
  if (!paintPrimCount) throw new Error('Missing editable paint material');
  for (const { material, geometry } of opaque.values()) {
    const packed = geometry.length === 1 ? geometry[0] : mergeGeometries(geometry);
    const parts = packed ? [packed] : geometry;
    for (const part of parts) {
      const mesh = element(part, material, model);
      mesh.castShadow = true;
      mesh.receiveShadow = material !== coat;
    }
    if (packed && geometry.length > 1) geometry.forEach(part => part.dispose());
  }
  if (spec.paint === 'Material.001') {
    const ringGeometry = new THREE.TorusGeometry(0.052, 0.0045, 8, 40);
    const lensGeometry = new THREE.SphereGeometry(0.027, 24, 12);
    const ringFinish = new THREE.MeshStandardMaterial({
      color:0xb8c9d5, emissive:0x546b79, emissiveIntensity:0.65, roughness:0.34, fog:false,
    });
    const lensFinish = new THREE.MeshPhysicalMaterial({
      color:0x27343e, roughness:0.16, metalness:0.55, clearcoat:0.75, fog:false,
    });
    for (const side of [-1,1]) {
      const x=0.0077+side*0.419;
      element(ringGeometry, ringFinish, model, x, 0.946, 2.273);
      element(lensGeometry, lensFinish, model, x, 0.946, 2.267).scale.z=0.43;
    }
  }
  model.rotation.y = spec.yaw;
  const bounds = new THREE.Box3().setFromObject(model);
  const size = bounds.getSize(new THREE.Vector3());
  const center = bounds.getCenter(new THREE.Vector3());
  model.position.set(-center.x, -bounds.min.y, -center.z);
  const group = new THREE.Group();
  group.add(model);
  group.scale.setScalar(4.13 / Math.max(size.x, size.z));
  return group;
}

function cupPigmentMaterial(material) {
  const weights={value:pigments.map(()=>0)};
  const blend={value:0};
  const shades={value:pigments.map(pigment=>new THREE.Color(pigment.hex))};
  material.onBeforeCompile=shader=>{
    Object.assign(shader.uniforms,{cupWeights:weights,cupBlend:blend,cupShades:shades});
    shader.vertexShader=shader.vertexShader
      .replace('#include <common>','#include <common>\nvarying vec3 cupPosition;')
      .replace('#include <begin_vertex>','#include <begin_vertex>\ncupPosition = position;');
    shader.fragmentShader=shader.fragmentShader
      .replace('#include <common>','#include <common>\nvarying vec3 cupPosition;\nuniform float cupWeights[6], cupBlend;\nuniform vec3 cupShades[6];')
      .replace('#include <color_fragment>',`#include <color_fragment>
        float total = 0.0;
        for (int i = 0; i < 6; i++) total += cupWeights[i];
        float turn = atan(cupPosition.z, cupPosition.x + 0.00001);
        float height = clamp(cupPosition.y / .304 - .001, 0.0, 0.999);
        float stripe = mix(height, fract(height + cupBlend * (turn * .72 + length(cupPosition.xz) * 14.0)), min(1.0, cupBlend * 2.6));
        float stop = 0.0;
        vec3 pigment = diffuseColor.rgb;
        for (int i = 0; i < 6; i++) {
          float nextStop = stop + cupWeights[i] / max(total, 1.0);
          if (stripe >= stop && stripe < nextStop) pigment = cupShades[i];
          stop = nextStop;
        }
        diffuseColor.rgb = mix(pigment, diffuseColor.rgb, smoothstep(.18, 1.0, cupBlend));
      `);
  };
  return {weights,blend};
}

export function createStudio(canvas, report) {
  const renderer = new THREE.WebGLRenderer({canvas, antialias:true, alpha:false});
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.75));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.02;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x232a38);
  scene.fog = new THREE.FogExp2(0x232a38,.068);
  const camera = new THREE.PerspectiveCamera(35,1,.1,75);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const environment = pmrem.fromScene(room,.05);
  scene.environment = environment.texture;
  scene.environmentIntensity = 1.28;
  room.dispose();
  pmrem.dispose();
  const lamps=studioFloor(scene);
  const boothBackdrop=new THREE.Color(0x232a38);
  const studioBackdrop=new THREE.Color(0x29201d);
  const cardBackdrop=new THREE.Color(0x292827);
  const warmKey=new THREE.Color(0xffd3a2);
  const cleanKey=new THREE.Color(0xffeee3);
  const bench = new THREE.Group();
  const stand = new THREE.Group();
  scene.add(bench,stand);
  const loader = new GLTFLoader();
  const props = buildBench(bench);
  const heldCards = buildHeldCards(scene, loader, loaded => {
    if (!loaded) cardMessage='The 3D grip is temporarily unavailable.';
    reportSceneStatus();
    invalidate();
  });
  const sprayer = buildSprayer(stand);
  const cupMix=cupPigmentMaterial(sprayer.fluid.material);
  const dispenser=buildPigmentDispenser(stand);
  const stream=element(new THREE.CylinderGeometry(.015,.024,1,12),
    new THREE.MeshPhysicalMaterial({color:0xffffff,roughness:.27,clearcoat:.92}),stand);
  stream.visible=false;
  const gunRest = new THREE.Vector3(3.13, 0.04, 0.09);
  sprayer.gun.position.copy(gunRest);
  const holder = new THREE.Group();
  holder.position.set(3.19, 0, 0.11);
  stand.add(holder);
  const support = standard(0x30373d, 0.68, 0.42);
  element(new THREE.BoxGeometry(.51,.055,.43),support,holder,0,-.071,0);
  element(new THREE.BoxGeometry(.09,.37,.23),support,holder,0,.12,-.07);
  element(new THREE.BoxGeometry(.34,.071,.39),support,holder,0,.28,0);
  const platform = element(new THREE.CylinderGeometry(2.62,2.72,.13,96),standard(0x333f51,.60,.41),stand,0,-.067,0);
  platform.receiveShadow = true;
  contactShadow(stand,[4.5,2.9],.9,0,.001,0);
  ring(2.53,.012,standard(0x87a7b4,.55,.36),stand,.008);
  marking('PAINT SWIRL / BOOTH','#a9b8ce',1.97,stand,0,.011,2.15);
  const pivot = new THREE.Group();
  stand.add(pivot);
  const coat = new THREE.MeshPhysicalMaterial({color:0x8faac7,roughness:.27,metalness:.34,
    clearcoat:1,clearcoatRoughness:.14,envMapIntensity:1.02});
  const coverage={value:1};
  const previousCoat={value:coat.color.clone()};
  coat.onBeforeCompile=shader=>{
    shader.uniforms.paintCoverage=coverage;
    shader.uniforms.previousCoat=previousCoat;
    shader.vertexShader=shader.vertexShader
      .replace('#include <common>','#include <common>\nvarying float paintPosition;')
      .replace('#include <project_vertex>','paintPosition = (modelMatrix * vec4(transformed, 1.0)).x;\n#include <project_vertex>');
    shader.fragmentShader=shader.fragmentShader
      .replace('#include <common>','#include <common>\nvarying float paintPosition;\nuniform float paintCoverage;\nuniform vec3 previousCoat;')
      .replace('#include <color_fragment>',`#include <color_fragment>
        float paintEdge = mix(2.85, -2.85, paintCoverage);
        float coatMask = smoothstep(paintEdge - .21, paintEdge + .21, paintPosition);
        diffuseColor.rgb = mix(previousCoat, diffuseColor.rgb, coatMask);
      `);
  };
  const mist = new THREE.BufferGeometry();
  const motes = Array.from({ length: 176 }, (_,i) => ({
    step:((i*73)%97)/97, angle:i*2.399963, ring:((i*29)%97)/97,
  }));
  const positions = new Float32Array(motes.length*3);
  mist.setAttribute('position',new THREE.BufferAttribute(positions,3));
  const spray = new THREE.Points(mist,new THREE.PointsMaterial({
    color:0xffffff,map:mistTexture(),size:.067,opacity:.40,transparent:true,depthWrite:false,
  }));
  spray.frustumCulled=false;
  stand.add(spray);
  const models = new Map();
  let requested = '';
  let mode = 'mix';
  let cardMessage='';
  let vehicleMessage='';
  let contextPaused=false;
  let active = null;
  let spin = 0;
  let spinGoal = 0;
  let lastSpinFrame = 0;
  let mix = { recipe:pigments.map(() => 0), hex:null, progress:0, angle:0 };
  let comparison=null;
  let coating = null;
  let cardStart=null;
  let scoop=null;
  const scoopQueue=[];
  let pour=null;
  const pourQueue=[];
  const cupMouth=new THREE.Vector3();
  const feedTip=new THREE.Vector3();
  const feedOffset=new THREE.Vector3();
  const streamEnd=new THREE.Vector3();
  const streamAxis=new THREE.Vector3();
  const up=new THREE.Vector3(0,1,0);
  const rest=new THREE.Vector3(1.57,-.056,.57);
  const stickRest=new THREE.Vector3(2.56,-.048,-.09);
  const tip=new THREE.Vector3();
  const position=new THREE.Vector3();
  const bladeContact=new THREE.Vector3(0,.091,-.49);
  const stickContact=new THREE.Vector3(0,.078,-.53);
  const toolOffset=new THREE.Vector3();
  const toolRotation=new THREE.Euler(0,0,0,'YXZ');
  const cursor=new THREE.Vector2();
  const ray=new THREE.Raycaster();
  const canvasPlane=new THREE.Plane(new THREE.Vector3(0,1,0),-.22);
  const previousStroke = new THREE.Vector2();
  const nextStroke = new THREE.Vector2();
  let lastDrawnProgress = 0;
  let frame = 0;
  let drawnWidth = 0;
  let drawnHeight = 0;
  const muzzle=new THREE.Vector3();
  const sprayDirection=new THREE.Vector3();

  function updateKnife(timestamp) {
    if(!scoop && scoopQueue.length) {
      const index=scoopQueue.shift();
      const jar=props.jars[index].getWorldPosition(new THREE.Vector3());
      jar.y=.352;
      const target=props.drops[index].getWorldPosition(new THREE.Vector3());
      target.y=.23;
      scoop={index,jar,target,start:timestamp,duration:scoopQueue.length>=3 ? 270 : 620};
      props.carriedPaint.material.color.set(pigments[index].hex);
    }
    const rolling=mix.progress>0 && mix.progress<1;
    props.carriedPaint.visible=false;
    props.stickPaint.visible=false;
    props.stick.position.copy(stickRest);
    props.stick.rotation.set(0,-.72,0);
    let yaw=-.35, pitch=0, roll=0;
    position.copy(rest);
    if(scoop) {
      const time=THREE.MathUtils.clamp((timestamp-scoop.start)/scoop.duration,0,1);
      const {jar,target}=scoop;
      const entry=ease(time/.22), exit=ease((time-.77)/.23);
      yaw=THREE.MathUtils.lerp(-.35,.43,entry*(1-exit));
      roll=.14*Math.sin(Math.PI*time);
      if(time<.38) {
        tip.copy(jar);
        tip.y+=.46*(1-ease((time-.22)/.16));
        pitch=-.30*entry;
      } else {
        const travel=ease((time-.38)/.39);
        tip.copy(jar).lerp(target,travel);
        tip.y+=.56*Math.sin(Math.PI*travel);
        pitch=THREE.MathUtils.lerp(-.30,-.27,travel)*(1-exit);
      }
      toolOffset.copy(bladeContact).applyEuler(toolRotation.set(pitch,yaw,roll));
      position.copy(tip).sub(toolOffset).lerp(rest,1-entry*(1-exit));
      position.y+=.32*Math.sin(Math.PI*entry*(1-exit));
      props.carriedPaint.visible=time>=.33 && time<.77;
      const amount=ease((time-.33)/.055)*(1-ease((time-.68)/.09));
      props.carriedPaint.scale.set(.085*amount,.048*amount,.14*amount);
      if(time>=1) scoop=null;
    } else if(rolling) {
      const phase=mix.angle*2.5;
      const isStick=mix.tool==='stick';
      const contact=isStick ? stickContact : bladeContact;
      const home=isStick ? stickRest : rest;
      const level=props.paint.position.y+.028;
      if(mix.point) tip.set(mix.point[0],level,mix.point[1]);
      else tip.set(-.31+.99*Math.cos(phase),level,-.08+.85*Math.sin(phase)*Math.cos(phase*.4));
      const engagement=mix.point ? 1 : ease(mix.progress/.10)*(1-ease((mix.progress-.89)/.11));
      const restingYaw=isStick ? -.72 : -.35;
      const sweepYaw=mix.point ? -.55+.25*Math.sin(phase) : -phase+.45;
      const yawOffset=Math.atan2(Math.sin(sweepYaw-restingYaw),Math.cos(sweepYaw-restingYaw));
      yaw=restingYaw+yawOffset*engagement;
      pitch=-.36*engagement;
      roll=.09*Math.sin(phase)*engagement;
      toolOffset.copy(contact).applyEuler(toolRotation.set(pitch,yaw,roll));
      position.copy(tip).sub(toolOffset).lerp(home,1-engagement);
      position.y+=.42*Math.sin(Math.PI*engagement);
      const wetTool=isStick ? props.stickPaint : props.carriedPaint;
      wetTool.visible=engagement>.2;
      wetTool.material.color.set(mix.hex);
      wetTool.scale.set(isStick ? .058 : .092,.020,.19);
      if (isStick) {
        props.stick.position.copy(position);
        props.stick.rotation.set(pitch,yaw,roll,toolRotation.order);
        position.copy(rest);
        pitch=roll=0;
        yaw=-.35;
      }
      const uniforms=props.paint.material.uniforms;
      nextStroke.set((tip.x-props.bowl.position.x)/1.49,-(tip.z-props.bowl.position.z)/1.49);
      if (!lastDrawnProgress) previousStroke.copy(nextStroke);
      if (mix.progress!==lastDrawnProgress && previousStroke.distanceToSquared(nextStroke)>.008) {
        const path=uniforms.strokes.value;
        const last=Math.min(uniforms.strokeCount.value,path.length-1);
        if (uniforms.strokeCount.value===path.length) {
          for (let i=0;i<last;i++) path[i].copy(path[i+1]);
        }
        path[last].set(previousStroke.x,previousStroke.y,nextStroke.x,nextStroke.y);
        uniforms.strokeCount.value = Math.min(path.length,uniforms.strokeCount.value+1);
        previousStroke.copy(nextStroke);
      }
    } else if (mix.progress===0) {
      props.paint.material.uniforms.strokeCount.value=0;
    }
    lastDrawnProgress=mix.progress;
    props.knife.position.copy(position);
    props.knife.rotation.set(pitch,yaw,roll,toolRotation.order);
  }

  function updateSprayCup(timestamp) {
    if(!pour && pourQueue.length) {
      pour={index:pourQueue.shift(),start:timestamp,duration:pourQueue.length>=3?280:790};
      const hex=pigments[pour.index].hex;
      dispenser.color.color.set(hex);
      stream.material.color.set(hex);
    }
    const time=pour ? Math.min(1,(timestamp-pour.start)/pour.duration) : 1;
    dispenser.bottle.visible=Boolean(pour);
    stream.visible=Boolean(pour && time>.32 && time<.72);
    if(pour) {
      sprayer.cup.localToWorld(cupMouth.set(0,.485,0));
      const approach=ease(time/.30)*(1-ease((time-.72)/.28));
      const tilt=ease((time-.10)/.23)*(1-ease((time-.65)/.22));
      dispenser.bottle.rotation.z=THREE.MathUtils.lerp(-.40,-2.54,tilt);
      dispenser.bottle.rotation.y=.26;
      feedTip.copy(cupMouth);
      feedTip.x+=.035+(1-approach)*.74;
      feedTip.y+=.31+(1-approach)*.67;
      feedTip.z-=.035+(1-approach)*.32;
      dispenser.bottle.position.copy(feedTip).sub(feedOffset.set(0,.49,0).applyEuler(dispenser.bottle.rotation));
      if(stream.visible) {
        streamEnd.copy(cupMouth).addScaledVector(up,-.045).lerp(feedTip,1-ease((time-.32)/.08));
        streamAxis.subVectors(feedTip,streamEnd);
        stream.position.copy(feedTip).lerp(streamEnd,.5);
        const length=streamAxis.length();
        stream.quaternion.setFromUnitVectors(up,streamAxis.normalize());
        const tail=1-ease((time-.64)/.08);
        stream.scale.set(tail,length,tail);
      }
    }
    const visible=cupMix.weights.value;
    for(const [i,count] of mix.recipe.entries()) {
      const waiting=pourQueue.filter(index=>index===i).length;
      const flowing=pour?.index===i ? 1-ease((time-.32)/.4) : 0;
      visible[i]=Math.max(0,count-waiting-flowing);
    }
    const count=visible.reduce((sum,weight)=>sum+weight,0);
    const sprayTime=coating ? Math.min(1,(timestamp-coating.start)/sprayDuration) : 0;
    const fill=Math.min(.94,.24+.16*Math.sqrt(count))*(1-.87*ease((sprayTime-.22)/.64));
    sprayer.fluid.visible=count>.01;
    sprayer.fluid.scale.set(.64+fill*.36,fill,.64+fill*.36);
    if(mix.hex) sprayer.fluid.material.color.set(mix.hex);
    cupMix.blend.value=mix.progress;
    const stirring=(1-ease((mix.progress-.86)/.14))*ease(mix.progress/.24);
    sprayer.fluid.rotation.y=mix.angle*1.8;
    sprayer.fluid.rotation.z=Math.sin(mix.angle*2.1)*.05*stirring;
    const capOpen=coating ? 1-ease(sprayTime/.17) : 1;
    sprayer.capPivot.rotation.z=-1.61*capOpen;
    if(time===1) pour=null;
  }

  function drawCarComparison(width,height) {
    const split=Math.floor(width/2);
    renderer.setScissorTest(true);
    for(const [x,w,hex] of [[0,split,comparison[0]],[split,width-split,comparison[1]]]) {
      camera.aspect=w/height;
      camera.updateProjectionMatrix();
      coat.color.set(hex);
      renderer.setViewport(x,0,w,height);
      renderer.setScissor(x,0,w,height);
      renderer.render(scene,camera);
      renderer.shadowMap.autoUpdate=false;
    }
    renderer.shadowMap.autoUpdate=true;
    renderer.setScissorTest(false);
    renderer.setViewport(0,0,width,height);
  }

  function draw(timestamp) {
    frame=0;
    if (canvas.clientWidth<2 || canvas.clientHeight<2 || document.hidden) return;
    const width=canvas.clientWidth, height=canvas.clientHeight;
    const aspect=width/height;
    if(width!==drawnWidth || height!==drawnHeight) {
      renderer.setSize(width,height,false);
      const showPrint=width>=760;
      canvas.toggleAttribute('data-printed-cards', showPrint);
      for (const card of heldCards.cards) card.label.mesh.visible=showPrint;
      drawnWidth=width;
      drawnHeight=height;
    }
    if(camera.aspect!==aspect) {
      camera.aspect=aspect;
      camera.updateProjectionMatrix();
    }
    const inBooth=mode==='car' || mode==='car-results';
    bench.visible=mode==='mix';
    stand.visible=inBooth;
    sprayer.gun.visible=holder.visible=mode==='car';
    dispenser.bottle.visible=stream.visible=false;
    heldCards.group.visible=mode==='cards';
    scene.background.copy(inBooth ? boothBackdrop : mode==='mix' ? studioBackdrop : cardBackdrop);
    scene.fog.color.copy(scene.background);
    scene.environmentIntensity = mode==='mix' ? .72 : inBooth ? .94 : 1.03;
    lamps.hemi.intensity = mode==='mix' ? .42 : inBooth ? .36 : .70;
    lamps.key.intensity = mode==='mix' ? 2.74 : inBooth ? 2.08 : 2.37;
    lamps.key.color.copy(mode==='mix' ? warmKey : cleanKey);
    lamps.rim.intensity = mode==='mix' ? .66 : 1.40;
    if (mode==='mix') {
      camera.position.set(1.47,5.10,4.49);
      camera.lookAt(-.53,.12,-.13);
    } else if(mode==='car') {
      camera.position.set(4.05,2.03,5.38);
      camera.lookAt(.40,.69,-.07);
    } else if(mode==='car-results') {
      camera.position.set(5.7,2.83,7.4);
      camera.lookAt(0,.81,0);
    } else {
      camera.position.set(0,2.02,5.34);
      camera.lookAt(0,1.61,0);
      const reveal=cardStart===null ? 1 : ease((timestamp-cardStart)/590);
      heldCards.group.position.set(0,.24+1.43*reveal,.13*reveal);
      heldCards.group.scale.setScalar(.90);
      for(const {object,side} of heldCards.cards) {
        object.rotation.set(-.12+.14*reveal,-side*(.33-.27*reveal),side*(.15-.09*reveal));
      }
      if(reveal===1) cardStart=null;
    }
    if(inBooth && spin!==spinGoal) {
      const elapsed=lastSpinFrame ? Math.min(45,timestamp-lastSpinFrame) : 16;
      spin+= (spinGoal-spin)*(1-Math.exp(-elapsed/51));
      if(Math.abs(spinGoal-spin)<.002) spin=spinGoal;
      lastSpinFrame=timestamp;
    }
    pivot.rotation.y=spin-.24;
    const uniforms=props.paint.material.uniforms;
    uniforms.swirl.value=mix.progress;
    uniforms.flow.value=mix.angle;
    uniforms.weights.value=mix.recipe;
    if(mix.hex) uniforms.finalTint.value.set(mix.hex);
    props.paint.position.y=.204+Math.min(.038,mix.recipe.reduce((sum,count)=>sum+count,0)*.00125);
    props.paint.visible=Boolean(mix.hex && mix.progress>.014);
    if(mode==='mix') updateKnife(timestamp);
    props.drops.forEach((blob,i) => {
      const waiting=scoopQueue.filter(index=>index===i).length;
      const inMotion=scoop?.index===i && (timestamp-scoop.start)/scoop.duration<.73 ? 1 : 0;
      const shown=Math.max(0,mix.recipe[i]-waiting-inMotion);
      const size=.14+Math.sqrt(shown)*.095;
      blob.visible=shown>0 && mix.progress<.45;
      blob.scale.set(size,size*.39*(1-mix.progress),size);
    });
    spray.visible=false;
    if(mode==='car' && coating) {
      const t=Math.min(1,(timestamp-coating.start)/sprayDuration);
      coverage.value=ease((t-.22)/.56);
      const reach=ease((t-.09)/.21)*(1-ease((t-.78)/.22));
      const flare=ease((t-.20)/.09)*(1-ease((t-.72)/.15));
      sprayer.gun.position.set(gunRest.x-.49*reach,gunRest.y+.30*reach,gunRest.z+.24*reach);
      sprayer.gun.rotation.y=-.15-.13*reach+.28*reach*t;
      sprayer.trigger.rotation.z=.23*flare;
      spray.visible=flare>.01;
      spray.material.opacity=.52*flare;
      sprayer.gun.updateWorldMatrix(true,false);
      sprayer.gun.localToWorld(muzzle.set(-.592,.75,0));
      sprayDirection.set(-1,0,0).transformDirection(sprayer.gun.matrixWorld);
      for(let i=0;i<motes.length;i++) {
        const mote=motes[i];
        const step=(mote.step+t*4.1)%1;
        const spread=step*.39*mote.ring;
        positions[i*3]=muzzle.x+sprayDirection.x*step*1.92;
        positions[i*3+1]=muzzle.y+Math.cos(mote.angle)*spread;
        positions[i*3+2]=muzzle.z+sprayDirection.z*step*1.92+Math.sin(mote.angle)*spread;
      }
      mist.attributes.position.needsUpdate=true;
      if(t===1) {
        const complete=coating.complete;
        coating=null;
        queueMicrotask(complete);
      }
    }
    if(mode==='car') updateSprayCup(timestamp);
    if(mode==='car-results' && comparison) drawCarComparison(width,height);
    else renderer.render(scene,camera);
    if(scoop || scoopQueue.length || pour || pourQueue.length || cardStart!==null || coating || (inBooth && spin!==spinGoal)) invalidate();
  }

  function invalidate() {
    if (!frame) frame=requestAnimationFrame(draw);
  }

  function reportSceneStatus() {
    const inBooth=mode==='car' || mode==='car-results';
    report(contextPaused ? '3D paused. Color tools are available.' :
      inBooth ? vehicleMessage : mode==='cards' ? cardMessage : '',
      inBooth && !contextPaused && !requested && !!vehicleMessage);
  }

  async function selectCar(id) {
    if (requested===id) return;
    requested=id;
    if(active) {
      pivot.remove(active);
      active=null;
    }
    vehicleMessage='Loading 3D vehicle…';
    reportSceneStatus();
    try {
      const spec=vehicles[id];
      if (!models.has(id)) models.set(id,loader.loadAsync(spec.path).then(gltf=>prepareVehicle(gltf.scene, spec, coat)).catch(error=>{
        models.delete(id);
        throw error;
      }));
      const car=await models.get(id);
      if(requested!==id) return;
      active=car;
      pivot.add(active);
      // 车模就绪时异步准备调色杯材质，避免第一滴颜料触发同步着色器编译。
      renderer.compileAsync(sprayer.fluid,camera,scene).catch(()=>{});
      vehicleMessage='';
      reportSceneStatus();
      invalidate();
    } catch {
      if(requested!==id) return;
      requested='';
      vehicleMessage='3D unavailable · Color preview';
      reportSceneStatus();
    }
  }

  new ResizeObserver(invalidate).observe(canvas);
  document.addEventListener('visibilitychange',invalidate);
  canvas.addEventListener('webglcontextlost',event=>{
    event.preventDefault();
    contextPaused=true;
    reportSceneStatus();
    if(coating) {
      const complete=coating.complete;
      coating=null;
      complete();
    }
  });
  canvas.addEventListener('webglcontextrestored',()=>{
    contextPaused=false;
    reportSceneStatus();
    invalidate();
  });
  invalidate();
  function pointFromClient(x,y) {
    const rect=canvas.getBoundingClientRect();
    cursor.set((x-rect.left)/rect.width*2-1,1-(y-rect.top)/rect.height*2);
    ray.setFromCamera(cursor,camera);
  }

  function cancelCarEffects() {
    pour=null;
    pourQueue.length=0;
    coating=null;
    coverage.value=1;
    sprayer.gun.position.copy(gunRest);
    sprayer.gun.rotation.y=-.15;
    sprayer.trigger.rotation.z=0;
    invalidate();
  }
  return {
    show(nextMode) {
      if(nextMode!=='mix') {
        scoop=null;
        scoopQueue.length=0;
      }
      if(nextMode!=='cards') cardStart=null;
      mode=nextMode;
      reportSceneStatus();
      invalidate();
    },
    mix(state) { mix=state; invalidate(); },
    scoop(index) {
      scoopQueue.push(index);
      invalidate();
    },
    stopScooping() { scoop=null; scoopQueue.length=0; invalidate(); },
    hasPendingScoop() { return Boolean(scoop || scoopQueue.length); },
    pigmentAt(x,y) {
      if(mode!=='mix') return null;
      pointFromClient(x,y);
      let object=ray.intersectObjects(props.jars,true)[0]?.object;
      while(object && object.userData.pigment===undefined) object=object.parent;
      return object?.userData.pigment??null;
    },
    mixingPoint(x,y) {
      if(mode!=='mix') return null;
      pointFromClient(x,y);
      const point=ray.ray.intersectPlane(canvasPlane,new THREE.Vector3());
      if(!point) return null;
      const dx=point.x-props.bowl.position.x, dz=point.z-props.bowl.position.z;
      const radius=Math.hypot(dx,dz);
      if(radius>1.41) return null;
      const scale=radius>1.30 ? 1.30/radius : 1;
      return [props.bowl.position.x+dx*scale,props.bowl.position.z+dz*scale];
    },
    compareColors(target,mixed,pigment,animate) {
      heldCards.cards[0].surface.material.color.set(target);
      heldCards.cards[1].surface.material.color.set(mixed);
      heldCards.cards[0].label.update(target);
      heldCards.cards[1].label.update(mixed);
      for (const card of heldCards.cards) card.tintGlove(mixed,pigment);
      cardStart=animate ? performance.now() : null;
      invalidate();
    },
    selectCar,
    carReady() {return Boolean(active) && !contextPaused;},
    cancelCarEffects,
    finishPour() {
      // 提交后按完整配方混合，合并尚未播放的逐滴动画。
      pour=null;
      pourQueue.length=0;
      invalidate();
    },
    pourPigment(index) {pourQueue.push(index);invalidate();},
    rotate(amount,animate=false) {
      spinGoal+=amount;
      if(!animate) spin=spinGoal;
      lastSpinFrame=0;
      invalidate();
    },
    setCarTarget(hex) {
      comparison=null;
      coat.color.set(hex);
      spin=spinGoal=0;
      cancelCarEffects();
    },
    sprayCar(hex,complete) {
      if(contextPaused) {
        complete();
        return;
      }
      previousCoat.value.copy(coat.color);
      coat.color.set(hex);
      spray.material.color.set(hex);
      coverage.value=0;
      coating={start:performance.now(),complete};
      invalidate();
    },
    setCarComparison(target,paint) {
      comparison=[target,paint];
      cancelCarEffects();
    },
  };
}
