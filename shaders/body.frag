#version 300 es
precision highp float;
precision highp int;
in vec4 color;
in vec2 st;
in vec3 worldNormal;
in vec3 eye;
in vec3 bary;
flat in float index;
layout(location=0) out vec4 paint;
layout(location=1) out vec4 light;
uniform int shape;
uniform int finish;
uniform vec4 surface; // size, stroke, bevel, shine
uniform vec3 exposure; // opacity, emission, bloom
uniform float density;
uniform sampler2D picture;
uniform bool mapped;

#include "materials.glsl"

float mask() {
    vec2 uv = st-.5;
    vec2 q = abs(uv), n;
    float d;
    if (shape == 0) {
        vec2 a = q - (.5 - surface.z);
        vec2 edge = max(a,vec2(0.));
        float corner = length(edge);
        d = corner + min(max(a.x,a.y),0.) - surface.z;
        n = corner>.000001 ? edge/corner :
            (a.x>=a.y ? vec2(1.,0.) : vec2(0.,1.));
        n *= mix(vec2(-1.),vec2(1.),step(vec2(0.),uv));
    } else {
        float r = length(uv);
        d = r-.5;
        n = r>.000001 ? uv/r : vec2(1.,0.);
    }
    // Project the local normal through the texture Jacobian. Measuring
    // the distance field itself across a pixel quad breaks down near a
    // tiny circle's center and makes diagonal edges visibly heavier.
    float aa = max(length(vec2(dot(n,dFdx(st)),dot(n,dFdy(st)))),.000001);
    float outside = clamp(.5 - d/aa,0.,1.);
    if (shape == 2 || finish == 4) {
        float width = surface.y/max(.0001,surface.x);
        float inside = clamp(.5 - (d+width)/aa,0.,1.);
        outside -= inside;
    }
    return outside;
}

void main() {
    vec4 c = material(color,worldNormal,normalize(eye),finish,surface.w);
    if (shape <= 2) {
        c.a *= mask();
    } else if (shape != 18 && shape != 19 && finish == 4) {
        vec3 pixels = bary/max(fwidth(bary),vec3(.00001));
        float w = min(pixels.x,min(pixels.y,pixels.z));
        c.a *= clamp(.5 + surface.y*.5*density - w,0.,1.);
    }
    if (mapped) {
        vec4 sampleColor=texture(picture,vec2(st.x,1.-st.y));
        c.rgb *= sampleColor.rgb / max(.000001, sampleColor.a);
        c.a *= sampleColor.a;
    }
    float alpha = clamp(c.a*exposure.x,0.,1.);
    if (alpha < .001) discard;
    vec3 rgb = clamp(c.rgb,0.,1.);
    paint = vec4(rgb*alpha,alpha);
    float gain = exposure.y + exposure.z*smoothstep(.35,1.,max(max(rgb.r,rgb.g),rgb.b));
    light = vec4(paint.rgb*gain,alpha);
}
