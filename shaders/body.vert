#version 300 es
precision highp float;
layout(location=0) in vec3 position;
layout(location=1) in vec3 normal;
layout(location=2) in vec2 uv;
layout(location=3) in vec4 row0;
layout(location=4) in vec4 row1;
layout(location=5) in vec4 row2;
layout(location=6) in vec4 tint;

uniform vec4 view; // 2/width, -2/height, lens distance, orthographic
uniform int shape;
uniform float density;
out vec4 color;
out vec2 st;
out vec3 worldNormal;
out vec3 eye;
out vec3 bary;
flat out float index;

void main() {
    // All vertices of an unrevealed instance lie past the clip plane.
    if (tint.a <= 0.) { gl_Position=vec4(0.,0.,2.,1.); return; }
    mat3 m = transpose(mat3(row0.xyz, row1.xyz, row2.xyz));
    vec3 center = vec3(row0.w,row1.w,row2.w);
    vec3 scale2 = max(vec3(1e-12),vec3(dot(m[0],m[0]),dot(m[1],m[1]),dot(m[2],m[2])));
    vec3 p = position;
    st = uv;
    if (shape <= 2) {
        float projected = view.w > 0. ? 1. : max(.001,1.-center.z/view.z);
        vec2 guard = min(vec2(32.),projected*2.8/(sqrt(scale2.xy)*density));
        p.xy *= 1.+guard;
        st = p.xy + .5;
    }
    vec3 q = center + m*p;
    float w = 1.-q.z/view.z;
    vec2 zw = view.w > 0. ? vec2(q.z/(128.*view.z),1.) : vec2(.002-w,w);
    gl_Position = vec4(q.xy*view.xy,zw);
    color = tint;
    eye = view.w > 0. ? vec3(0.,0.,1.) : vec3(0.,0.,view.z)-q;
    worldNormal = m*(normal/scale2);
    int id = gl_VertexID%3;
    bary = id==0 ? vec3(1,0,0) : (id==1 ? vec3(0,1,0) : vec3(0,0,1));
    index = float(gl_InstanceID);
}
