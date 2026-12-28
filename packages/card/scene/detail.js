import * as T from 'three'

// Restore fine contrast lost when the browser scales the supersampled image
// to the display. Only the 3D layer passes through here.
const fragmentShader = /* glsl */`
uniform sampler2D resolved;
uniform int radius;
uniform float amount;
float luma(vec3 c){return dot(c,vec3(.2126,.7152,.0722));}
void main(){
 ivec2 uv=ivec2(gl_FragCoord.xy),size=textureSize(resolved,0);
 vec4 c=texelFetch(resolved,uv,0);
 if(c.a<.998||min(uv.x,uv.y)<radius||min(size.x-uv.x,size.y-uv.y)<=radius){
  gl_FragColor=c;return;
 }
 ivec2 dx=ivec2(radius,0),dy=ivec2(0,radius);
 vec4 n=texelFetch(resolved,uv+dy,0),s=texelFetch(resolved,uv-dy,0);
 vec4 e=texelFetch(resolved,uv+dx,0),w=texelFetch(resolved,uv-dx,0);
 vec4 a=vec4(luma(n.rgb),luma(s.rgb),luma(e.rgb),luma(w.rgb));
 float y=luma(c.rgb);
 float lo=min(y,min(min(a.x,a.y),min(a.z,a.w)));
 float hi=max(y,max(max(a.x,a.y),max(a.z,a.w)));
 float edge=hi-lo;
 float weight=smoothstep(.996,1.,min(min(n.a,s.a),min(e.a,w.a)));
 float gain=amount*weight*(1.-smoothstep(.23,.78,edge));
 float fine=y-dot(a,vec4(.25));
 float limit=min(.04,.18*edge);
 float delta=clamp(fine*gain,-limit,limit);
 delta=clamp(delta,-min(c.r,min(c.g,c.b)),1.-max(c.r,max(c.g,c.b)));
 gl_FragColor=vec4(c.rgb+delta,c.a);
}`

export function createOverviewDetail(renderer) {
  const uniforms = { resolved: { value: null }, radius: { value: 1 }, amount: { value: 0 } }
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3))
  const material = new T.ShaderMaterial({
    uniforms,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    blending: T.NoBlending,
    vertexShader: 'void main(){gl_Position=vec4(position,1.);}',
    fragmentShader,
  })
  const mesh = new T.Mesh(geometry, material), camera = new T.Camera()
  mesh.frustumCulled = false
  const gl = renderer.getContext()
  let copy

  function resolve(cssWidth, spanMetres) {
    uniforms.amount.value = 0.88 * T.MathUtils.smoothstep(spanMetres, 6.25, 12)
    if (!uniforms.amount.value) return
    const width = gl.drawingBufferWidth, height = gl.drawingBufferHeight
    if (!width || !height) return
    if (!copy || copy.image.width !== width || copy.image.height !== height) {
      copy?.dispose()
      copy = new T.FramebufferTexture(width, height)
      uniforms.resolved.value = copy
    }
    const displayed = cssWidth * Math.max(1, window.devicePixelRatio || 1)
    uniforms.radius.value = Math.max(1, Math.round(width / displayed))
    renderer.copyFramebufferToTexture(copy)
    const clear = renderer.autoClear
    renderer.autoClear = false
    try { renderer.render(mesh, camera) } finally { renderer.autoClear = clear }
  }

  function dispose() {
    copy?.dispose()
    geometry.dispose()
    material.dispose()
  }
  return { resolve, dispose }
}
