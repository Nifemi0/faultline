/* Faultline logo, live 3D. A solid coin that cracks open and shows the red inside. No libraries.
   const s = FaultlineLogo(canvas, {ink, fault, word:false, hover:true});
   s.play('intro' | 'loading' | 'crack' | 'heal' | 'rest');  s.sealed(0..5);  s.stop();
   play(state, seconds) starts part way in, so one move can run on from another without a jump.
   FaultlineLogo.frame(state, t, opts) returns the shapes for any moment; the preview and still files come from it. */
(function(root){
const G={"full":{"p":[[93.86,53.45],[93.46,56.88],[92.78,60.27],[91.85,63.6],[90.65,66.84],[89.2,69.98],[87.52,72.99],[85.6,75.86],[83.46,78.58],[81.11,81.11],[78.58,83.46],[75.86,85.6],[72.99,87.52],[69.98,89.2],[66.84,90.65],[63.6,91.85],[60.27,92.78],[56.88,93.46],[53.45,93.86],[50.0,94.0],[46.55,93.86],[43.12,93.46],[39.73,92.78],[36.4,91.85],[33.16,90.65],[30.02,89.2],[27.01,87.52],[24.14,85.6],[21.42,83.46],[18.89,81.11],[16.54,78.58],[14.4,75.86],[12.48,72.99],[10.8,69.98],[9.35,66.84],[8.15,63.6],[7.22,60.27],[6.54,56.88],[6.14,53.45],[6.0,50.0],[6.14,46.55],[6.54,43.12],[7.22,39.73],[8.15,36.4],[9.35,33.16],[10.8,30.02],[12.48,27.01],[14.4,24.14],[16.54,21.42],[18.89,18.89],[21.42,16.54],[24.14,14.4],[27.01,12.48],[30.02,10.8],[33.16,9.35],[36.4,8.15],[39.73,7.22],[43.12,6.54],[46.55,6.14],[50.0,6.0],[53.45,6.14],[56.88,6.54],[60.27,7.22],[63.6,8.15],[66.84,9.35],[69.98,10.8],[72.99,12.48],[75.86,14.4],[78.58,16.54],[81.11,18.89],[83.46,21.42],[85.6,24.14],[87.52,27.01],[89.2,30.02],[90.65,33.16],[91.85,36.4],[92.78,39.73],[93.46,43.12],[93.86,46.55],[94.0,50.0]],"b":[0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0]},"up":{"p":[[91.16,34.55],[61.0,51.0],[47.0,40.0],[32.0,68.0],[18.0,60.0],[8.57,64.72],[8.15,63.6],[7.22,60.27],[6.54,56.88],[6.14,53.45],[6.0,50.0],[6.14,46.55],[6.54,43.12],[7.22,39.73],[8.15,36.4],[9.35,33.16],[10.8,30.02],[12.48,27.01],[14.4,24.14],[16.54,21.42],[18.89,18.89],[21.42,16.54],[24.14,14.4],[27.01,12.48],[30.02,10.8],[33.16,9.35],[36.4,8.15],[39.73,7.22],[43.12,6.54],[46.55,6.14],[50.0,6.0],[53.45,6.14],[56.88,6.54],[60.27,7.22],[63.6,8.15],[66.84,9.35],[69.98,10.8],[72.99,12.48],[75.86,14.4],[78.58,16.54],[81.11,18.89],[83.46,21.42],[85.6,24.14],[87.52,27.01],[89.2,30.02],[90.65,33.16]],"b":[1,1,1,1,1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0]},"low":{"p":[[94.0,50.0],[93.86,53.45],[93.46,56.88],[92.78,60.27],[91.85,63.6],[90.65,66.84],[89.2,69.98],[87.52,72.99],[85.6,75.86],[83.46,78.58],[81.11,81.11],[78.58,83.46],[75.86,85.6],[72.99,87.52],[69.98,89.2],[66.84,90.65],[63.6,91.85],[60.27,92.78],[56.88,93.46],[53.45,93.86],[50.0,94.0],[46.55,93.86],[43.12,93.46],[39.73,92.78],[36.4,91.85],[33.16,90.65],[30.02,89.2],[27.01,87.52],[24.14,85.6],[21.42,83.46],[18.89,81.11],[16.54,78.58],[14.4,75.86],[12.48,72.99],[10.8,69.98],[9.35,66.84],[8.57,64.72],[18.0,60.0],[32.0,68.0],[47.0,40.0],[61.0,51.0],[91.16,34.55],[91.85,36.4],[92.78,39.73],[93.46,43.12],[93.86,46.55]],"b":[0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,1,1,1,1,1,0,0,0,0,0]},"line":[[8.57,64.72],[18.0,60.0],[32.0,68.0],[47.0,40.0],[61.0,51.0],[91.16,34.55]],"word":["M125.208 79.0V18.519999999999996H136.128V79.0ZM130.416 54.724000000000004V46.071999999999996H164.436V54.724000000000004ZM130.416 27.171999999999997V18.519999999999996H166.452V27.171999999999997Z","M199.716 79.0Q199.296 77.32 199.086 75.304Q198.876 73.288 198.876 70.432H198.54000000000002V50.104Q198.54000000000002 46.744 196.65 45.022Q194.76 43.3 190.89600000000002 43.3Q187.116 43.3 184.89000000000001 44.68599999999999Q182.66400000000002 46.071999999999996 182.16 48.676H171.996Q172.668 42.711999999999996 177.70800000000003 39.016Q182.74800000000002 35.32 191.232 35.32Q200.05200000000002 35.32 204.58800000000002 39.31Q209.12400000000002 43.3 209.12400000000002 51.028V70.432Q209.12400000000002 72.448 209.418 74.548Q209.71200000000002 76.648 210.3 79.0ZM184.848 79.84Q178.38 79.84 174.558 76.606Q170.73600000000002 73.372 170.73600000000002 67.912Q170.73600000000002 62.032 175.02 58.587999999999994Q179.304 55.144 187.116 53.968L200.472 51.952V58.672L188.88 60.436Q185.1 61.024 183.20999999999998 62.536Q181.32 64.048 181.32 66.736Q181.32 69.172 183.084 70.47399999999999Q184.848 71.776 187.95600000000002 71.776Q192.49200000000002 71.776 195.51600000000002 69.508Q198.54000000000002 67.24 198.54000000000002 63.964L199.716 70.432Q198.036 75.05199999999999 194.214 77.446Q190.392 79.84 184.848 79.84Z","M231.216 79.84Q226.764 79.84 223.53000000000003 77.95Q220.29600000000002 76.06 218.574 72.78399999999999Q216.852 69.508 216.852 65.392V36.16H227.436V63.208Q227.436 67.156 229.41000000000003 69.172Q231.38400000000001 71.188 234.996 71.188Q238.27200000000002 71.188 240.75 69.676Q243.228 68.164 244.698 65.434Q246.168 62.704 246.168 59.26L247.26000000000002 69.508Q245.16000000000003 74.212 241.002 77.02600000000001Q236.84400000000002 79.84 231.216 79.84ZM246.50400000000002 79.0V68.92H246.168V36.16H256.836V79.0Z","M265.572 79.0V18.519999999999996H276.156V79.0Z","M304.128 79.84Q296.232 79.84 292.494 76.102Q288.75600000000003 72.364 288.75600000000003 64.888V26.415999999999997L299.42400000000004 22.467999999999996V65.14Q299.42400000000004 68.248 301.10400000000004 69.76Q302.784 71.272 306.396 71.272Q307.824 71.272 308.95799999999997 71.06200000000001Q310.092 70.852 311.1 70.516V78.748Q310.092 79.252 308.244 79.54599999999999Q306.396 79.84 304.128 79.84ZM280.524 44.476V36.16H311.1V44.476Z","M316.476 79.0V18.519999999999996H327.06V79.0Z","M335.796 79.0V36.16H346.38V79.0ZM335.29200000000003 29.104V17.427999999999997H346.8V29.104Z","M355.116 79.0V36.16H365.448V46.239999999999995H365.7V79.0ZM385.188 79.0V51.952Q385.188 48.004 383.172 45.988Q381.156 43.972 377.29200000000003 43.972Q373.932 43.972 371.286 45.483999999999995Q368.64 46.995999999999995 367.16999999999996 49.684Q365.7 52.372 365.7 55.9L364.608 45.652Q366.79200000000003 40.948 370.992 38.134Q375.192 35.32 381.072 35.32Q388.044 35.32 391.95 39.268Q395.856 43.216 395.856 49.768V79.0Z","M423.23999999999995 79.84Q416.436 79.84 411.354 76.98400000000001Q406.272 74.128 403.45799999999997 69.088Q400.64399999999995 64.048 400.64399999999995 57.495999999999995Q400.64399999999995 50.944 403.45799999999997 45.946Q406.272 40.948 411.312 38.134Q416.352 35.32 423.072 35.32Q429.45599999999996 35.32 434.15999999999997 37.965999999999994Q438.864 40.611999999999995 441.46799999999996 45.4Q444.072 50.188 444.072 56.572Q444.072 57.748 443.988 58.756Q443.904 59.763999999999996 443.736 60.772H407.19599999999997V53.379999999999995H435.58799999999997L433.404 55.396Q433.404 49.348 430.63199999999995 46.324Q427.85999999999996 43.3 422.904 43.3Q417.52799999999996 43.3 414.37799999999993 46.995999999999995Q411.22799999999995 50.69199999999999 411.22799999999995 57.664Q411.22799999999995 64.55199999999999 414.37799999999993 68.20599999999999Q417.52799999999996 71.86 423.32399999999996 71.86Q426.68399999999997 71.86 429.20399999999995 70.6Q431.724 69.34 432.9 66.736H442.89599999999996Q440.796 72.784 435.798 76.31200000000001Q430.79999999999995 79.84 423.23999999999995 79.84Z"],"w":443.8};
const T=26,D=420,PI=Math.PI,R=PI/180;
const cl=(v,a=0,b=1)=>Math.max(a,Math.min(b,v)),mix=(a,b,t)=>a+(b-a)*t;
const io=t=>(t=cl(t),t<.5?4*t*t*t:1-Math.pow(-2*t+2,3)/2),out=t=>1-Math.pow(1-cl(t),4),inn=t=>Math.pow(cl(t),3);
const back=t=>{t=cl(t);const c=1.9;return 1+(c+1)*Math.pow(t-1,3)+c*Math.pow(t-1,2)};
const kick=(t,f,d)=>t<=0?0:Math.exp(-d*t)*Math.sin(2*PI*f*t);
const settle=(t,f,d)=>t<=0?0:1-Math.exp(-d*t)*Math.cos(2*PI*f*t);             // 0 -> 1 with overshoot
const hex=h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16));
const rnd=i=>{const x=Math.sin(i*127.1+11.7)*43758.5453;return x-Math.floor(x)};
const LG=(()=>{const v=[-.38,-.55,.74],l=Math.hypot(...v);return v.map(x=>x/l)})();
function shade(c,n,lit,lo=.36){let k=(n[0]*LG[0]+n[1]*LG[1]+n[2]*LG[2])/LG[2];k=k>=1?1+.12*(k-1):lo+(1-lo)*Math.max(0,k);k=mix(1,k,lit);
  return'rgb('+c.map(x=>Math.round(cl(k>1?mix(x,255,k-1):x*k,0,255))).join(',')+')'}
/* the open logo: o goes 0 (whole) to 1 (the logo), and past 1 when it is hit */
const REST={up:{pitch:27,roll:-5,dx:-1.5,dy:-5.5},low:{pitch:4.5,roll:0,dx:2,dy:8}};
const part=(n,o,x={})=>{const r=REST[n],v={g:n,yaw:0,dz:0};for(const k in r)v[k]=r[k]*o;for(const k in x)v[k]=(v[k]||0)+x[k];return v};
function pose(st,t,o){
  let P=[],chips=[],line=0,lit=1;const cam={yaw:0,pitch:0,roll:0,s:1,x:0,y:0};
  const whole=x=>P.push(Object.assign({g:'full',yaw:0,pitch:0,roll:0,dx:0,dy:0,dz:0},x));
  const burst=(u,pow=1)=>{                                                       // u = seconds since it breaks
    const a=settle(u,2.1,6.2),hit=Math.exp(-7*u)*Math.sin(Math.min(1,u/.05)*PI/2);
    P.push(part('low',a,{pitch:-34*kick(u,1.5,4.6)*pow,yaw:20*kick(u,1.2,4.2)*pow,roll:13*kick(u,1.3,4.6)*pow,dy:17*hit*pow,dx:5*hit*pow,dz:26*kick(u,1.5,5)*pow}));
    P.push(part('up',a,{pitch:26*kick(u,1.6,4.8)*pow,yaw:-24*kick(u,1.15,4.2)*pow,roll:-15*kick(u,1.35,4.6)*pow,dy:-15*hit*pow,dx:-4*hit*pow,dz:30*kick(u,1.4,5)*pow}));
    cam.s*=1+.17*kick(u,2.2,6.5)*pow;cam.x+=5*kick(u,9,11)*pow;cam.y+=6*kick(u,8,10)*pow;lit=1-io((u-.75)/.6);
    if(u>0&&u<1.3)for(let i=0;i<30;i++){
      const A=rnd(i+3),B=rnd(i+50),C=rnd(i+90),q=A*(G.line.length-1),k=Math.floor(q),f=q-k,x0=mix(G.line[k][0],G.line[k+1][0],f),y0=mix(G.line[k][1],G.line[k+1][1],f);
      const life=.6+.65*B,g=u/life;if(g>=1)continue;const e=1-Math.exp(-4*u);
      chips.push({x:x0+((x0-50)*1.7+(B-.5)*70)*e,y:y0+((C-.62)*110)*e+150*u*u,z:10+150*B*e,s:(1.5+4.2*C*C)*(1-g*g),a:C*6+u*(9+12*B),b:A*6+u*14*C,f:i%4?o.fault:o.ink});
    }
  };
  if(st==='rest'){P.push(part('low',1),part('up',1));lit=0}
  if(st==='intro'){                                                              // drops in spinning, lands, a crack runs across, breaks
    const land=.72,hit=1.42;
    if(t<hit){
      const k=cl(t/land),u=t-land,fall=1-inn(k)*1;
      const y=t<land?-122*(1-Math.pow(k,1.5)):-13*Math.abs(kick(u,1.9,6.5));
      const cr=cl((t-1.02)/.3),sh=cr>0?Math.sin(t*88)*.9*cr:0;
      whole({yaw:t<land?mix(-560,0,Math.pow(k,.8)):16*kick(u,1.7,5.5),pitch:t<land?mix(50,14,k):14*Math.exp(-6*u)*Math.cos(2*PI*1.6*u),roll:t<land?mix(-30,0,k):-6*kick(u,2,6),dy:y+sh*.5,dx:sh});
      line=cr;cam.s=mix(.94,1,k)*(1-.05*io((t-1.2)/.2));cam.y+=5*kick(u,5,9);
    }else burst(t-hit);
  }
  if(st==='crack'){t<.34?(()=>{const q=t/.34;whole({dx:Math.sin(t*88)*.9*q,dy:Math.sin(t*71)*.6*q});line=cl(q*1.25);cam.s=1-.05*io(q);lit=0})():burst(t-.34)}
  if(st==='heal'){                                                              // opens a little, slams shut, turns once
    const c=.46,u=t-c;
    if(u<0){const w=io(t/.24),s=inn((t-.22)/.24),a=mix(1+.55*w,0,s);P.push(part('low',a,{yaw:10*w*(1-s),dy:5*w*(1-s)}),part('up',a,{yaw:-10*w*(1-s),dy:-5*w*(1-s)}))}
    else whole({yaw:360*out(u/1.05),pitch:-15*kick(u,1.6,5)});
    cam.s=1+(u>0?.13*kick(u,2.3,7):0);lit=u>.8?1-io((u-.8)/.25):io(t/.15);
  }
  if(st==='loading'){                                                           // seamless, 2.4 s: shut, spin, break open
    const L=2.4,p=((t%L)+L)%L,sh=.42,br=1.34,u=p-br;
    if(p<sh){const w=io(p/.2),s=inn((p-.16)/.26),a=mix(1+.4*w,0,s);P.push(part('low',a,{dy:4*w*(1-s)}),part('up',a,{dy:-4*w*(1-s)}));cam.s=1}
    else if(p<br){const v=p-sh;whole({yaw:360*io(v/.86),pitch:16*Math.sin(PI*cl(v/.92)),roll:-8*Math.sin(PI*cl(v/.92)),dy:-7*Math.sin(PI*cl(v/.92))});line=cl((p-1.16)/.17);cam.s=1+.1*kick(v,2.3,8)}
    else{const a=settle(u,2.3,7.5),e=1-io((u-.75)/.3);
      P.push(part('low',mix(1,a,e),{pitch:-24*kick(u,1.6,5.6)*e,yaw:15*kick(u,1.3,5.4)*e,roll:9*kick(u,1.4,5.6)*e,dy:11*Math.exp(-8*u)*cl(u/.05)*e}),part('up',mix(1,a,e),{pitch:18*kick(u,1.7,5.6)*e,yaw:-17*kick(u,1.25,5.4)*e,roll:-10*kick(u,1.4,5.6)*e,dy:-10*Math.exp(-8*u)*cl(u/.05)*e}));cam.s=1+.11*kick(u,2.3,7.5)*e}
    lit=Math.min(io(p/.2),1-io((p-2.0)/.36));
  }
  if(st==='sealing'){                                                           // five notches shut, one per sealed supplier
    let g=1,n=0,last=9;for(let i=0;i<5;i++){const u=o.at[i];if(u!=null&&u>=0){g-=.2*settle(u,2.6,9);n++;last=Math.min(last,u)}}
    const w=n<5?1:0;
    if(n===5&&last>.3){const v=last-.3;whole({yaw:360*out(v/1.05),pitch:-12*kick(v,1.6,5)});lit=1-io((v-.8)/.3)}
    else{if(g<.05)whole();const e=o.calm?1:io(t/.7),a=g<.05?0:g*mix(1,2.1,e),b=Math.sin(t*2.1)*1.3*w*g*e;if(a)P.push(part('low',a,{dy:b+3*g*e,yaw:7*Math.sin(t*1.3)*g*e}),part('up',a,{dy:-b-3*g*e,yaw:-7*Math.sin(t*1.3+.6)*g*e}))}
    const e=o.calm?1:io(t/.7);cam.s=mix(.86,1,1-Math.max(0,g)*e)+.07*kick(last,2.8,8);cam.yaw=-10*Math.max(0,g)*e;   // e: eases out of the logo's own pose
  }
  if(o.tilt){cam.yaw+=o.tilt[0];cam.pitch+=o.tilt[1];lit=Math.max(lit,cl((Math.abs(o.tilt[0])+Math.abs(o.tilt[1]))/14))}
  return{P,cam,chips,line,lit};
}
function rot(v,a,i,j){const c=Math.cos(a),s=Math.sin(a),x=v[i],y=v[j];v[i]=x*c-y*s;v[j]=x*s+y*c}
const cen=p=>{let A=0,x=0,y=0;p.forEach((a,i)=>{const b=p[(i+1)%p.length],w=a[0]*b[1]-b[0]*a[1];A+=w;x+=(a[0]+b[0])*w;y+=(a[1]+b[1])*w});return[x/(3*A),y/(3*A)]};
for(const k of['full','up','low'])if(G)G[k].c=k==='full'?[50,50]:cen(G[k].p);
function frame(st,t,opt){
  const o=Object.assign({},frame.def,opt);for(const k of['ink','fault'])if(typeof o[k]==='string')o[k]=hex(o[k]);
  const{P,cam,chips,line,lit}=pose(st,t,o),items=[];
  const view=v=>{v[2]+=T/2;rot(v,cam.yaw*R,2,0);rot(v,cam.pitch*R,1,2);rot(v,cam.roll*R,0,1);v[0]=v[0]*cam.s+cam.x;v[1]=v[1]*cam.s+cam.y;v[2]=v[2]*cam.s-T/2;return v};
  const pr=v=>{const k=D/(D-v[2]);return[50+v[0]*k,50+v[1]*k]};
  const face=(vs,c,l=lit)=>{const p=vs.map(pr);let A=0;for(let i=0;i<p.length;i++){const q=p[(i+1)%p.length];A+=p[i][0]*q[1]-q[0]*p[i][1]}if(A<=.004)return null;
    let n=[0,0,0];for(let i=0;i<vs.length;i++){const a=vs[i],b=vs[(i+1)%vs.length];n[0]+=(a[1]-b[1])*(a[2]+b[2]);n[1]+=(a[2]-b[2])*(a[0]+b[0]);n[2]+=(a[0]-b[0])*(a[1]+b[1])}
    const q=Math.hypot(...n)||1;return{p,fill:shade(c,n.map(x=>x/q),l,c===o.fault?.74:.36),z:vs.reduce((s,v)=>s+v[2],0)/vs.length}};
  for(const b of P){
    const g=G[b.g],mk=(q,z)=>{const v=[q[0]-g.c[0],q[1]-g.c[1],z+T/2];rot(v,b.pitch*R,1,2);rot(v,b.yaw*R,2,0);rot(v,b.roll*R,0,1);v[0]+=g.c[0]-50+b.dx;v[1]+=g.c[1]-50+b.dy;v[2]+=b.dz-T/2;return view(v)};
    const f=g.p.map(q=>mk(q,0)),k=g.p.map(q=>mk(q,-T)),fs=[],n=f.length;
    for(let i=0;i<n;i++){const j=(i+1)%n,s=face([f[i],k[i],k[j],f[j]],g.b[i]?o.fault:o.ink);if(s)fs.push(s)}
    fs.sort((a,c)=>a.z-c.z);const r=face(k.slice().reverse(),o.ink),a=face(f,o.ink);if(r)fs.push(r);if(a)fs.push(a);
    if(line>0&&b.g==='full'&&a){                                                 // the crack runs across, red from inside
      const L=G.line,seg=line*(L.length-1),m=[];for(let i=0;i<L.length;i++){if(i<=seg)m.push([L[i],i]);else{const h=seg-i+1;if(h>0)m.push([[mix(L[i-1][0],L[i][0],h),mix(L[i-1][1],L[i][1],h)],i]);break}}
      const w=1.5*cl(line*1.6);for(let i=1;i<m.length;i++){const[p,q]=[m[i-1][0],m[i][0]],l=Math.hypot(q[0]-p[0],q[1]-p[1])||1,nx=-(q[1]-p[1])/l*w,ny=(q[0]-p[0])/l*w,tip=i===m.length-1&&line<1?.1:1;
        const s=face([[p[0]-nx,p[1]-ny],[q[0]-nx*tip,q[1]-ny*tip],[q[0]+nx*tip,q[1]+ny*tip],[p[0]+nx,p[1]+ny]].map(v=>mk(v,.05)),o.fault,0);if(s)fs.push(s)}
    }
    if(fs.length)items.push({z:mk(g.c,-T/2)[2],fs});
  }
  items.sort((a,b)=>a.z-b.z);const res=[];for(const i of items)res.push(...i.fs);
  for(const c of chips){const q=[[0,-1,0],[.9,.6,.2],[-.8,.5,-.3]].map(v=>{v=v.map(x=>x*c.s);rot(v,c.a,0,1);rot(v,c.b,2,0);return view([v[0]+c.x-50,v[1]+c.y-50,v[2]+c.z])}),s=face(q,c.f,1)||face(q.reverse(),c.f,1);if(s)res.push(s)}
  return res;
}
frame.def={ink:'#f2eadd',fault:'#de6b55',at:[null,null,null,null,null]};
const LEN={intro:3.3,crack:2.1,heal:1.6};
/* intro with the name: the break throws the coin left and the letters up from behind it. Units: G.w x 100 */
function lockup(t){const s=t-1.62,q=io(s/.6),m=mix(1.9,1,q),x=mix(G.w/2,50,q);return{x,m,clip:x+48*m+4,letters:G.word.map((d,i)=>{const k=(s-.2-.035*i)/.55;return{d,y:k<=0?110:mix(110,0,back(k)),on:k>0}})}}
function FaultlineLogo(cv,opt={}){
  const x=cv.getContext('2d'),o=Object.assign({},opt),calm=root.matchMedia&&root.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let st='rest',t0=0,raf=0,at=[null,null,null,null,null],tilt=[0,0],want=[0,0],done=null;
  const draw=now=>{raf=0;
    const t=(now-t0)/1000,w=cv.clientWidth||96,h=cv.clientHeight||w,r=Math.min(3,root.devicePixelRatio||1),W=opt.word;
    if(cv.width!==Math.round(w*r)||cv.height!==Math.round(h*r)){cv.width=Math.round(w*r);cv.height=Math.round(h*r)}
    const k=W?Math.min(w/(G.w*1.04),h/190)*r:Math.min(w,h)*r/(100*(opt.pad==null?1.5:opt.pad));   // room around the logo for the break
    x.setTransform(1,0,0,1,0,0);x.clearRect(0,0,cv.width,cv.height);x.setTransform(k,0,0,k,cv.width/2-(W?G.w/2:50)*k,cv.height/2-50*k);x.lineJoin='round';x.lineWidth=.16;
    tilt=tilt.map((v,i)=>{v+=(want[i]-v)*.12;return Math.abs(v)<.01&&!want[i]?0:v});
    if(W){const l=lockup(st==='intro'&&!calm?t:9);x.save();x.beginPath();x.rect(l.clip,-6,700,110);x.clip();x.fillStyle=o.ink||frame.def.ink;for(const a of l.letters)if(a.on){x.save();x.translate(0,a.y);x.fill(new root.Path2D(a.d));x.restore()}x.restore();x.translate(l.x,50);x.scale(l.m,l.m);x.translate(-50,-50)}
    const s=calm&&st!=='sealing'?'rest':st;
    for(const f of frame(s,t,Object.assign({},o,{calm,tilt,at:at.map(a=>a==null?null:calm?9:(now-a)/1000)}))){x.beginPath();f.p.forEach((p,i)=>i?x.lineTo(p[0],p[1]):x.moveTo(p[0],p[1]));x.closePath();x.fillStyle=x.strokeStyle=f.fill;x.fill();x.stroke()}
    if(LEN[st]&&t>LEN[st]){const f=done;done=null;if(st==='heal'){st='sealing';at=at.map(()=>now-9e3)}else st='rest';if(f)f()}
    const full=st==='sealing'&&at.every(a=>a!=null&&now-a>2500);
    if(!((st==='rest'||full||calm)&&tilt.every((v,i)=>Math.abs(v-want[i])<.02)&&!done))go();
  };
  const go=()=>{if(!raf)raf=root.requestAnimationFrame(draw)};
  if(opt.hover!==false&&!calm&&cv.addEventListener){cv.addEventListener('pointermove',e=>{const b=cv.getBoundingClientRect();want=[((e.clientX-b.left)/b.width-.5)*50,-((e.clientY-b.top)/b.height-.5)*36];go()});for(const n of['pointerleave','pointercancel','pointerup'])cv.addEventListener(n,()=>{want=[0,0];go()})}
  const api={play(s,from=0){t0=root.performance.now()-from*1000;   // from: seconds into the move, to join one move to another
        st=s;if(done){done();done=null}if(s==='sealing')at=at.map(()=>null);go();return calm||!LEN[s]?Promise.resolve():new Promise(r=>{done=r})},
    sealed(n){if(st!=='sealing')api.play('sealing');const now=root.performance.now();at=at.map((a,i)=>i<n?(a==null?now:a):null);go()},stop(){root.cancelAnimationFrame(raf);raf=0}};
  go();return api;
}
FaultlineLogo.frame=frame;FaultlineLogo.lockup=lockup;FaultlineLogo.geo=G;
root.FaultlineLogo=FaultlineLogo;
})(typeof window!=='undefined'?window:globalThis);

