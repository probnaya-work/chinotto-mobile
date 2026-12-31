import type { ExpoWebGLRenderingContext } from 'expo-gl';

// Material and deformation from the approved 4.8-second silk study.
const vertex = `#version 300 es
precision highp float;
in vec2 uv;
uniform float time, phase, amplitude, aspect, projectionScale;
out vec3 pos;
out vec3 normal;
out vec2 thread;
const float tau=6.28318530718;
vec3 surface(float a,float u){
 float r=46.+26.*u+amplitude*sin(2.*a+phase+u*3.1)+5.*sin(3.*a+u*4.);
 float twist=a+.6*u+.18*sin(a+phase);
 vec2 p=r*vec2(cos(twist),sin(twist));
 vec2 xy=vec2(1.14*p.x+.45*p.y+15.*sin(u*3.14159265)-10.,-.66*p.y+.29*p.x-14.*(u-.5)+5.)*.01;
 float z=.30*sin(a+.42)+.18*cos(2.*a+phase+2.6*u)+.19*(u-.5)*cos(a-.8);
 // A wave runs along the ribbon; its crest reaches adjacent threads a little later.
 float wave=sin(2.*a-time-1.10*u), tremor=sin(3.*a+3.*time-.8*u);
 xy.y+=.072*wave+.021*tremor;
 xy.x+=.030*cos(2.*a-time-.8*u);
 z+=.115*wave+.027*tremor;
 float pitch=.115*sin(time), yaw=.145*cos(time);
 vec3 q=vec3(xy.x,xy.y,z);
 q=vec3(cos(yaw)*q.x+sin(yaw)*q.z,q.y,cos(yaw)*q.z-sin(yaw)*q.x);
 return vec3(q.x,cos(pitch)*q.y-sin(pitch)*q.z,sin(pitch)*q.y+cos(pitch)*q.z);
}
void main(){
 float a=uv.x*tau;
 pos=surface(a,uv.y);
 vec3 along=surface(a+.001,uv.y)-surface(a-.001,uv.y);
 vec3 across=surface(a,uv.y+.001)-surface(a,uv.y-.001);
 normal=normalize(cross(along,across));
 thread=uv;
 float w=1.-.085*pos.z;
 gl_Position=vec4(projectionScale*pos.x/aspect,projectionScale*pos.y,-.35*pos.z,w);
}`;

const fragment = `#version 300 es
precision highp float;
in vec3 pos,normal;
in vec2 thread;
uniform float time;
out vec4 outColor;
void main(){
 vec3 n=normalize(normal), eye=normalize(vec3(0.,0.,8.)-pos);
 if(dot(n,eye)<0.)n=-n;
 vec3 refl=reflect(-eye,n);
 float h=clamp(.56+.36*pos.x+.32*pos.y+.20*pos.z,0.,1.);
 vec3 moss=vec3(.31,.38,.28), willow=vec3(.81,.87,.70);
 vec3 ink=mix(moss,willow,h);
 float nd=clamp(dot(n,normalize(vec3(-.2,.72,.68))),0.,1.);
 ink*=.71+.34*nd;
 float pearl=smoothstep(.52,.98,dot(refl,normalize(vec3(.35,.68,.68))));
 float rim=pow(1.-max(0.,dot(n,eye)),2.);
 ink+=vec3(.29,.30,.23)*pearl+vec3(.10,.12,.095)*rim;
 ink+=vec3(.044,.064,.071)*smoothstep(.64,.99,dot(refl,normalize(vec3(-.7,-.12,.69))));
 // Band-limit the thread pattern at the actual pixel footprint. When shrinking
 // the figure, fine lines approach their average coverage instead of sparkling.
 float r=thread.y*56.;
 float w=max(.0001,fwidth(r));
 float integral=sin(3.14159*min(w,1.))/(3.14159*min(w,1.));
 float fiber=.5+.5*cos(r*6.2831853)*integral*(1.-smoothstep(.65,1.,w));
 float angleTint=smoothstep(.25,.9,1.-dot(n,eye));
 ink+=mix(vec3(.028,.025,.014),vec3(.047,.075,.078),angleTint);
 ink*=.94+.08*cos(6.28318*(thread.y-.67));
 float silk=.52+.48*fiber;
 float weave=.5+.5*cos(r*1.570796+.22*sin(thread.x*6.28318));
 silk*=.92+.08*weave;
 float groove=smoothstep(.03,.46,fiber);
 ink=mix(vec3(.082,.091,.077), ink*silk, .46+.54*groove);
 
 outColor=vec4(ink,1.);
}`;

export function silkShape(text: string) {
  const lengths = (text.match(/[\p{L}\p{N}]+/gu) ?? []).map(word => word.length);
  const mean = lengths.reduce((sum, length) => sum + length, 0) / Math.max(1, lengths.length);
  return {
    amplitude: 10 + 1.8 * Math.min(10, mean),
    phase: .05 * lengths.slice(0, 5).reduce((sum, length, i) => sum + (i + 1) * length, 0),
  };
}

const longitude = 240, across = 64;

// Bound every vertex for the whole loop. The sin/cos displacements in surface()
// have bounded amplitudes, so folds between sampled frames have room as well.
export function silkBounds(shape: ReturnType<typeof silkShape>) {
  let x = 0, y = 0;
  for (let i = 0; i <= longitude; i++) {
    const a = i * 2 * Math.PI / longitude;
    for (let j = 0; j <= across; j++) {
      const u = j / across;
      const r = 46 + 26 * u + shape.amplitude * Math.sin(2*a + shape.phase + 3.1*u) + 5*Math.sin(3*a + 4*u);
      const twist = a + .6*u + .18*Math.sin(a + shape.phase);
      const px = r * Math.cos(twist), py = r * Math.sin(twist);
      const baseX = Math.abs((1.14*px + .45*py + 15*Math.sin(u*Math.PI) - 10) * .01) + .030;
      const baseY = Math.abs((-.66*py + .29*px - 14*(u-.5) + 5) * .01) + .072 + .021;
      const baseZ = Math.abs(.30*Math.sin(a+.42) + .18*Math.cos(2*a+shape.phase+2.6*u) + .19*(u-.5)*Math.cos(a-.8)) + .115 + .027;
      const yawZ = baseZ + Math.sin(.145) * baseX;
      const minW = 1 - .085 * (yawZ + Math.sin(.115)*baseY);
      x = Math.max(x, (baseX + Math.sin(.145)*baseZ) / minW);
      y = Math.max(y, (baseY + Math.sin(.115)*yawZ) / minW);
    }
  }
  return { x, y };
}

export function silkProjection(bounds: { x: number; y: number }, aspect: number) {
  // 0.88 in clip space leaves at least 6% of the view free at each edge.
  return Math.min(1.17, .88 * aspect / bounds.x, .88 / bounds.y);
}

function createMesh(longitude: number, across: number) {
  const vertices = new Float32Array((longitude + 1) * (across + 1) * 2);
  const indices = new Uint16Array(longitude * across * 6);
  let index = 0;
  for (let i = 0; i <= longitude; i++) {
    for (let j = 0; j <= across; j++) {
      const k = i * (across + 1) + j;
      vertices[2 * k] = i / longitude;
      vertices[2 * k + 1] = j / across;
      if (i < longitude && j < across) {
        const next = k + across + 1;
        indices.set([k, next, k + 1, k + 1, next, next + 1], index);
        index += 6;
      }
    }
  }
  return { vertices, indices };
}

let sharedMesh: ReturnType<typeof createMesh> | undefined;
let softwareMesh: ReturnType<typeof createMesh> | undefined;

// The iOS simulator draws on the CPU. Keep the shader's 56 threads and the
// full bounds calculation, but sample fewer points on the underlying surface.
export function silkMesh(renderer: string) {
  if (renderer === 'Apple Software Renderer') {
    return softwareMesh ??= createMesh(96, 20);
  }
  return sharedMesh ??= createMesh(longitude, across);
}

export function createSilkRenderer(gl: ExpoWebGLRenderingContext, text: string, background: string) {
  const program = gl.createProgram();
  const vertices = gl.createBuffer(), elements = gl.createBuffer();
  const dispose = () => {
    gl.deleteBuffer(vertices);
    gl.deleteBuffer(elements);
    gl.deleteProgram(program);
  };
  try {
    if (!program || !vertices || !elements) throw new Error('Silk surface unavailable');
    for (const [stage, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
      const shader = gl.createShader(stage);
      if (!shader) throw new Error('Silk shader unavailable');
      try {
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) ?? 'Shader compilation failed');
        gl.attachShader(program, shader);
      } finally { gl.deleteShader(shader); }
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? 'Program link failed');
    gl.useProgram(program);
    const renderer = gl.getParameter(gl.RENDERER);
    const mesh = silkMesh(renderer);
    gl.bindBuffer(gl.ARRAY_BUFFER, vertices);
    gl.bufferData(gl.ARRAY_BUFFER, mesh.vertices, gl.STATIC_DRAW);
    const uv = gl.getAttribLocation(program, 'uv');
    gl.vertexAttribPointer(uv, 2, gl.FLOAT, false, 0, 0);
    gl.enableVertexAttribArray(uv);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, elements);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.indices, gl.STATIC_DRAW);

    const shape = silkShape(text);
    gl.uniform1f(gl.getUniformLocation(program, 'amplitude'), shape.amplitude);
    gl.uniform1f(gl.getUniformLocation(program, 'phase'), shape.phase);
    const bounds = silkBounds(shape);
    const scale = gl.getUniformLocation(program, 'projectionScale');
    const time = gl.getUniformLocation(program, 'time'), aspect = gl.getUniformLocation(program, 'aspect');
    const rgb = parseInt(background.slice(1), 16);
    gl.clearColor(((rgb >> 16) & 255) / 255, ((rgb >> 8) & 255) / 255, (rgb & 255) / 255, 1);
    gl.enable(gl.DEPTH_TEST);
    return {
      draw(milliseconds: number, width: number, height: number) {
        if (!width || !height) return;
        gl.viewport(0, 0, width, height);
        gl.uniform1f(aspect, width / height);
        gl.uniform1f(scale, silkProjection(bounds, width / height));
        gl.uniform1f(time, (milliseconds % 4800) * (Math.PI * 2 / 4800));
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        gl.drawElements(gl.TRIANGLES, mesh.indices.length, gl.UNSIGNED_SHORT, 0);
        gl.endFrameEXP();
        // This driver can queue frames indefinitely without presenting them.
        if (renderer === 'Apple Software Renderer') gl.flushEXP();
      },
      dispose,
    };
  } catch (error) {
    dispose();
    throw error;
  }
}
