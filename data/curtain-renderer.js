function createViewer(gl, parts) {
  const shaders = [], buffers = []
  const program = gl.createProgram()
  if (!program) throw Error('Cannot allocate GPU program')
  const dispose = () => {
    buffers.forEach(b => gl.deleteBuffer(b))
    shaders.forEach(s => gl.deleteShader(s))
    gl.deleteProgram(program)
  }
  try {
    const addShader = (type, source) => {
      const s = gl.createShader(type)
      if (!s) throw Error('Cannot allocate GPU shader')
      shaders.push(s)
      gl.shaderSource(s, source); gl.compileShader(s)
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s))
      gl.attachShader(program, s)
    }
    addShader(gl.VERTEX_SHADER, `
      attribute vec3 position, normal;
      uniform vec2 orbit, frame;
      varying vec3 n;
      vec3 turn(vec3 p) {
        float c=cos(orbit.x), s=sin(orbit.x);
        vec3 q=vec3(c*p.x+s*p.z,p.y,-s*p.x+c*p.z);
        c=cos(orbit.y); s=sin(orbit.y);
        return vec3(q.x,c*q.y-s*q.z,s*q.y+c*q.z);
      }
      void main() {
        vec3 p=turn(position);
        n=turn(normal);
        gl_Position=vec4(p.xy*frame, -p.z*0.4, 1.0);
      }`)
    addShader(gl.FRAGMENT_SHADER, `
      precision mediump float;
      uniform vec3 rgb;
      varying vec3 n;
      void main() {
        vec3 d=normalize(n);
        float light=0.48+0.52*max(0.0,dot(d,normalize(vec3(-0.50,0.58,0.68))));
        gl_FragColor=vec4(pow(max(rgb*light,0.0),vec3(0.4545)),1.0);
      }`)
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program))
    const pos = gl.getAttribLocation(program, 'position'), nor = gl.getAttribLocation(program, 'normal')
    const orbit = gl.getUniformLocation(program, 'orbit'), frame = gl.getUniformLocation(program, 'frame')
    const rgb = gl.getUniformLocation(program, 'rgb')
    const buffer = (target, data) => {
      const b = gl.createBuffer()
      if (!b) throw Error('Cannot allocate GPU buffer')
      buffers.push(b)
      gl.bindBuffer(target, b); gl.bufferData(target, data, gl.STATIC_DRAW)
      return b
    }
    const meshes = parts.map(p => ({
      pos: buffer(gl.ARRAY_BUFFER, p.position), nor: buffer(gl.ARRAY_BUFFER, p.normal),
      index: buffer(gl.ELEMENT_ARRAY_BUFFER, p.indices), count: p.indices.length, rgb: p.rgb
    }))
    const attribute = (slot, b) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.enableVertexAttribArray(slot)
      gl.vertexAttribPointer(slot, 3, gl.FLOAT, false, 0, 0)
    }
    return {
      dispose,
      draw(width, height, yaw, pitch) {
        gl.viewport(0, 0, width, height)
        gl.clearColor(0.956, 0.937, 0.909, 1)
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
        gl.enable(gl.DEPTH_TEST)
        gl.useProgram(program)
        gl.uniform2f(orbit, yaw, pitch)
        gl.uniform2f(frame, 0.86*Math.min(1,height/width), 0.86*Math.min(1,width/height))
        for (const m of meshes) {
          attribute(pos, m.pos); attribute(nor, m.nor)
          gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, m.index)
          gl.uniform3f(rgb, ...m.rgb)
          gl.drawElements(gl.TRIANGLES, m.count, gl.UNSIGNED_SHORT, 0)
        }
      }
    }
  } catch (e) { dispose(); throw e }
}
module.exports = { createViewer }
