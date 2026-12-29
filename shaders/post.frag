#version 300 es
precision highp float;
in vec2 uv;
uniform sampler2D scene;
uniform sampler2D halo;
uniform vec4 effects; // vignette, dispersion in pixels, grain, has bloom
uniform vec2 viewport;
uniform float time;
uniform int mirror;
out vec4 result;
float random(vec3 x) {
    vec3 v = fract(x*vec3(.1031,.1030,.0973));
    v += dot(v,v.yzx + 33.33);
    return fract((v.x+v.y)*v.z);
}
void main() {
    vec2 p = uv-.5;
    vec2 q = p;
    if (mirror == 1) q.x = -abs(p.x);
    if (mirror == 2) q.y = abs(p.y);
    if (mirror > 2) {
        vec2 r = q*viewport;
        float wedge = 6.28318530718/float(mirror);
        float a = abs(mod(atan(r.y,r.x+.00001)+.5*wedge,wedge)-.5*wedge);
        q = vec2(cos(a),sin(a))*length(r)/viewport;
    }
    vec2 st = q+.5;
    vec4 c = texture(scene,st);
    if (effects.y > 0.) {
        vec2 split = effects.y*p*(1.+dot(p,p)*3.)/viewport;
        vec4 r = texture(scene,st+split);
        vec4 b = texture(scene,st-split);
        c.r = r.r;
        c.b = b.b;
        c.a = max(c.a,max(r.a,b.a));
    }
    if (effects.w > 0.) {
        vec3 glow = texture(halo,st).rgb;
        c.rgb += glow * (1.-.55*c.rgb);
        c.a = max(c.a,max(c.r,max(c.b,c.g)));
    }
    c.rgb *= max(0.,1.-effects.x*smoothstep(.04,.55,dot(p,p)));
    if (effects.z > 0.) c.rgb += c.a*effects.z*(random(vec3(gl_FragCoord.xy,time))-.5)*.24;
    result = clamp(c,0.,1.);
}
