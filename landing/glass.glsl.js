// Threads of light behind reeded glass. Distances are in CSS pixels.
export const FRAG = `#version 300 es
precision highp float;
uniform vec2 uRes, uCore; uniform float uRatio, uT, uFail, uCrack, uSlip, uFlute, uSmall, uStill;
uniform vec4 uThread[6], uGlass; // thread: start x, start y, shares the part, brightness
out vec4 o;
float hash(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float n1(float x){ float i=floor(x), f=fract(x); return mix(hash(vec2(i,7.)),hash(vec2(i+1.,7.)),f); }
float path(int i, float x, float pull){
  vec4 t=uThread[i]; float k=float(i);
  float away=uCore.y+(i==0?-1.:1.)*(uGlass.w-uGlass.y)*(i==5?.42:.3);
  float to=t.z>.5 ? uCore.y+(k-2.)*4. : away;
  return mix(t.y+(1.-uStill)*sin(x*.007+k*2.+uT*.25)*5.*uSmall*smoothstep(0.,160.,x-t.x), to, pull); }
// Light reaching p: .x is bone light, .y is the red of the shared part.
vec2 light(vec2 p, float soft){
  float spread=(uRes.x-uGlass.x)*.36, q=(p.x-uCore.x)/spread, pull=exp(-q*q), lit=0.;
  float q2=(p.x+2.-uCore.x)/spread, pull2=exp(-q2*q2);
  for(int i=0;i<6;i++){ vec4 t=uThread[i]; if(t.w<.01||p.x<t.x) continue;
    float y=path(i,p.x,pull), slope=(path(i,p.x+2.,pull2)-y)*.5, d=abs(p.y-y)/sqrt(1.+slope*slope);
    float reach=i==5 ? smoothstep(0.,60.,t.x+t.w*(uRes.x-t.x+90.)-p.x) : 1.;
    float on=1.; if(t.z>.5) on=mix(1., mix(.3,.025,smoothstep(-30.,40.,p.x-uCore.x)), uFail);
    float pulse=1.+(1.-uStill)*.45*pow(.5+.5*sin(p.x*.009-uT*.9+float(i)*1.7),6.);
    float wide=.9+soft*1.5; lit+=on*reach*smoothstep(0.,56.*uSmall,p.x-t.x)*pulse*(exp(-d*d/(wide*wide))*.95/(1.+soft*.45)+.075*exp(-d/(9.*uSmall+soft*7.))); }
  float r=length(p-uCore)/uSmall, breathe=1.+(1.-uStill)*.05*sin(uT*1.1);
  float red=(exp(-r*r/(22.*22.))*1.5+.34*exp(-r/(36.*breathe)))*(1.+uFail*.5);
  return vec2(lit, red); }
float crack(float x){ float q=(x-uCore.x)/uSmall; return uCore.y+uSmall*(46.-q*.24+(n1(q*.021)-.5)*74.+(n1(q*.083+9.)-.5)*22.); }
void main(){
  vec2 p=gl_FragCoord.xy/uRatio; p.y=uRes.y-p.y;
  vec3 bone=vec3(.86,.78,.67), red=vec3(1.,.07,.03), col=vec3(.0007,.0006,.0006);
  bool inside=p.x>uGlass.x&&p.y>uGlass.y&&p.y<uGlass.w;
  if(!inside){ vec2 l=light(p,0.); col+=bone*l.x+red*l.y*.12; }
  else {
    float line=crack(p.x), front=smoothstep(0.,40.,uGlass.x+uCrack*(uRes.x-uGlass.x+60.)-p.x);
    float gap=uSlip*13.*uSmall; float below=step(line+gap*.5,p.y)*front;
    vec2 g=p; g-=below*uSlip*vec2(9.,20.)*uSmall; // the lower slab has slipped
    float u=fract((g.x-uGlass.x)/uFlute)*2.-1., bend=-(u*.72+u*abs(u)*.5)*uFlute*2.1;
    float soft=.55+.5*u*u; // each rib is a small lens, a little different for each colour
    vec2 a=light(g+vec2(bend*.955,0.),soft), b=light(g+vec2(bend,0.),soft), c=light(g+vec2(bend*1.05,0.),soft);
    col=vec3(.0034,.0029,.0027);
    col+=bone*vec3(a.x,b.x,c.x)*1.05+red*vec3(a.y,b.y,c.y);
    float haze=exp(-length((g-uCore)/vec2(1.5,1.))/(190.*uSmall)); col+=red*haze*.011*(1.+uFail);
    float rib=pow(abs(u),7.); col*=1.-.62*rib; // dark seams, one lit shoulder
    col+=bone*exp(-pow((u+.62)/.13,2.))*(.004+.03*haze)*(.6+.4*sin(g.y*.004+1.));
    float dl=abs(p.y-line)/uSmall; // the fracture
    float slot=smoothstep(gap*.5+1.,gap*.5-1.,abs(p.y-line))*front*step(.02,uSlip); col=mix(col,vec3(.001),slot);
    float lip=exp(-pow((abs(p.y-line)-gap*.5)/1.1,2.))*front*step(.001,uCrack); col+=mix(bone,vec3(1.),.3)*lip*(.35+.55*n1(p.x*.11));
    col+=bone*front*uCrack*.05*exp(-max(dl-gap*.5,0.)/16.)*n1(p.x*.05+3.);
    float edge=exp(-(p.x-uGlass.x)/1.2); col+=bone*edge*.25;
    if(uGlass.y>1.) col+=bone*(exp(-(p.y-uGlass.y))+exp(-(uGlass.w-p.y)))*.12;
  }
  col=1.-exp(-col*1.7); col+=(hash(gl_FragCoord.xy)-.5)*.004;
  o=vec4(pow(max(col,0.),vec3(1./2.2)),1.);
}`;
