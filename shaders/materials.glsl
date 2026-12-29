// Inputs: color rgb sRGB [0,1], normal normal matrix columns / squared scale,
// v unit from surface towards camera (0,0,1 when orthographic), y increases down.
// Apply blend after material in framebuffer sRGB, no output gamma conversion.
vec4 material(vec4 color, vec3 normal, vec3 v, int mat, float shine) {
    if (mat == 0 || mat == 4) return color; // 4 wire via barycentric edges
    vec3 n = normalize(normal);
    if (dot(n,v) < 0.) n = -n;
    float ndv = clamp(dot(n, v), 0., 1.);
    float rim = (1.-ndv)*(1.-ndv);
    if (mat == 5) return vec4(n*.5+.5, color.a);
    vec3 L = vec3(-.48, -.64, .60);
    float d = dot(n, L);
    if (mat == 6) {
        float steps = ndv < .12 ? .06 : d > .72 ? 1. : d > .12 ? .72 : .34;
        return vec4(color.rgb*steps, color.a);
    }
    vec3 r = 2.*ndv*n-v;
    float high = pow(max(dot(r,L),0.),16.);
    if (mat == 1) {
        vec3 base = color.rgb*(.33 + .68*max(d,0.) - .09*n.y);
        return vec4(base + shine*(high + rim*vec3(.23,.36,.53)),color.a);
    }
    if (mat == 3) {
        vec3 tint = color.rgb*(.65+.35*rim);
        return vec4(tint + shine*(high+rim*.88), color.a*(.22+.78*max(rim,high)));
    }
    // Brushed metal. A slanted softbox, dark horizon and strip reflection.
    float h = r.y + r.x*.22;
    float sky = .5-.5*r.y;
    float strip = 1.-smoothstep(.0,.09,abs(h-.13));
    float softbox = 1.-smoothstep(.05,.46,abs(h+.42));
    vec3 env = mix(vec3(.32,.23,.22),vec3(.58,.78,1.),sky);
    vec3 base = color.rgb*(.18+.3*sky+.3*softbox);
    return vec4(base + shine*(env*(.2+.65*softbox+.38*rim)+strip+high),color.a);
}
