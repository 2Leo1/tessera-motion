#version 300 es
precision highp float;
layout(location=0) in float cornerIndex;
out vec2 uv;
void main(){
    int vertex = int(cornerIndex);
    uv = vec2((vertex<<1)&2,vertex&2);
    gl_Position=vec4(uv*2.-1.,0.,1.);
}
