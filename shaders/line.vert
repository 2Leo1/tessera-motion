#version 300 es
precision highp float;
layout(location=0) in float cornerIndex;
layout(location=3) in vec4 first;
layout(location=4) in vec4 last;
layout(location=5) in vec4 tintA;
layout(location=6) in vec4 tintB;
uniform vec4 view;
uniform float density;
flat out vec4 fromColor;
flat out vec4 toColor;
flat out vec3 metric;
out vec2 local;

void main() {
    float zLimit = .999*view.z;
    vec4 a = first, b = last;
    fromColor = tintA;
    toColor = tintB;
    float wa = 1., wb = 1.;
    if (view.w == 0.) {
        if (min(a.z,b.z) >= zLimit) { gl_Position = vec4(2.,2.,2.,1.); return; }
        if (a.z > zLimit) {
            float t = (a.z-zLimit)/(a.z-b.z);
            a = mix(a,b,t);
            fromColor = mix(tintA,tintB,t);
        }
        if (b.z > zLimit) {
            float t = (b.z-zLimit)/(b.z-a.z);
            b = mix(b,a,t);
            toColor = mix(tintB,tintA,t);
        }
        wa = max(.001,1.-a.z/view.z);
        wb = max(.001,1.-b.z/view.z);
    }
    vec2 origin = a.xy/wa*density;
    vec2 delta = b.xy/wb*density-origin;
    float len = length(delta);
    vec2 tangent = len > .0001 ? delta/len : vec2(1.,0.);
    vec2 perp = vec2(-tangent.y,tangent.x);
    vec2 sizes = .5*density*vec2(a.w/wa,b.w/wb);
    metric = vec3(sizes,len);
    int i = int(cornerIndex);
    float radius = max(sizes.x,sizes.y)+1.;
    local.x = (i == 0 || i == 3 || i == 5) ? -radius : len+radius;
    local.y = (i == 0 || i == 1 || i == 3) ? -radius : radius;
    vec2 xy = (origin+tangent*local.x+perp*local.y)/density;
    gl_Position = vec4(xy*view.xy,0.,1.);
}
