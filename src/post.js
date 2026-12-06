import * as THREE from 'three';

// Two passes: a normal+depth pass of layer 0 (room, hallway, terrain), then
// the lit scene. A composite pass inks silhouettes and creases, applies
// exposure and a little paper grain.
export class ToonPost {
  constructor(renderer, scene, camera, { samples = 4, stencil = false } = {}) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;

    this.sceneRT = new THREE.WebGLRenderTarget(2, 2, { samples, depthBuffer: true, stencilBuffer: stencil });
    this.normalRT = new THREE.WebGLRenderTarget(2, 2, { depthBuffer: true });
    this.normalRT.depthTexture = new THREE.DepthTexture(2, 2, THREE.UnsignedIntType);
    this.normalMat = new THREE.MeshNormalMaterial();

    this.uniforms = {
      tScene: { value: this.sceneRT.texture },
      tNormal: { value: this.normalRT.texture },
      tDepth: { value: this.normalRT.depthTexture },
      uTexel: { value: new THREE.Vector2(1 / 2, 1 / 2) },
      uNear: { value: camera.near },
      uFar: { value: camera.far },
      uOutline: { value: 0.85 },
      uThickness: { value: 1.2 },
      uExposure: { value: 0 },
      uGrain: { value: 0.02 },
      uTime: { value: 0 },
      uInk: { value: new THREE.Color(0x1d1626) },
      uFade: { value: 0 },
      uFadeColor: { value: new THREE.Color(0xd9c4ef) },
    };

    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      depthTest: false,
      depthWrite: false,
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: /* glsl */ `
        precision highp float;
        #include <packing>
        uniform sampler2D tScene, tNormal, tDepth;
        uniform vec2 uTexel;
        uniform float uNear, uFar, uOutline, uThickness, uExposure, uGrain, uTime, uFade;
        uniform vec3 uInk, uFadeColor;
        varying vec2 vUv;
        float linDepth(vec2 uv) {
          float z = texture2D(tDepth, uv).r;
          return -perspectiveDepthToViewZ(z, uNear, uFar);
        }
        float hash21(vec2 p) {
          vec3 p3 = fract(vec3(p.xyx) * 0.1031);
          p3 += dot(p3, p3.yzx + 33.33);
          return fract((p3.x + p3.y) * p3.z);
        }
        vec3 nrm(vec2 uv) { return texture2D(tNormal, uv).xyz * 2.0 - 1.0; }
        void main() {
          vec3 col = texture2D(tScene, vUv).rgb;
          vec2 o = uTexel * uThickness;
          float d  = linDepth(vUv);
          float dl = linDepth(vUv - vec2(o.x, 0.0));
          float dr = linDepth(vUv + vec2(o.x, 0.0));
          float du = linDepth(vUv + vec2(0.0, o.y));
          float dd = linDepth(vUv - vec2(0.0, o.y));
          float dEdge = (abs(dl + dr - 2.0 * d) + abs(du + dd - 2.0 * d)) / max(d, 0.001);
          dEdge = smoothstep(0.012, 0.045, dEdge);
          vec3 n = nrm(vUv);
          float nEdge = (1.0 - dot(n, nrm(vUv - vec2(o.x, 0.0))))
                      + (1.0 - dot(n, nrm(vUv + vec2(o.x, 0.0))))
                      + (1.0 - dot(n, nrm(vUv + vec2(0.0, o.y))))
                      + (1.0 - dot(n, nrm(vUv - vec2(0.0, o.y))));
          nEdge = smoothstep(0.3, 0.9, nEdge);
          float fade = 1.0 - smoothstep(60.0, 450.0, min(d, dl)) * 0.75;
          float edge = max(dEdge, nEdge) * uOutline * fade;
          col = mix(col, uInk, edge);
          col *= exp2(uExposure);
          float g = hash21(floor(gl_FragCoord.xy * 0.5) + fract(uTime) * 17.0);
          col += (g - 0.5) * uGrain;
          col = mix(col, uFadeColor, uFade);
          gl_FragColor = vec4(col, 1.0);
          #include <colorspace_fragment>
        }`,
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
    this.quad.frustumCulled = false;
    this.quadScene = new THREE.Scene();
    this.quadScene.add(this.quad);
    this.quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.clearNormal = new THREE.Color(0.5, 0.5, 1.0);
    this.clearScene = new THREE.Color(0xd3c2ec);
  }

  setSize(w, h) {
    w = Math.max(2, w); h = Math.max(2, h);
    this.sceneRT.setSize(w, h);
    this.normalRT.setSize(w, h);
    this.uniforms.uTexel.value.set(1 / w, 1 / h);
  }

  render(time) {
    const { renderer, scene, camera } = this;
    this.uniforms.uTime.value = time;
    this.uniforms.uNear.value = camera.near;
    this.uniforms.uFar.value = camera.far;

    const mask = camera.layers.mask;
    camera.layers.set(0);
    scene.overrideMaterial = this.normalMat;
    renderer.setRenderTarget(this.normalRT);
    renderer.setClearColor(this.clearNormal, 1);
    renderer.clear();
    renderer.render(scene, camera);
    scene.overrideMaterial = null;
    camera.layers.mask = mask;

    renderer.setRenderTarget(this.sceneRT);
    renderer.setClearColor(this.clearScene, 1);
    renderer.clear();
    renderer.render(scene, camera);

    renderer.setRenderTarget(null);
    renderer.render(this.quadScene, this.quadCam);
  }
}
